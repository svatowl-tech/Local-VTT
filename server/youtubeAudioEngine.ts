import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { Innertube } from 'youtubei.js';
import {
  getDataRootDir,
  resolveFileInsideDir,
  resolveInsideDir,
  sanitizeFileName,
  sanitizePathSegment,
} from './dataDirConfig';
import { assetDirectoryEngine } from './assetDirectoryEngine';
import { broadcastWsEvent } from './wsSyncServer';

const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
]);

export interface YouTubeInspectedTrack {
  videoId: string;
  title: string;
  artist: string;
  durationSec: number;
  durationText: string;
  thumbnailUrl?: string;
}

export interface YouTubeInspectResult {
  kind: 'playlist' | 'track';
  sourceUrl: string;
  isMusic: boolean;
  playlistId?: string;
  playlistTitle: string;
  suggestedFolderName: string;
  tracks: YouTubeInspectedTrack[];
}

export interface YouTubeJobTrackStatus {
  videoId: string;
  title: string;
  artist: string;
  status: 'queued' | 'downloading' | 'completed' | 'skipped' | 'failed';
  url?: string;
  filename?: string;
  error?: string;
}

export interface YouTubeDownloadJob {
  jobId: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  playlistTitle: string;
  targetFolder: string;
  total: number;
  completedCount: number;
  skippedCount: number;
  failedCount: number;
  tracks: YouTubeJobTrackStatus[];
  createdAt: number;
  updatedAt: number;
  error?: string;
}

let innertubePromise: Promise<Innertube> | null = null;
const activeJobs = new Map<string, YouTubeDownloadJob>();
const MAX_CONCURRENT_DOWNLOADS = 2;
const MAX_PLAYLIST_TRACKS = 100;

async function getInnertube(): Promise<Innertube> {
  if (!innertubePromise) {
    innertubePromise = Innertube.create({
      generate_session_locally: true,
    }).catch((err) => {
      innertubePromise = null;
      throw err;
    });
  }
  return innertubePromise;
}

export function validateYouTubeUrl(rawUrl: string): {
  url: URL;
  isMusic: boolean;
  listId: string | null;
  videoId: string | null;
} {
  if (!rawUrl || typeof rawUrl !== 'string') {
    throw new Error('Укажите ссылку на YouTube или YouTube Music');
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Некорректный формат URL');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Поддерживаются только http/https ссылки');
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) {
    throw new Error('Разрешены только ссылки youtube.com, music.youtube.com и youtu.be');
  }

  const isMusic = host === 'music.youtube.com';
  const listId = parsed.searchParams.get('list')?.trim() || null;

  let videoId: string | null = parsed.searchParams.get('v')?.trim() || null;
  if (!videoId && (host === 'youtu.be' || host === 'www.youtu.be')) {
    const seg = parsed.pathname.split('/').filter(Boolean)[0];
    if (seg) videoId = seg;
  }
  if (!videoId && parsed.pathname.startsWith('/shorts/')) {
    const seg = parsed.pathname.split('/').filter(Boolean)[1];
    if (seg) videoId = seg;
  }

  if (videoId && !/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
    videoId = null;
  }
  if (listId && !/^[a-zA-Z0-9_-]{6,80}$/.test(listId)) {
    throw new Error('Некорректный идентификатор плейлиста YouTube');
  }

  if (!listId && !videoId) {
    throw new Error('В ссылке не найден идентификатор видео или плейлиста');
  }

  return { url: parsed, isMusic, listId, videoId };
}

function formatDuration(seconds: number): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function extractText(val: any): string {
  if (!val) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val.toString === 'function') {
    const s = val.toString();
    if (s && s !== '[object Object]') return s.trim();
  }
  if (typeof val.text === 'string') return val.text.trim();
  return '';
}

function parseDurationTextToSec(text: string): number {
  if (!text) return 0;
  const parts = text.split(':').map((p) => parseInt(p, 10));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

export async function inspectYouTubeAudioUrl(rawUrl: string): Promise<YouTubeInspectResult> {
  const { isMusic, listId, videoId } = validateYouTubeUrl(rawUrl);
  const yt = await getInnertube();

  if (listId) {
    const tracks: YouTubeInspectedTrack[] = [];
    let playlistTitle = 'YouTube Плейлист';

    if (isMusic) {
      try {
        let pl = await yt.music.getPlaylist(listId);
        const headerAny = pl.header as any;
        playlistTitle = extractText(headerAny?.title) || playlistTitle;

        const collectMusicItems = (items: any[]) => {
          for (const item of items) {
            if (tracks.length >= MAX_PLAYLIST_TRACKS) break;
            const id = item?.id || item?.endpoint?.payload?.videoId;
            if (!id) continue;
            const title = extractText(item?.title) || `Track ${tracks.length + 1}`;
            const artist =
              Array.isArray(item?.artists) && item.artists.length > 0
                ? item.artists.map((a: any) => a.name).filter(Boolean).join(', ')
                : extractText(item?.author?.name) || 'YouTube Music';
            const durSec = Number(item?.duration?.seconds || 0) || parseDurationTextToSec(item?.duration?.text || '');
            const thumb = Array.isArray(item?.thumbnails) && item.thumbnails[0]?.url ? item.thumbnails[0].url : undefined;
            if (!tracks.some((t) => t.videoId === id)) {
              tracks.push({
                videoId: String(id),
                title,
                artist,
                durationSec: durSec,
                durationText: item?.duration?.text || formatDuration(durSec),
                thumbnailUrl: thumb,
              });
            }
          }
        };

        collectMusicItems(pl.items || []);
        let pages = 0;
        while (pl.has_continuation && tracks.length < MAX_PLAYLIST_TRACKS && pages < 4) {
          pages++;
          pl = await pl.getContinuation();
          collectMusicItems(pl.items || []);
        }
      } catch {
        // Fall through to standard YouTube playlist parser
      }
    }

    if (tracks.length === 0) {
      let pl = await yt.getPlaylist(listId);
      playlistTitle = extractText(pl.info?.title) || playlistTitle;

      const collectYtItems = (items: any[]) => {
        for (const item of items) {
          if (tracks.length >= MAX_PLAYLIST_TRACKS) break;
          const id = item?.id || item?.content_id || item?.endpoint?.payload?.videoId;
          if (!id || typeof id !== 'string') continue;
          const title = extractText(item?.title) || extractText(item?.metadata?.title) || `Track ${tracks.length + 1}`;
          const artist = extractText(item?.author?.name) || extractText(item?.author) || 'YouTube';
          const durSec = Number(item?.duration?.seconds || 0);
          const thumb = Array.isArray(item?.thumbnails) && item.thumbnails[0]?.url ? item.thumbnails[0].url : undefined;
          if (!tracks.some((t) => t.videoId === id)) {
            tracks.push({
              videoId: id,
              title,
              artist,
              durationSec: durSec,
              durationText: item?.duration?.text || formatDuration(durSec),
              thumbnailUrl: thumb,
            });
          }
        }
      };

      collectYtItems(pl.items || []);
      let pages = 0;
      while (pl.has_continuation && tracks.length < MAX_PLAYLIST_TRACKS && pages < 4) {
        pages++;
        pl = await pl.getContinuation();
        collectYtItems(pl.items || []);
      }
    }

    if (tracks.length === 0 && videoId) {
      // Radio/Mix or fallback single track
      const info = await yt.getBasicInfo(videoId);
      tracks.push({
        videoId,
        title: info.basic_info.title || 'YouTube Track',
        artist: info.basic_info.author || 'YouTube',
        durationSec: Number(info.basic_info.duration || 0),
        durationText: formatDuration(Number(info.basic_info.duration || 0)),
        thumbnailUrl: info.basic_info.thumbnail?.[0]?.url,
      });
    }

    if (tracks.length === 0) {
      throw new Error('Плейлист пуст или недоступен для чтения');
    }

    return {
      kind: 'playlist',
      sourceUrl: rawUrl,
      isMusic,
      playlistId: listId,
      playlistTitle,
      suggestedFolderName: sanitizePathSegment(playlistTitle, 'YouTube_Playlist'),
      tracks,
    };
  }

  if (!videoId) {
    throw new Error('Не найден идентификатор видео');
  }

  const info = await yt.getBasicInfo(videoId);
  const title = info.basic_info.title || `Track_${videoId}`;
  const artist = info.basic_info.author || (isMusic ? 'YouTube Music' : 'YouTube');
  const durSec = Number(info.basic_info.duration || 0);

  return {
    kind: 'track',
    sourceUrl: rawUrl,
    isMusic,
    playlistTitle: isMusic ? 'YouTube Music' : 'YouTube Downloads',
    suggestedFolderName: isMusic ? 'YouTube_Music' : 'YouTube_Downloads',
    tracks: [
      {
        videoId,
        title,
        artist,
        durationSec: durSec,
        durationText: formatDuration(durSec),
        thumbnailUrl: info.basic_info.thumbnail?.[0]?.url,
      },
    ],
  };
}

async function downloadSingleTrackToBuffer(
  yt: Innertube,
  videoId: string
): Promise<{ buffer: Buffer; ext: string }> {
  const clients: Array<'ANDROID' | 'IOS' | 'WEB'> = ['ANDROID', 'IOS', 'WEB'];
  let lastError: Error | null = null;

  for (const client of clients) {
    for (const formatPref of ['mp4', 'any'] as const) {
      try {
        const info = await yt.getBasicInfo(videoId, { client });
        const chosen = info.chooseFormat({
          type: 'audio',
          quality: 'best',
          format: formatPref,
        });
        const stream = await info.download({
          type: 'audio',
          quality: 'best',
          format: formatPref,
        });

        const reader = stream.getReader();
        const chunks: Uint8Array[] = [];
        let totalBytes = 0;
        const MAX_AUDIO_BYTES = 120 * 1024 * 1024; // 120MB safety cap per track

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            totalBytes += value.byteLength;
            if (totalBytes > MAX_AUDIO_BYTES) {
              reader.cancel().catch(() => {});
              throw new Error('Трек превышает максимальный размер 120 MB');
            }
            chunks.push(value);
          }
        }

        if (totalBytes < 1024) {
          throw new Error('Получен пустой аудиопоток');
        }

        const mime = (chosen?.mime_type || '').toLowerCase();
        const ext = mime.includes('mp4') || mime.includes('m4a')
          ? '.m4a'
          : mime.includes('webm')
          ? '.webm'
          : mime.includes('ogg')
          ? '.ogg'
          : formatPref === 'mp4'
          ? '.m4a'
          : '.webm';

        return {
          buffer: Buffer.concat(chunks.map((c) => Buffer.from(c))),
          ext,
        };
      } catch (err: any) {
        lastError = err instanceof Error ? err : new Error(String(err));
      }
    }
  }

  throw lastError || new Error('Не удалось скачать аудиопоток');
}

async function runDownloadJob(
  job: YouTubeDownloadJob,
  tracksToDownload: YouTubeInspectedTrack[]
): Promise<void> {
  job.status = 'running';
  job.updatedAt = Date.now();

  const musicRoot = resolveInsideDir(getDataRootDir(), 'music');
  if (!musicRoot) {
    job.status = 'failed';
    job.error = 'Недоступна директория music';
    return;
  }

  const targetDir = resolveInsideDir(musicRoot, job.targetFolder);
  if (!targetDir) {
    job.status = 'failed';
    job.error = 'Небезопасное имя целевой папки плейлиста';
    return;
  }
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  let yt: Innertube;
  try {
    yt = await getInnertube();
  } catch (err: any) {
    job.status = 'failed';
    job.error = err?.message || 'Не удалось инициализировать клиент YouTube';
    job.updatedAt = Date.now();
    return;
  }

  let cursor = 0;

  const worker = async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= tracksToDownload.length) return;

      const track = tracksToDownload[idx];
      const statusEntry = job.tracks[idx];
      statusEntry.status = 'downloading';
      job.updatedAt = Date.now();

      try {
        const { base } = sanitizeFileName(track.title || track.videoId, `track_${track.videoId}`);
        const shortId = crypto.createHash('md5').update(track.videoId).digest('hex').slice(0, 6);

        // Check if already downloaded on disk in targetFolder
        const existingFiles = fs.existsSync(targetDir) ? fs.readdirSync(targetDir) : [];
        const matchedExisting = existingFiles.find(
          (f) => f.startsWith(`${base}_${shortId}.`) || f.startsWith(`${base}.`)
        );

        if (matchedExisting) {
          const relPath = `${job.targetFolder}/${matchedExisting}`;
          statusEntry.status = 'skipped';
          statusEntry.filename = matchedExisting;
          statusEntry.url = `/api/assets/file/music/${encodeURIComponent(relPath)}`;
          job.skippedCount++;
          job.updatedAt = Date.now();
          continue;
        }

        let downloaded: { buffer: Buffer; ext: string } | null = null;
        let lastErr: any = null;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            downloaded = await downloadSingleTrackToBuffer(yt, track.videoId);
            break;
          } catch (err) {
            lastErr = err;
          }
        }

        if (!downloaded) {
          throw lastErr || new Error('Ошибка скачивания трека');
        }

        const safeFileName = `${base}_${shortId}${downloaded.ext}`;
        const destFile = resolveFileInsideDir(targetDir, safeFileName);
        if (!destFile) {
          throw new Error('Отклонено небезопасное имя файла');
        }

        fs.writeFileSync(destFile, downloaded.buffer);
        const relPath = `${job.targetFolder}/${safeFileName}`;
        statusEntry.status = 'completed';
        statusEntry.filename = safeFileName;
        statusEntry.url = `/api/assets/file/music/${encodeURIComponent(relPath)}`;
        job.completedCount++;
        job.updatedAt = Date.now();
      } catch (err: any) {
        statusEntry.status = 'failed';
        statusEntry.error = err?.message || 'Ошибка загрузки трека';
        job.failedCount++;
        job.updatedAt = Date.now();
      }
    }
  };

  const workers = Array.from(
    { length: Math.min(MAX_CONCURRENT_DOWNLOADS, Math.max(1, tracksToDownload.length)) },
    () => worker()
  );
  await Promise.all(workers);

  job.status = job.completedCount === 0 && job.skippedCount === 0 && job.failedCount > 0 ? 'failed' : 'completed';
  job.updatedAt = Date.now();

  try {
    assetDirectoryEngine.scanDisk(true);
    broadcastWsEvent({
      type: 'ASSETS_UPDATED',
      section: 'music',
      category: job.targetFolder,
      timestamp: Date.now(),
    });
  } catch (err) {
    console.warn('[YouTubeAudio] Disk rescan after download failed:', err);
  }
}

export function startYouTubeDownloadJob(params: {
  playlistTitle: string;
  folderName?: string;
  tracks: YouTubeInspectedTrack[];
}): YouTubeDownloadJob {
  const cleanTracks = (params.tracks || [])
    .filter((t) => t && /^[a-zA-Z0-9_-]{6,20}$/.test(String(t.videoId || '')))
    .slice(0, MAX_PLAYLIST_TRACKS);

  if (cleanTracks.length === 0) {
    throw new Error('Список треков для скачивания пуст');
  }

  const targetFolder = sanitizePathSegment(
    params.folderName || params.playlistTitle || 'YouTube_Playlist',
    'YouTube_Playlist'
  );
  const jobId = `yt-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

  const job: YouTubeDownloadJob = {
    jobId,
    status: 'queued',
    playlistTitle: params.playlistTitle || targetFolder,
    targetFolder,
    total: cleanTracks.length,
    completedCount: 0,
    skippedCount: 0,
    failedCount: 0,
    tracks: cleanTracks.map((t) => ({
      videoId: t.videoId,
      title: t.title || t.videoId,
      artist: t.artist || 'YouTube',
      status: 'queued',
    })),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  activeJobs.set(jobId, job);

  // Trim old completed jobs (keep latest 20)
  if (activeJobs.size > 20) {
    const keys = Array.from(activeJobs.keys());
    for (const k of keys.slice(0, activeJobs.size - 20)) {
      const old = activeJobs.get(k);
      if (old && (old.status === 'completed' || old.status === 'failed')) {
        activeJobs.delete(k);
      }
    }
  }

  void runDownloadJob(job, cleanTracks);
  return job;
}

export function getYouTubeDownloadJob(jobId: string): YouTubeDownloadJob | null {
  return activeJobs.get(jobId) || null;
}

export function listYouTubeDownloadJobs(): YouTubeDownloadJob[] {
  return Array.from(activeJobs.values()).sort((a, b) => b.createdAt - a.createdAt);
}
