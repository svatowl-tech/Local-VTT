import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  Loader2,
  Save,
  Upload,
} from 'lucide-react';
import { TabletopSessionState } from '../../types';
import { BackupInspectResult } from '../../services/apiClient';
import {
  BackupLiveSummaryCounts,
  exportFullBackupArchive,
  getBackupLiveSummaryCounts,
  importBackupArchive,
  inspectBackupArchive,
} from '../../services/backupArchiveService';
import { saveSessionSnapshotToDisk } from '../../services/unifiedAssetFolderService';
import { diskAssetAutoSync } from '../../services/diskAssetAutoSync';

interface LibraryBackupTabProps {
  session: TabletopSessionState;
  pendingBackupFile?: File | null;
  onClearPendingBackupFile?: () => void;
  onApplyImportedSession: (incoming: any, mode: 'merge' | 'replace') => void;
  onNotify: (msg: string, type: 'success' | 'info' | 'error') => void;
}

export const LibraryBackupTab: React.FC<LibraryBackupTabProps> = ({
  session,
  pendingBackupFile,
  onClearPendingBackupFile,
  onApplyImportedSession,
  onNotify,
}) => {
  const [liveCounts, setLiveCounts] = useState<BackupLiveSummaryCounts | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [isInspecting, setIsInspecting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isSavingSnapshot, setIsSavingSnapshot] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [inspection, setInspection] = useState<BackupInspectResult | null>(null);
  const [confirmReplaceMode, setConfirmReplaceMode] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const dragCounterRef = useRef(0);

  useEffect(() => {
    getBackupLiveSummaryCounts(session).then(setLiveCounts).catch(() => {});
  }, [session.tabs?.length, session.maps?.length]);

  const runInspection = async (file: File) => {
    setSelectedFile(file);
    setInspection(null);
    setConfirmReplaceMode(false);
    setIsInspecting(true);
    try {
      const info = await inspectBackupArchive(file);
      setInspection(info);
    } catch (err: any) {
      setSelectedFile(null);
      onNotify(err?.message || 'Не удалось прочитать архив резервной копии', 'error');
    } finally {
      setIsInspecting(false);
    }
  };

  useEffect(() => {
    if (pendingBackupFile) {
      runInspection(pendingBackupFile);
      onClearPendingBackupFile?.();
    }
  }, [pendingBackupFile]);

  const handleExport = async () => {
    setIsExporting(true);
    try {
      const res = await exportFullBackupArchive(session);
      const sizeMb = (res.sizeBytes / (1024 * 1024)).toFixed(1);
      onNotify(
        res.usedOfflineFallback
          ? `Архив «${res.filename}» сохранён локально (${sizeMb} МБ, без файлов диска сервера)`
          : `Полный архив «${res.filename}» готов (${sizeMb} МБ)`,
        res.usedOfflineFallback ? 'info' : 'success'
      );
    } catch (err: any) {
      onNotify(err?.message || 'Ошибка формирования архива', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  const handleImport = async (mode: 'merge' | 'replace') => {
    if (!selectedFile) return;
    setIsImporting(true);
    setConfirmReplaceMode(false);
    try {
      const res = await importBackupArchive(selectedFile, mode, {
        applyImportedSession: onApplyImportedSession,
      });
      setSelectedFile(null);
      setInspection(null);
      const nextCounts = await getBackupLiveSummaryCounts(session).catch(() => null);
      if (nextCounts) setLiveCounts(nextCounts);

      onNotify(
        mode === 'replace'
          ? `Данные заменены · восстановлено файлов: ${res.restoredDiskFiles}, медиа: ${res.restoredIdbMedia}`
          : `Данные объединены · добавлено файлов: ${res.restoredDiskFiles}, пропущено дублей: ${res.skippedDiskFiles}`,
        'success'
      );
    } catch (err: any) {
      onNotify(err?.message || 'Не удалось импортировать архив', 'error');
    } finally {
      setIsImporting(false);
    }
  };

  const handleSaveJsonSnapshot = async () => {
    setIsSavingSnapshot(true);
    try {
      const res = await saveSessionSnapshotToDisk(session);
      await diskAssetAutoSync.manualSync().catch(() => {});
      onNotify(`Снимок сессии сохранён: data/Sessions/${res.filename}`, 'success');
    } catch {
      const blob = new Blob([JSON.stringify(session, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `aethermap-session-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      onNotify('JSON-снимок сессии скачан в загрузки', 'info');
    } finally {
      setIsSavingSnapshot(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar">
      {/* Export Card */}
      <div className="p-4 bg-zinc-950 border border-zinc-800 rounded-xl space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 max-w-xl">
            <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
              <Archive className="w-4 h-4 text-amber-400" />
              <span>Экспорт всего стола и библиотеки (.zip)</span>
            </h3>
            <p className="text-xs text-zinc-400 leading-relaxed">
              В один переносимый архив войдут сцены и вкладки, карты, пропсы, музыка, SFX, хранилище, лор, кампания, инициатива, настройки и локальные файлы IndexedDB.
            </p>
          </div>
          <button
            type="button"
            onClick={handleExport}
            disabled={isExporting}
            className="px-4 py-2 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-zinc-950 rounded-lg text-xs font-bold flex items-center gap-2 cursor-pointer transition-colors shrink-0"
          >
            {isExporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            <span>{isExporting ? 'Сборка архива...' : 'Экспортировать всё в .zip'}</span>
          </button>
        </div>

        {liveCounts && (
          <div className="pt-2 border-t border-zinc-800/80 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tabular-nums">
            <div className="p-2 bg-zinc-900/60 rounded-lg">
              <div className="text-[10px] text-zinc-500">Вкладки / сцены</div>
              <div className="font-semibold text-zinc-100">{liveCounts.tabsCount}</div>
            </div>
            <div className="p-2 bg-zinc-900/60 rounded-lg">
              <div className="text-[10px] text-zinc-500">Карты и пропсы</div>
              <div className="font-semibold text-zinc-100">
                {liveCounts.mapsCount} · {liveCounts.propsCount}
              </div>
            </div>
            <div className="p-2 bg-zinc-900/60 rounded-lg">
              <div className="text-[10px] text-zinc-500">Треки и SFX</div>
              <div className="font-semibold text-zinc-100">
                {liveCounts.tracksCount} · {liveCounts.sfxCount}
              </div>
            </div>
            <div className="p-2 bg-zinc-900/60 rounded-lg">
              <div className="text-[10px] text-zinc-500">Хранилище и лор</div>
              <div className="font-semibold text-zinc-100">
                {liveCounts.vaultCount} · {liveCounts.loreCount}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Import Card */}
      <div
        className={`p-4 bg-zinc-950 border rounded-xl space-y-3 transition-colors ${
          isDragOver ? 'border-amber-400 bg-amber-500/5' : 'border-zinc-800'
        }`}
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
          const zipFile = Array.from(e.dataTransfer.files).find((f) =>
            f.name.toLowerCase().endsWith('.zip')
          );
          if (zipFile) {
            runInspection(zipFile);
          } else {
            onNotify('Выберите файл архива с расширением .zip', 'error');
          }
        }}
      >
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
            <Upload className="w-4 h-4 text-amber-400" />
            <span>Импорт резервного архива (.zip)</span>
          </h3>
          <p className="text-xs text-zinc-400">
            Перед применением архива система покажет состав и спросит, объединить данные с текущими или заменить всё.
          </p>
        </div>

        {!inspection && !isInspecting && (
          <label className="w-full py-8 px-4 border-2 border-dashed border-zinc-700 hover:border-amber-500/70 rounded-xl flex flex-col items-center justify-center gap-2 cursor-pointer transition-colors bg-zinc-900/30">
            <Upload className="w-6 h-6 text-zinc-400" />
            <span className="text-xs font-medium text-zinc-200">
              Перетащите .zip архив сюда или нажмите для выбора
            </span>
            <input
              type="file"
              accept=".zip,application/zip"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) runInspection(file);
              }}
              className="hidden"
            />
          </label>
        )}

        {isInspecting && (
          <div className="py-6 flex items-center justify-center gap-2 text-xs text-amber-300">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Проверка содержимого архива «{selectedFile?.name}»...</span>
          </div>
        )}

        {inspection && selectedFile && (
          <div className="p-3.5 bg-zinc-900/70 border border-zinc-700 rounded-xl space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5 truncate">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="truncate">{selectedFile.name}</span>
                </div>
                <div className="text-[11px] text-zinc-400 mt-0.5 tabular-nums">
                  {inspection.isFullBackup ? 'Полный резервный архив' : 'Архив медиафайлов'} ·{' '}
                  {new Date(inspection.createdAt).toLocaleString()} ·{' '}
                  {(selectedFile.size / (1024 * 1024)).toFixed(1)} МБ
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedFile(null);
                  setInspection(null);
                  setConfirmReplaceMode(false);
                }}
                disabled={isImporting}
                className="text-[11px] text-zinc-400 hover:text-zinc-200 cursor-pointer shrink-0"
              >
                Отмена
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] tabular-nums">
              <div className="p-2 bg-zinc-950 rounded-lg border border-zinc-800">
                <span className="text-zinc-500 block text-[10px]">Сцены / вкладки</span>
                <span className="font-semibold text-zinc-100">{inspection.stats.tabsCount}</span>
              </div>
              <div className="p-2 bg-zinc-950 rounded-lg border border-zinc-800">
                <span className="text-zinc-500 block text-[10px]">Файлов на диске</span>
                <span className="font-semibold text-zinc-100">{inspection.stats.diskFilesCount}</span>
              </div>
              <div className="p-2 bg-zinc-950 rounded-lg border border-zinc-800">
                <span className="text-zinc-500 block text-[10px]">Хранилище / лор</span>
                <span className="font-semibold text-zinc-100">
                  {inspection.stats.vaultCount} · {inspection.stats.loreCount}
                </span>
              </div>
              <div className="p-2 bg-zinc-950 rounded-lg border border-zinc-800">
                <span className="text-zinc-500 block text-[10px]">Медиа IndexedDB</span>
                <span className="font-semibold text-zinc-100">{inspection.stats.idbMediaCount}</span>
              </div>
            </div>

            <div className="pt-1 space-y-2">
              <div className="text-xs font-medium text-zinc-200">
                Выберите способ импорта архива:
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isImporting}
                  onClick={() => handleImport('merge')}
                  className="px-3.5 py-2 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-zinc-950 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  {isImporting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Объединить с текущими</span>
                </button>

                {!confirmReplaceMode ? (
                  <button
                    type="button"
                    disabled={isImporting}
                    onClick={() => setConfirmReplaceMode(true)}
                    className="px-3.5 py-2 bg-zinc-950 hover:bg-rose-950/50 border border-rose-500/40 text-rose-300 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>Заменить всё</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2 px-3 py-1.5 bg-rose-950/40 border border-rose-500/50 rounded-lg">
                    <span className="text-[11px] text-rose-200">
                      Текущие сцены и файлы будут заменены. Подтвердить?
                    </span>
                    <button
                      type="button"
                      disabled={isImporting}
                      onClick={() => handleImport('replace')}
                      className="px-2.5 py-1 bg-rose-600 hover:bg-rose-500 text-white rounded text-[11px] font-bold cursor-pointer"
                    >
                      Да, заменить
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmReplaceMode(false)}
                      className="px-2 py-1 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded text-[11px] cursor-pointer"
                    >
                      Нет
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Legacy Single-Session JSON Snapshot */}
      <div className="p-4 bg-zinc-950 border border-zinc-800 rounded-xl flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h4 className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
            <Save className="w-3.5 h-3.5 text-zinc-400" />
            <span>Быстрый снимок текущей сессии (JSON)</span>
          </h4>
          <p className="text-[11px] text-zinc-500">
            Сохраняет только текущие настройки стола без медиафайлов в data/Sessions/.
          </p>
        </div>
        <button
          type="button"
          onClick={handleSaveJsonSnapshot}
          disabled={isSavingSnapshot}
          className="px-3 py-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
        >
          {isSavingSnapshot ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
          <span>Сохранить JSON</span>
        </button>
      </div>
    </div>
  );
};
