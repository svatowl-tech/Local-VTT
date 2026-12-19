import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  Download,
  Loader2,
  Music,
  Square,
  AlertCircle,
  CheckCircle2,
  X,
} from 'lucide-react';
import {
  YouTubeDownloadJob,
  YouTubeInspectResult,
  fetchYouTubeDownloadJob,
  inspectYouTubeAudioServer,
  startYouTubeDownloadServer,
} from '../../services/apiClient';
import { diskAssetAutoSync } from '../../services/diskAssetAutoSync';

interface YouTubeAudioImportWidgetProps {
  defaultFolderName?: string;
  compact?: boolean;
  onCompleted?: (targetFolder: string) => void;
  onClose?: () => void;
}

export const YouTubeAudioImportWidget: React.FC<YouTubeAudioImportWidgetProps> = ({
  defaultFolderName,
  compact = false,
  onCompleted,
  onClose,
}) => {
  const [urlInput, setUrlInput] = useState('');
  const [folderName, setFolderName] = useState(defaultFolderName || '');
  const [isInspecting, setIsInspecting] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inspected, setInspected] = useState<YouTubeInspectResult | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [activeJob, setActiveJob] = useState<YouTubeDownloadJob | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (defaultFolderName && !inspected && !folderName) {
      setFolderName(defaultFolderName);
    }
  }, [defaultFolderName, inspected, folderName]);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current !== null) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, []);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  const handleInspect = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed) {
      setError('Вставьте ссылку на трек или плейлист YouTube / YouTube Music');
      return;
    }

    setError(null);
    setIsInspecting(true);
    setActiveJob(null);
    stopPolling();

    try {
      const info = await inspectYouTubeAudioServer(trimmed);
      setInspected(info);
      setFolderName(defaultFolderName?.trim() || info.suggestedFolderName || 'YouTube');
      setSelectedIds(new Set(info.tracks.map((t) => t.videoId)));
    } catch (err: any) {
      setInspected(null);
      setError(err?.message || 'Не удалось прочитать ссылку YouTube');
    } finally {
      setIsInspecting(false);
    }
  };

  const toggleTrack = (videoId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(videoId)) next.delete(videoId);
      else next.add(videoId);
      return next;
    });
  };

  const toggleAll = () => {
    if (!inspected) return;
    if (selectedIds.size === inspected.tracks.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(inspected.tracks.map((t) => t.videoId)));
    }
  };

  const selectedTracks = useMemo(() => {
    if (!inspected) return [];
    return inspected.tracks.filter((t) => selectedIds.has(t.videoId));
  }, [inspected, selectedIds]);

  const handleStartDownload = async () => {
    if (!inspected || selectedTracks.length === 0) return;
    setError(null);
    setIsStarting(true);

    try {
      const job = await startYouTubeDownloadServer({
        playlistTitle: inspected.playlistTitle,
        folderName: folderName.trim() || inspected.suggestedFolderName || 'YouTube',
        tracks: selectedTracks,
      });
      setActiveJob(job);

      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        const updated = await fetchYouTubeDownloadJob(job.jobId);
        if (!updated) return;
        setActiveJob(updated);

        if (updated.status === 'completed' || updated.status === 'failed') {
          stopPolling();
          await diskAssetAutoSync.manualSync().catch(() => {});
          if (updated.status === 'completed') {
            onCompleted?.(updated.targetFolder);
          }
        }
      }, 1200);
    } catch (err: any) {
      setError(err?.message || 'Не удалось запустить загрузку на сервер');
    } finally {
      setIsStarting(false);
    }
  };

  const progressStats = useMemo(() => {
    if (!activeJob) return { done: 0, pct: 0 };
    const done = activeJob.completedCount + activeJob.skippedCount + activeJob.failedCount;
    const pct = activeJob.total > 0 ? Math.min(100, Math.round((done / activeJob.total) * 100)) : 0;
    return { done, pct };
  }, [activeJob]);

  const resetForm = () => {
    stopPolling();
    setInspected(null);
    setActiveJob(null);
    setError(null);
    setUrlInput('');
    setSelectedIds(new Set());
  };

  return (
    <div
      className={`bg-zinc-950 border border-zinc-800 rounded-xl ${
        compact ? 'p-3 space-y-2.5' : 'p-4 space-y-3'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Music className="w-4 h-4 text-amber-400 shrink-0" />
          <span className="text-xs font-semibold text-zinc-100 truncate">
            Импорт с YouTube и YouTube Music на сервер
          </span>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 rounded-lg transition-colors cursor-pointer"
            title="Закрыть панель"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <form onSubmit={handleInspect} className="flex items-center gap-2">
        <input
          type="url"
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          placeholder="https://music.youtube.com/playlist?list=... или ссылка на трек"
          disabled={isInspecting || activeJob?.status === 'running'}
          className="flex-1 min-w-0 px-3 py-1.5 bg-zinc-900 border border-zinc-700 rounded-lg text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-amber-500 transition-colors"
        />
        <button
          type="submit"
          disabled={isInspecting || !urlInput.trim() || activeJob?.status === 'running'}
          className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 border border-zinc-700 text-zinc-100 rounded-lg text-xs font-medium flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
        >
          {isInspecting && <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />}
          <span>{isInspecting ? 'Проверка...' : 'Проверить'}</span>
        </button>
      </form>

      {error && (
        <div className="p-2.5 bg-rose-950/40 border border-rose-500/30 rounded-lg text-[11px] text-rose-300 flex items-start gap-2">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-400" />
          <span className="break-words">{error}</span>
        </div>
      )}

      {inspected && !activeJob && (
        <div className="space-y-2.5 pt-1 border-t border-zinc-800/80">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-zinc-100 truncate">
                {inspected.playlistTitle}
              </div>
              <div className="text-[11px] text-zinc-400 tabular-nums">
                {inspected.kind === 'playlist' ? 'Плейлист' : 'Трек'} · {inspected.tracks.length} шт.
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <label className="text-[11px] text-zinc-400 shrink-0">Папка:</label>
              <input
                type="text"
                value={folderName}
                onChange={(e) => setFolderName(e.target.value)}
                placeholder="YouTube"
                className="w-40 px-2.5 py-1 bg-zinc-900 border border-zinc-700 rounded-lg text-xs text-zinc-100 outline-none focus:border-amber-500"
              />
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] text-zinc-400">
            <button
              type="button"
              onClick={toggleAll}
              className="flex items-center gap-1.5 hover:text-zinc-200 cursor-pointer transition-colors"
            >
              {selectedIds.size === inspected.tracks.length ? (
                <CheckSquare className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <Square className="w-3.5 h-3.5 text-zinc-500" />
              )}
              <span>
                {selectedIds.size === inspected.tracks.length ? 'Снять выделение' : 'Выбрать все'}
              </span>
            </button>
            <span className="tabular-nums">Выбрано: {selectedIds.size}</span>
          </div>

          <div className="max-h-44 overflow-y-auto divide-y divide-zinc-800/60 border border-zinc-800 rounded-lg bg-zinc-900/40 custom-scrollbar">
            {inspected.tracks.map((track) => {
              const checked = selectedIds.has(track.videoId);
              return (
                <button
                  key={track.videoId}
                  type="button"
                  onClick={() => toggleTrack(track.videoId)}
                  className="w-full px-2.5 py-1.5 flex items-center gap-2.5 text-left hover:bg-zinc-800/50 transition-colors cursor-pointer"
                >
                  {checked ? (
                    <CheckSquare className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  ) : (
                    <Square className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] text-zinc-100 truncate">{track.title}</div>
                    <div className="text-[10px] text-zinc-500 truncate">{track.artist}</div>
                  </div>
                  <span className="text-[10px] text-zinc-400 font-mono tabular-nums shrink-0">
                    {track.durationText}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={resetForm}
              className="px-2.5 py-1.5 text-[11px] text-zinc-400 hover:text-zinc-200 cursor-pointer transition-colors"
            >
              Очистить
            </button>
            <button
              type="button"
              onClick={handleStartDownload}
              disabled={isStarting || selectedTracks.length === 0}
              className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-zinc-950 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              {isStarting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span className="tabular-nums">
                Скачать выбранные ({selectedTracks.length}) на сервер
              </span>
            </button>
          </div>
        </div>
      )}

      {activeJob && (
        <div className="space-y-2 pt-2 border-t border-zinc-800/80">
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              {activeJob.status === 'completed' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : activeJob.status === 'failed' ? (
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              ) : (
                <Loader2 className="w-4 h-4 text-amber-400 animate-spin shrink-0" />
              )}
              <span className="text-zinc-100 font-medium truncate">
                {activeJob.status === 'completed'
                  ? `Готово · music/${activeJob.targetFolder}`
                  : activeJob.status === 'failed'
                  ? 'Загрузка завершилась с ошибкой'
                  : `Сохранение в music/${activeJob.targetFolder}...`}
              </span>
            </div>
            <span className="text-[11px] text-zinc-400 font-mono tabular-nums shrink-0">
              {progressStats.done} / {activeJob.total}
            </span>
          </div>

          <div className="h-1.5 w-full bg-zinc-800 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                activeJob.status === 'completed'
                  ? 'bg-emerald-500'
                  : activeJob.status === 'failed'
                  ? 'bg-rose-500'
                  : 'bg-amber-500'
              }`}
              style={{ width: `${progressStats.pct}%` }}
            />
          </div>

          <div className="flex items-center justify-between text-[11px] text-zinc-400 tabular-nums">
            <span>
              Скачано: {activeJob.completedCount} · Пропущено: {activeJob.skippedCount} · Ошибок:{' '}
              {activeJob.failedCount}
            </span>
            {(activeJob.status === 'completed' || activeJob.status === 'failed') && (
              <button
                type="button"
                onClick={resetForm}
                className="text-amber-400 hover:text-amber-300 font-medium cursor-pointer"
              >
                Добавить ещё
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
