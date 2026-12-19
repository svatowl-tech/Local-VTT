import React, { useEffect, useRef, useState } from 'react';
import {
  Loader2,
  Music,
  Play,
  Upload,
  Volume2,
  Zap,
} from 'lucide-react';
import { audioEngine } from '../../services/audioEngine';
import { uploadBatchAssetsToServer, uploadZipLibraryToServer } from '../../services/apiClient';
import { diskAssetAutoSync } from '../../services/diskAssetAutoSync';
import { YouTubeAudioImportWidget } from './YouTubeAudioImportWidget';

interface LibraryAudioTabProps {
  onOpenAudioPlayer?: () => void;
  onOpenSfxSoundboard?: () => void;
  onNotify: (msg: string, type: 'success' | 'info' | 'error') => void;
}

export const LibraryAudioTab: React.FC<LibraryAudioTabProps> = ({
  onOpenAudioPlayer,
  onOpenSfxSoundboard,
  onNotify,
}) => {
  const [audioState, setAudioState] = useState(() => audioEngine.getState());
  const [uploadSection, setUploadSection] = useState<'music' | 'sfx'>('music');
  const [targetFolder, setTargetFolder] = useState<string>('Custom');
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);
  const dragCounterRef = useRef(0);

  useEffect(() => {
    return audioEngine.subscribe(() => {
      setAudioState(audioEngine.getState());
    });
  }, []);

  const handleUploadFiles = async (files: File[]) => {
    if (files.length === 0) return;
    const folder = targetFolder.trim() || 'Custom';
    setIsUploading(true);
    setUploadProgress(`Загрузка аудио (${files.length})...`);
    try {
      const zipFiles = files.filter((f) => f.name.toLowerCase().endsWith('.zip'));
      const audioFiles = files.filter((f) => !f.name.toLowerCase().endsWith('.zip'));

      let uploaded = 0;
      for (const zf of zipFiles) {
        const res = await uploadZipLibraryToServer(zf, {
          section: uploadSection,
          category: folder,
        });
        uploaded += res.uploadedCount || 0;
      }

      if (audioFiles.length > 0) {
        const entries = audioFiles.map((file) => ({
          file,
          relativePath: `${folder}/${file.name}`,
        }));
        const res = await uploadBatchAssetsToServer(entries, {
          section: uploadSection,
          category: folder,
          autoDetectSections: false,
          onProgress: (done, total) => setUploadProgress(`Сохранение: ${done} / ${total}`),
        });
        uploaded += res.uploadedCount || 0;
      }

      await diskAssetAutoSync.manualSync().catch(() => {});
      onNotify(
        `Добавлено в ${uploadSection}/${folder}: ${uploaded} файлов`,
        'success'
      );
    } catch (err: any) {
      onNotify(err?.message || 'Ошибка загрузки аудиофайлов', 'error');
    } finally {
      setIsUploading(false);
      setUploadProgress('');
    }
  };

  return (
    <div
      className="flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar relative"
      onDragEnter={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        dragCounterRef.current += 1;
        setIsDragOver(true);
      }}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDragLeave={() => {
        dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
        if (dragCounterRef.current === 0) setIsDragOver(false);
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files || e.dataTransfer.files.length === 0) return;
        e.preventDefault();
        dragCounterRef.current = 0;
        setIsDragOver(false);
        handleUploadFiles(Array.from(e.dataTransfer.files));
      }}
    >
      {isDragOver && (
        <div className="absolute inset-3 z-20 border-2 border-dashed border-amber-400 bg-zinc-950/90 rounded-xl flex flex-col items-center justify-center gap-2 pointer-events-none">
          <Upload className="w-7 h-7 text-amber-400" />
          <div className="text-xs font-semibold text-zinc-100">
            Отпустите аудио или .zip для сохранения в {uploadSection}/{targetFolder || 'Custom'}
          </div>
        </div>
      )}

      {/* Quick Actions to Open Separate Player / Soundboard */}
      <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-zinc-950 border border-zinc-800 rounded-xl">
        <div className="text-xs text-zinc-300">
          Плеер и SFX-саундборд открываются отдельными окнами поверх стола и используют эту же библиотеку.
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {onOpenAudioPlayer && (
            <button
              type="button"
              onClick={onOpenAudioPlayer}
              className="px-3 py-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-100 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Music className="w-3.5 h-3.5 text-amber-400" />
              <span>Открыть плеер</span>
            </button>
          )}
          {onOpenSfxSoundboard && (
            <button
              type="button"
              onClick={onOpenSfxSoundboard}
              className="px-3 py-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-100 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Zap className="w-3.5 h-3.5 text-amber-400" />
              <span>SFX Саундборд</span>
            </button>
          )}
        </div>
      </div>

      {/* Batch Audio / ZIP Upload Card */}
      <div className="p-4 bg-zinc-950 border border-zinc-800 rounded-xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-semibold text-zinc-100">Пакетная загрузка музыки и SFX</div>
          <div className="flex items-center border border-zinc-800 rounded-lg overflow-hidden bg-zinc-900">
            <button
              type="button"
              onClick={() => setUploadSection('music')}
              className={`px-2.5 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
                uploadSection === 'music' ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Музыка (music/)
            </button>
            <button
              type="button"
              onClick={() => setUploadSection('sfx')}
              className={`px-2.5 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
                uploadSection === 'sfx' ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Эффекты (sfx/)
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={targetFolder}
            onChange={(e) => setTargetFolder(e.target.value)}
            placeholder={uploadSection === 'music' ? 'Название плейлиста' : 'Банк SFX'}
            className="flex-1 min-w-[180px] px-3 py-1.5 bg-zinc-900 border border-zinc-700 rounded-lg text-xs text-zinc-100 outline-none focus:border-amber-500"
          />
          <label className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-zinc-950 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors shrink-0">
            {isUploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            <span>Выбрать аудио / .zip</span>
            <input
              type="file"
              multiple
              accept="audio/*,.mp3,.ogg,.wav,.flac,.m4a,.aac,.zip,application/zip"
              onChange={(e) => {
                const files = Array.from(e.target.files || []);
                e.target.value = '';
                handleUploadFiles(files);
              }}
              className="hidden"
            />
          </label>
        </div>

        {uploadProgress && (
          <div className="text-[11px] text-amber-300 flex items-center gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>{uploadProgress}</span>
          </div>
        )}
      </div>

      {/* YouTube / YouTube Music Server Downloader */}
      <YouTubeAudioImportWidget
        defaultFolderName={targetFolder}
        onCompleted={(folder) => {
          onNotify(`Аудио с YouTube сохранено в music/${folder}`, 'success');
        }}
      />

      {/* Library Overview: Playlists & SFX */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="p-3 bg-zinc-950 border border-zinc-800 rounded-xl space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-zinc-200">
            <span className="flex items-center gap-1.5">
              <Music className="w-3.5 h-3.5 text-amber-400" />
              Плейлисты
            </span>
            <span className="text-[11px] font-mono text-zinc-500 tabular-nums">
              {audioState.playlists.length}
            </span>
          </div>
          <div className="space-y-1 max-h-56 overflow-y-auto custom-scrollbar">
            {audioState.playlists.map((pl) => (
              <div
                key={pl.id}
                className="px-2.5 py-1.5 bg-zinc-900/60 border border-zinc-800/80 rounded-lg flex items-center justify-between gap-2"
              >
                <div className="min-w-0 flex items-center gap-2">
                  <span className="text-sm shrink-0">{pl.icon || '🎵'}</span>
                  <div className="min-w-0">
                    <div className="text-xs text-zinc-100 truncate">{pl.name}</div>
                    <div className="text-[10px] text-zinc-500 tabular-nums">
                      {pl.tracks.length} треков
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => audioEngine.playPlaylist(pl.id)}
                  className="p-1.5 bg-zinc-800 hover:bg-amber-500 hover:text-zinc-950 text-zinc-300 rounded-md cursor-pointer transition-colors shrink-0"
                  title="Запустить плейлист"
                >
                  <Play className="w-3 h-3 fill-current" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="p-3 bg-zinc-950 border border-zinc-800 rounded-xl space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-zinc-200">
            <span className="flex items-center gap-1.5">
              <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
              Звуковые эффекты (SFX)
            </span>
            <span className="text-[11px] font-mono text-zinc-500 tabular-nums">
              {audioState.soundEffects.length}
            </span>
          </div>
          <div className="space-y-1 max-h-56 overflow-y-auto custom-scrollbar">
            {audioState.soundEffects.slice(0, 40).map((sfx) => (
              <div
                key={sfx.id}
                className="px-2.5 py-1.5 bg-zinc-900/60 border border-zinc-800/80 rounded-lg flex items-center justify-between gap-2"
              >
                <div className="min-w-0 flex items-center gap-2">
                  <span className="text-sm shrink-0">{sfx.icon || '⚡'}</span>
                  <div className="min-w-0">
                    <div className="text-xs text-zinc-100 truncate">{sfx.name}</div>
                    <div className="text-[10px] text-zinc-500 truncate">{sfx.category || 'SFX'}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => audioEngine.playSoundEffect(sfx)}
                  className="p-1.5 bg-zinc-800 hover:bg-emerald-500 hover:text-zinc-950 text-zinc-300 rounded-md cursor-pointer transition-colors shrink-0"
                  title="Проиграть эффект"
                >
                  <Play className="w-3 h-3 fill-current" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
