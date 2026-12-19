import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Folder,
  FolderPlus,
  Image as ImageIcon,
  Layers,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { MapItem } from '../../types';
import { MediaRenderer } from '../MediaRenderer';
import { useAiConfig, runAiAssist } from '../../services/aiConfigService';
import { AiAssistInlinePanel } from '../ai/AiAssistInlinePanel';
import {
  createServerCategory,
  deleteServerAsset,
  moveServerAssetCategory,
  uploadBatchAssetsToServer,
  uploadZipLibraryToServer,
} from '../../services/apiClient';
import { diskAssetAutoSync } from '../../services/diskAssetAutoSync';
import { mapLibraryCatalog } from '../../services/mapLibraryCatalog';

const PAGE_SIZE = 24;

interface LibraryMapsTabProps {
  libraryMaps: MapItem[];
  categories: string[];
  activeMapId: string | null;
  onSelectActiveMap: (map: MapItem) => void;
  onOpenMapInNewTab: (map: MapItem) => void;
  onUpdateCategories: (categories: string[]) => void;
  onDeleteMapFromSession?: (mapId: string) => void;
  onExternalMapsDrop?: (files: File[]) => void;
  onNotify: (msg: string, type: 'success' | 'info' | 'error') => void;
}

export const LibraryMapsTab: React.FC<LibraryMapsTabProps> = ({
  libraryMaps,
  categories,
  activeMapId,
  onSelectActiveMap,
  onOpenMapInNewTab,
  onUpdateCategories,
  onDeleteMapFromSession,
  onExternalMapsDrop,
  onNotify,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [typeFilter, setTypeFilter] = useState<'all' | 'image' | 'video'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [newCategoryName, setNewCategoryName] = useState<string>('');
  const [showNewCatInput, setShowNewCatInput] = useState<boolean>(false);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [uploadProgress, setUploadProgress] = useState<string>('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const dragCounterRef = useRef(0);

  const { isAiEnabled } = useAiConfig();
  const [aiMetadataModal, setAiMetadataModal] = useState<{
    map: MapItem;
    isLoading: boolean;
    error: string | null;
    result: {
      name?: string;
      category?: string;
      tags?: string[];
      description?: string;
    } | null;
    rawText?: string;
  } | null>(null);
  const [aiAbortController, setAiAbortController] = useState<AbortController | null>(null);

  const handleGenerateMapMetadata = async (map: MapItem) => {
    if (!isAiEnabled) return;
    const controller = new AbortController();
    setAiAbortController(controller);
    setAiMetadataModal({
      map,
      isLoading: true,
      error: null,
      result: null,
    });

    try {
      const fileName = (map.url || '').split('/').pop() || map.name;
      const res = await runAiAssist(
        'map_metadata',
        {
          fileName,
          name: map.name,
          category: map.category,
          format: map.format,
          width: map.width,
          height: map.height,
          currentTags: map.tags,
          currentDescription: map.description,
        },
        controller.signal
      );

      let parsed = res.data;
      if (!parsed && typeof res.text === 'string') {
        try {
          const jsonMatch = res.text.match(/\{[\s\S]*\}/);
          if (jsonMatch) parsed = JSON.parse(jsonMatch[0]);
        } catch {
          // ignore
        }
      }

      setAiMetadataModal({
        map,
        isLoading: false,
        error: null,
        result: parsed || null,
        rawText: res.text,
      });
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        setAiMetadataModal((prev) =>
          prev
            ? {
                ...prev,
                isLoading: false,
                error: err.message || 'Ошибка генерации метаданных карты',
              }
            : null
        );
      }
    } finally {
      setAiAbortController(null);
    }
  };

  const handleApplyAiMapMetadata = (
    map: MapItem,
    updates: { name?: string; category?: string; tags?: string[]; description?: string }
  ) => {
    const patch: Partial<MapItem> = {};
    if (updates.name && updates.name.trim()) patch.name = updates.name.trim();
    if (updates.category && updates.category.trim()) patch.category = updates.category.trim();
    if (Array.isArray(updates.tags) && updates.tags.length > 0) patch.tags = updates.tags;
    if (updates.description && updates.description.trim()) patch.description = updates.description.trim();

    mapLibraryCatalog.updateMapMetadata(map.id, patch);
    onNotify('Метаданные карты успешно обновлены', 'success');
    setAiMetadataModal(null);
  };

  const backgroundMaps = useMemo(
    () => libraryMaps.filter((m) => !m.layer || m.layer === 'background'),
    [libraryMaps]
  );

  const allCategories = useMemo(() => {
    const set = new Set<string>(categories);
    backgroundMaps.forEach((m) => {
      if (m.category) set.add(m.category);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ru'));
  }, [categories, backgroundMaps]);

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    backgroundMaps.forEach((m) => {
      const cat = m.category || 'Custom';
      counts.set(cat, (counts.get(cat) || 0) + 1);
    });
    return counts;
  }, [backgroundMaps]);

  const filteredMaps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return backgroundMaps.filter((m) => {
      if (selectedCategory !== 'ALL' && (m.category || 'Custom') !== selectedCategory) return false;
      if (typeFilter === 'image' && m.type !== 'image') return false;
      if (typeFilter === 'video' && m.type !== 'video') return false;
      if (q) {
        const hay = `${m.name} ${m.category || ''} ${(m.tags || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [backgroundMaps, selectedCategory, typeFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredMaps.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filteredMaps.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const targetCategoryForUpload = selectedCategory !== 'ALL' ? selectedCategory : 'Custom';

  const handleCreateCategory = async () => {
    const trimmed = newCategoryName.trim();
    if (!trimmed) return;
    const res = await createServerCategory('maps', trimmed);
    if (res.success) {
      const nextCats = Array.from(new Set([...allCategories, res.category || trimmed]));
      onUpdateCategories(nextCats);
      mapLibraryCatalog.setCategories(nextCats);
      setSelectedCategory(res.category || trimmed);
      setNewCategoryName('');
      setShowNewCatInput(false);
      onNotify(`Категория «${res.category || trimmed}» создана`, 'success');
    } else {
      const nextCats = Array.from(new Set([...allCategories, trimmed]));
      onUpdateCategories(nextCats);
      mapLibraryCatalog.setCategories(nextCats);
      setSelectedCategory(trimmed);
      setNewCategoryName('');
      setShowNewCatInput(false);
      onNotify(`Категория «${trimmed}» добавлена локально`, 'info');
    }
  };

  const handleUploadFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setIsUploading(true);
    setUploadProgress(`Загрузка ${files.length} файлов...`);
    try {
      const zipFiles = files.filter((f) => f.name.toLowerCase().endsWith('.zip'));
      const mediaFiles = files.filter((f) => !f.name.toLowerCase().endsWith('.zip'));

      let uploadedTotal = 0;
      let skippedTotal = 0;

      for (const zf of zipFiles) {
        setUploadProgress(`Распаковка «${zf.name}»...`);
        const zr = await uploadZipLibraryToServer(zf, {
          section: 'maps',
          category: targetCategoryForUpload,
        });
        uploadedTotal += zr.uploadedCount || 0;
        skippedTotal += zr.skippedCount || 0;
      }

      if (mediaFiles.length > 0) {
        const entries = mediaFiles.map((file) => {
          const rel = (file as any).webkitRelativePath || '';
          return {
            file,
            relativePath: rel || `${targetCategoryForUpload}/${file.name}`,
          };
        });
        const br = await uploadBatchAssetsToServer(entries, {
          section: 'maps',
          category: targetCategoryForUpload,
          autoDetectSections: false,
          chunkSize: 16,
          onProgress: (done, total, label) => {
            setUploadProgress(`Сохранение: ${done} / ${total}${label ? ` · ${label}` : ''}`);
          },
        });
        uploadedTotal += br.uploadedCount || 0;
        skippedTotal += br.skippedCount || 0;
      }

      await diskAssetAutoSync.manualSync().catch(() => {});
      onNotify(
        `Добавлено карт: ${uploadedTotal}${skippedTotal > 0 ? ` · пропущено дублей: ${skippedTotal}` : ''}`,
        'success'
      );
    } catch (err: any) {
      if (onExternalMapsDrop && files.some((f) => f.type.startsWith('image/') || f.type.startsWith('video/'))) {
        onExternalMapsDrop(files);
        onNotify('Сервер недоступен — файлы открыты локально в новых сценах', 'info');
      } else {
        onNotify(err?.message || 'Ошибка загрузки карт', 'error');
      }
    } finally {
      setIsUploading(false);
      setUploadProgress('');
    }
  };

  const handleMoveCategory = async (map: MapItem, newCat: string) => {
    if (!newCat || newCat === map.category) return;
    const isServerUrl = map.url.startsWith('/api/') || map.url.includes('/api/assets/');
    if (isServerUrl) {
      const res = await moveServerAssetCategory('maps', map.url, newCat);
      if (res.success && res.url) {
        mapLibraryCatalog.mergeLibraryMaps([{ ...map, category: newCat, url: res.url, thumbnailUrl: res.url }], [newCat]);
        await diskAssetAutoSync.manualSync().catch(() => {});
        onNotify(`Карта «${map.name}» перемещена в «${newCat}»`, 'success');
        return;
      }
      onNotify(res.error || 'Не удалось переместить файл', 'error');
      return;
    }
    mapLibraryCatalog.mergeLibraryMaps([{ ...map, category: newCat }], [newCat]);
    onNotify(`Категория обновлена на «${newCat}»`, 'info');
  };

  const handleDeleteMap = async (map: MapItem) => {
    const isServerUrl = map.url.startsWith('/api/') || map.url.includes('/api/assets/');
    if (isServerUrl) {
      const res = await deleteServerAsset(map.url, 'maps');
      if (!res.success) {
        onNotify(res.error || 'Не удалось удалить файл на сервере', 'error');
        setConfirmDeleteId(null);
        return;
      }
      await diskAssetAutoSync.manualSync().catch(() => {});
    }
    mapLibraryCatalog.removeMap(map.id);
    onDeleteMapFromSession?.(map.id);
    setConfirmDeleteId(null);
    onNotify(`Карта «${map.name}» удалена`, 'info');
  };

  return (
    <div className="flex-1 flex min-h-0 overflow-hidden">
      {/* Left Categories Rail */}
      <div className="w-44 shrink-0 border-r border-zinc-800 bg-zinc-950/60 flex flex-col min-h-0">
        <div className="px-3 py-2.5 flex items-center justify-between border-b border-zinc-800/80">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Категории
          </span>
          <button
            type="button"
            onClick={() => setShowNewCatInput((v) => !v)}
            className="p-1 text-zinc-400 hover:text-amber-400 hover:bg-zinc-800 rounded transition-colors cursor-pointer"
            title="Новая папка категории"
          >
            <FolderPlus className="w-3.5 h-3.5" />
          </button>
        </div>

        {showNewCatInput && (
          <div className="p-2 border-b border-zinc-800/80 flex items-center gap-1">
            <input
              type="text"
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleCreateCategory()}
              placeholder="Подземелья..."
              autoFocus
              className="flex-1 min-w-0 px-2 py-1 bg-zinc-900 border border-zinc-700 rounded text-[11px] text-zinc-100 outline-none focus:border-amber-500"
            />
            <button
              type="button"
              onClick={handleCreateCategory}
              className="p-1 bg-amber-500 text-zinc-950 rounded hover:bg-amber-400 cursor-pointer"
            >
              <Check className="w-3 h-3" />
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5 custom-scrollbar">
          <button
            type="button"
            onClick={() => {
              setSelectedCategory('ALL');
              setPage(1);
            }}
            className={`w-full px-2.5 py-1.5 rounded-lg text-[11px] flex items-center justify-between transition-colors cursor-pointer ${
              selectedCategory === 'ALL'
                ? 'bg-amber-500/15 text-amber-300 font-semibold'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900'
            }`}
          >
            <span className="truncate">Все карты</span>
            <span className="text-[10px] font-mono tabular-nums opacity-75">
              {backgroundMaps.length}
            </span>
          </button>

          {allCategories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setSelectedCategory(cat);
                setPage(1);
              }}
              className={`w-full px-2.5 py-1.5 rounded-lg text-[11px] flex items-center justify-between transition-colors cursor-pointer ${
                selectedCategory === cat
                  ? 'bg-amber-500/15 text-amber-300 font-semibold'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900'
              }`}
            >
              <span className="flex items-center gap-1.5 truncate">
                <Folder className="w-3 h-3 shrink-0 opacity-70" />
                <span className="truncate">{cat}</span>
              </span>
              <span className="text-[10px] font-mono tabular-nums opacity-75">
                {categoryCounts.get(cat) || 0}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Main Content */}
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
              Отпустите карты или .zip для сохранения в «{targetCategoryForUpload}»
            </div>
          </div>
        )}

        {/* Toolbar */}
        <div className="p-3 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-2 shrink-0 bg-zinc-950/40">
          <div className="flex items-center gap-2 flex-1 min-w-[200px]">
            <div className="relative flex-1 max-w-xs">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Поиск по названию или тегам..."
                className="w-full pl-8 pr-7 py-1.5 bg-zinc-900 border border-zinc-800 rounded-lg text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-amber-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setPage(1);
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="flex items-center border border-zinc-800 rounded-lg overflow-hidden bg-zinc-900">
              {(['all', 'image', 'video'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setTypeFilter(t);
                    setPage(1);
                  }}
                  className={`px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                    typeFilter === t
                      ? 'bg-amber-500 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {t === 'all' ? 'Все' : t === 'image' ? 'Фото' : 'Видео'}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <label className="px-2.5 py-1.5 bg-amber-500 hover:bg-amber-400 text-zinc-950 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors">
              {isUploading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              <span>Загрузить</span>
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

            <label className="px-2.5 py-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors">
              <Folder className="w-3.5 h-3.5 text-amber-400" />
              <span>Папка</span>
              <input
                type="file"
                // @ts-ignore
                webkitdirectory=""
                directory=""
                multiple
                onChange={(e) => {
                  const files = Array.from(e.target.files || []);
                  e.target.value = '';
                  handleUploadFiles(files);
                }}
                className="hidden"
              />
            </label>
          </div>
        </div>

        {uploadProgress && (
          <div className="px-3 py-1.5 bg-amber-500/10 border-b border-amber-500/20 text-[11px] text-amber-300 flex items-center gap-2 shrink-0">
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span className="truncate">{uploadProgress}</span>
          </div>
        )}

        {/* Grid */}
        <div className="flex-1 overflow-y-auto p-3 custom-scrollbar">
          {pageItems.length === 0 ? (
            <div className="h-full min-h-[240px] flex flex-col items-center justify-center text-center gap-3 p-6 border border-dashed border-zinc-800 rounded-xl bg-zinc-950/40">
              <ImageIcon className="w-9 h-9 text-zinc-600" />
              <div className="space-y-1">
                <div className="text-sm font-semibold text-zinc-200">Карты не найдены</div>
                <div className="text-xs text-zinc-500 max-w-sm">
                  Перетащите изображения, видео или .zip архив прямо сюда или очистите фильтры.
                </div>
              </div>
              {(searchQuery || selectedCategory !== 'ALL' || typeFilter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedCategory('ALL');
                    setTypeFilter('all');
                    setPage(1);
                  }}
                  className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-lg text-xs font-medium cursor-pointer"
                >
                  Сбросить фильтры
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
              {pageItems.map((map) => {
                const isActive = activeMapId === map.id;
                const isConfirming = confirmDeleteId === map.id;

                return (
                  <div
                    key={map.id}
                    className={`group rounded-xl border bg-zinc-950 overflow-hidden flex flex-col transition-colors ${
                      isActive ? 'border-amber-500' : 'border-zinc-800 hover:border-zinc-700'
                    }`}
                  >
                    <div className="relative aspect-video bg-zinc-900 overflow-hidden">
                      <MediaRenderer
                        mapItem={map}
                        className="w-full h-full object-cover"
                        isThumbnail={true}
                      />
                      <div className="absolute top-1.5 right-1.5 flex items-center gap-1 bg-zinc-950/80 px-1.5 py-0.5 rounded text-[10px] text-zinc-200 font-mono">
                        {map.type === 'video' ? (
                          <Video className="w-3 h-3 text-amber-400" />
                        ) : (
                          <ImageIcon className="w-3 h-3 text-zinc-400" />
                        )}
                        <span>{map.format?.toUpperCase() || (map.type === 'video' ? 'MP4' : 'PNG')}</span>
                      </div>
                    </div>

                    <div className="p-2.5 flex-1 flex flex-col gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-zinc-100 truncate" title={map.name}>
                          {map.name}
                        </div>
                        <div className="text-[10px] text-zinc-500 truncate tabular-nums">
                          {map.width}×{map.height}
                          {map.fileSize > 0 ? ` · ${(map.fileSize / (1024 * 1024)).toFixed(1)} МБ` : ''}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 mt-auto">
                        <button
                          type="button"
                          onClick={() => onOpenMapInNewTab(map)}
                          className="flex-1 px-2 py-1 bg-amber-500 hover:bg-amber-400 text-zinc-950 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors"
                          title="Открыть карту в новой вкладке-сцене"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Вкладка</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onSelectActiveMap(map)}
                          className="px-2 py-1 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 rounded-md text-[11px] font-medium flex items-center gap-1 cursor-pointer transition-colors"
                          title="Добавить на текущую сцену"
                        >
                          <Layers className="w-3 h-3" />
                          <span>На стол</span>
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-1 pt-1 border-t border-zinc-800/80">
                        <select
                          value={map.category || 'Custom'}
                          onChange={(e) => handleMoveCategory(map, e.target.value)}
                          className="flex-1 min-w-0 bg-zinc-900 border border-zinc-800 rounded px-1.5 py-0.5 text-[10px] text-zinc-300 outline-none focus:border-amber-500 cursor-pointer"
                          title="Переместить в другую категорию"
                        >
                          {allCategories.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>

                        {isAiEnabled && (
                          <button
                            type="button"
                            onClick={() => handleGenerateMapMetadata(map)}
                            className="p-1 text-amber-400 hover:text-amber-300 hover:bg-zinc-900 rounded transition-colors cursor-pointer shrink-0"
                            title="Сгенерировать автотеги, название и описание через ИИ"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                          </button>
                        )}

                        {isConfirming ? (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleDeleteMap(map)}
                              className="px-1.5 py-0.5 bg-rose-600 hover:bg-rose-500 text-white rounded text-[10px] font-semibold cursor-pointer"
                            >
                              Да
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-1.5 py-0.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded text-[10px] cursor-pointer"
                            >
                              Нет
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(map.id)}
                            className="p-1 text-zinc-500 hover:text-rose-400 rounded transition-colors cursor-pointer shrink-0"
                            title="Удалить карту"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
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

        {/* Pagination Footer */}
        <div className="px-3 py-2 border-t border-zinc-800 bg-zinc-950/60 flex items-center justify-between text-[11px] text-zinc-400 shrink-0 tabular-nums">
          <span>
            Показано {pageItems.length} из {filteredMaps.length}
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

      {/* AI Metadata Inspection / Editor Modal */}
      {aiMetadataModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/80 backdrop-blur-md p-4 animate-in fade-in duration-200 select-none"
          role="dialog"
          aria-modal="true"
        >
          <div className="relative w-full max-w-lg bg-zinc-900 border border-zinc-700/80 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-5 py-3.5 bg-zinc-950/80 border-b border-zinc-800 flex items-center justify-between">
              <div className="flex items-center space-x-2.5">
                <div className="p-1.5 bg-amber-500/10 border border-amber-500/20 rounded-lg text-amber-400">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-zinc-100 flex items-center gap-1.5">
                    <span>Автотеги и описание карты</span>
                    <span className="text-[10px] text-zinc-400 font-mono">(Custom API)</span>
                  </h3>
                  <div className="text-[11px] text-zinc-400 truncate max-w-xs">
                    {aiMetadataModal.map.name}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  aiAbortController?.abort();
                  setAiMetadataModal(null);
                }}
                className="p-1 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              <div className="flex items-center gap-3 p-3 bg-zinc-950/60 border border-zinc-800 rounded-xl">
                <div className="w-20 h-14 rounded-lg bg-zinc-900 overflow-hidden border border-zinc-700 shrink-0 relative">
                  <MediaRenderer
                    mapItem={aiMetadataModal.map}
                    className="w-full h-full object-cover"
                    isThumbnail={true}
                  />
                </div>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="text-xs font-semibold text-zinc-200 truncate">
                    {aiMetadataModal.map.name}
                  </div>
                  <div className="text-[11px] text-zinc-400">
                    Категория: {aiMetadataModal.map.category || 'Без категории'}
                  </div>
                  <div className="text-[10px] text-zinc-500 font-mono tabular-nums">
                    {aiMetadataModal.map.width}×{aiMetadataModal.map.height} · {aiMetadataModal.map.format?.toUpperCase()}
                  </div>
                </div>
              </div>

              {aiMetadataModal.isLoading && (
                <div className="py-8 flex flex-col items-center justify-center gap-2 text-center text-zinc-400">
                  <Loader2 className="w-6 h-6 animate-spin text-amber-400" />
                  <div className="text-xs">Генерация названия, тегов и описания карты...</div>
                </div>
              )}

              {aiMetadataModal.error && (
                <div className="p-3 bg-rose-950/40 border border-rose-800/60 rounded-xl text-rose-300 text-xs flex flex-col gap-2">
                  <div>{aiMetadataModal.error}</div>
                  <button
                    type="button"
                    onClick={() => handleGenerateMapMetadata(aiMetadataModal.map)}
                    className="self-start px-2.5 py-1 bg-rose-900 hover:bg-rose-800 text-white rounded text-[11px] font-medium cursor-pointer"
                  >
                    Повторить
                  </button>
                </div>
              )}

              {!aiMetadataModal.isLoading && !aiMetadataModal.error && (aiMetadataModal.result || aiMetadataModal.rawText) && (
                <div className="space-y-3 text-xs">
                  {aiMetadataModal.result?.name && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-medium text-zinc-400">Рекомендуемое название:</div>
                      <div className="p-2 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-200 font-medium">
                        {aiMetadataModal.result.name}
                      </div>
                    </div>
                  )}

                  {aiMetadataModal.result?.category && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-medium text-zinc-400">Рекомендуемая категория:</div>
                      <div className="p-2 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-200">
                        {aiMetadataModal.result.category}
                      </div>
                    </div>
                  )}

                  {Array.isArray(aiMetadataModal.result?.tags) && aiMetadataModal.result!.tags.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-medium text-zinc-400">Автотеги:</div>
                      <div className="flex flex-wrap gap-1.5">
                        {aiMetadataModal.result!.tags.map((t, idx) => (
                          <span
                            key={idx}
                            className="px-2 py-0.5 bg-zinc-800 border border-zinc-700 text-zinc-300 rounded text-[11px]"
                          >
                            #{t.replace(/^#/, '')}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {(aiMetadataModal.result?.description || aiMetadataModal.rawText) && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-medium text-zinc-400">Описание / Атмосфера:</div>
                      <div className="p-2.5 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-300 whitespace-pre-wrap leading-relaxed text-[11px]">
                        {aiMetadataModal.result?.description || aiMetadataModal.rawText}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 bg-zinc-950/80 border-t border-zinc-800 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  aiAbortController?.abort();
                  setAiMetadataModal(null);
                }}
                className="px-3.5 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-lg text-xs cursor-pointer"
              >
                Отмена
              </button>

              <div className="flex items-center gap-2">
                {aiMetadataModal.result && (
                  <button
                    type="button"
                    onClick={() =>
                      handleApplyAiMapMetadata(aiMetadataModal.map, {
                        tags: aiMetadataModal.result?.tags,
                        description: aiMetadataModal.result?.description,
                      })
                    }
                    className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 rounded-lg text-xs font-medium cursor-pointer"
                  >
                    Только теги и описание
                  </button>
                )}
                <button
                  type="button"
                  disabled={aiMetadataModal.isLoading || (!aiMetadataModal.result && !aiMetadataModal.rawText)}
                  onClick={() =>
                    handleApplyAiMapMetadata(aiMetadataModal.map, {
                      name: aiMetadataModal.result?.name,
                      category: aiMetadataModal.result?.category,
                      tags: aiMetadataModal.result?.tags,
                      description: aiMetadataModal.result?.description || aiMetadataModal.rawText,
                    })
                  }
                  className="px-4 py-1.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-zinc-950 font-bold rounded-lg text-xs flex items-center gap-1.5 cursor-pointer transition-colors shadow-sm"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Применить к карте</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
