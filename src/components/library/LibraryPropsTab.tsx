import React, { useMemo, useRef, useState } from 'react';
import {
  Box,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { MapItem } from '../../types';
import { MediaRenderer } from '../MediaRenderer';
import {
  deleteServerAsset,
  uploadBatchAssetsToServer,
  uploadZipLibraryToServer,
} from '../../services/apiClient';
import { diskAssetAutoSync } from '../../services/diskAssetAutoSync';
import { mapLibraryCatalog } from '../../services/mapLibraryCatalog';

const PAGE_SIZE = 24;

interface LibraryPropsTabProps {
  libraryMaps: MapItem[];
  onPlacePropOnCanvas: (item: MapItem) => void;
  onNotify: (msg: string, type: 'success' | 'info' | 'error') => void;
}

export const LibraryPropsTab: React.FC<LibraryPropsTabProps> = ({
  libraryMaps,
  onPlacePropOnCanvas,
  onNotify,
}) => {
  const [section, setSection] = useState<'props' | 'effects'>('props');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const dragCounterRef = useRef(0);

  const items = useMemo(() => {
    const base = libraryMaps.filter((m) =>
      section === 'props' ? m.layer === 'props' : m.layer === 'overhead'
    );
    const q = searchQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter((m) => `${m.name} ${m.category || ''}`.toLowerCase().includes(q));
  }, [libraryMaps, section, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = items.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const handleUploadFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setIsUploading(true);
    setUploadStatus(`Загрузка ${files.length} файлов в ${section}/...`);
    try {
      const zipFiles = files.filter((f) => f.name.toLowerCase().endsWith('.zip'));
      const mediaFiles = files.filter((f) => !f.name.toLowerCase().endsWith('.zip'));

      let uploaded = 0;
      for (const zf of zipFiles) {
        const res = await uploadZipLibraryToServer(zf, { section, category: 'Custom' });
        uploaded += res.uploadedCount || 0;
      }
      if (mediaFiles.length > 0) {
        const entries = mediaFiles.map((file) => ({
          file,
          relativePath: `Custom/${file.name}`,
        }));
        const res = await uploadBatchAssetsToServer(entries, {
          section,
          category: 'Custom',
          autoDetectSections: false,
          onProgress: (done, total) => setUploadStatus(`Загрузка: ${done} / ${total}`),
        });
        uploaded += res.uploadedCount || 0;
      }

      await diskAssetAutoSync.manualSync().catch(() => {});
      onNotify(`Загружено объектов в ${section}/: ${uploaded}`, 'success');
    } catch (err: any) {
      onNotify(err?.message || 'Ошибка загрузки объектов', 'error');
    } finally {
      setIsUploading(false);
      setUploadStatus('');
    }
  };

  const handleDelete = async (item: MapItem) => {
    const isServerUrl = item.url.startsWith('/api/') || item.url.includes('/api/assets/');
    if (isServerUrl) {
      const res = await deleteServerAsset(item.url, section);
      if (!res.success) {
        onNotify(res.error || 'Не удалось удалить файл', 'error');
        setConfirmDeleteId(null);
        return;
      }
      await diskAssetAutoSync.manualSync().catch(() => {});
    }
    mapLibraryCatalog.removeMap(item.id);
    setConfirmDeleteId(null);
    onNotify(`Объект «${item.name}» удалён`, 'info');
  };

  return (
    <div
      className="flex-1 flex flex-col min-h-0 overflow-hidden relative"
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
            Отпустите файлы для сохранения в {section}/
          </div>
        </div>
      )}

      <div className="p-3 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-2 shrink-0 bg-zinc-950/40">
        <div className="flex items-center gap-2 flex-1 min-w-[200px]">
          <div className="flex items-center border border-zinc-800 rounded-lg overflow-hidden bg-zinc-900">
            <button
              type="button"
              onClick={() => {
                setSection('props');
                setPage(1);
              }}
              className={`px-2.5 py-1.5 text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                section === 'props' ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Box className="w-3.5 h-3.5" />
              <span>Пропсы и токены</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSection('effects');
                setPage(1);
              }}
              className={`px-2.5 py-1.5 text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                section === 'effects' ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Видео-эффекты</span>
            </button>
          </div>

          <div className="relative flex-1 max-w-xs">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Поиск..."
              className="w-full pl-8 pr-7 py-1.5 bg-zinc-900 border border-zinc-800 rounded-lg text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-amber-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        <label className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-zinc-950 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors shrink-0">
          {isUploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
          <span>Загрузить в {section}/</span>
          <input
            type="file"
            multiple
            accept="image/*,video/*,.zip,application/zip"
            onChange={(e) => {
              const files = Array.from(e.target.files || []);
              e.target.value = '';
              handleUploadFiles(files);
            }}
            className="hidden"
          />
        </label>
      </div>

      {uploadStatus && (
        <div className="px-3 py-1.5 bg-amber-500/10 border-b border-amber-500/20 text-[11px] text-amber-300 flex items-center gap-2 shrink-0">
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          <span>{uploadStatus}</span>
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-3 custom-scrollbar">
        {pageItems.length === 0 ? (
          <div className="h-full min-h-[240px] flex flex-col items-center justify-center text-center gap-2.5 p-6 border border-dashed border-zinc-800 rounded-xl bg-zinc-950/40">
            {section === 'props' ? (
              <Box className="w-9 h-9 text-zinc-600" />
            ) : (
              <Sparkles className="w-9 h-9 text-zinc-600" />
            )}
            <div className="text-sm font-semibold text-zinc-200">
              {section === 'props' ? 'Нет загруженных пропсов' : 'Нет видео-эффектов'}
            </div>
            <div className="text-xs text-zinc-500 max-w-sm">
              Перетащите PNG/WebP/WebM/MP4 файлы или ZIP-архив прямо в эту область.
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
            {pageItems.map((item) => {
              const isConfirming = confirmDeleteId === item.id;
              return (
                <div
                  key={item.id}
                  className="rounded-xl border border-zinc-800 hover:border-zinc-700 bg-zinc-950 overflow-hidden flex flex-col"
                >
                  <div className="aspect-square bg-zinc-900 overflow-hidden flex items-center justify-center">
                    <MediaRenderer
                      mapItem={item}
                      className="w-full h-full object-contain p-1"
                      isThumbnail={true}
                    />
                  </div>
                  <div className="p-2 flex flex-col gap-1.5">
                    <div className="text-[11px] font-medium text-zinc-100 truncate" title={item.name}>
                      {item.name}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onPlacePropOnCanvas(item)}
                        className="flex-1 px-2 py-1 bg-zinc-900 hover:bg-amber-500 hover:text-zinc-950 border border-zinc-700 text-zinc-200 rounded-md text-[10px] font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors"
                      >
                        <Plus className="w-3 h-3" />
                        <span>На сцену</span>
                      </button>

                      {isConfirming ? (
                        <button
                          type="button"
                          onClick={() => handleDelete(item)}
                          className="px-1.5 py-1 bg-rose-600 text-white rounded text-[10px] font-semibold cursor-pointer"
                        >
                          Да
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(item.id)}
                          className="p-1 text-zinc-500 hover:text-rose-400 rounded cursor-pointer"
                          title="Удалить"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="px-3 py-2 border-t border-zinc-800 bg-zinc-950/60 flex items-center justify-between text-[11px] text-zinc-400 shrink-0 tabular-nums">
        <span>
          Показано {pageItems.length} из {items.length}
        </span>
        {totalPages > 1 && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="p-1 bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 border border-zinc-800 rounded cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono px-1">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="p-1 bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 border border-zinc-800 rounded cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
