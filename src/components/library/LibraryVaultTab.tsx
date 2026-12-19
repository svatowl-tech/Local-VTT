import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  MapPin,
  RefreshCw,
  Save,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { MapVaultItem, WorkspaceTab } from '../../types';
import { mapVaultService } from '../../services/mapVaultService';

const PAGE_SIZE = 24;

interface LibraryVaultTabProps {
  activeTab: WorkspaceTab | null;
  onOpenVaultAsTab: (item: MapVaultItem) => void;
  onPlacePortalOnCanvas: (item: MapVaultItem) => void;
  onOpenSaveTabModal?: () => void;
  onNotify: (msg: string, type: 'success' | 'info' | 'error') => void;
}

export const LibraryVaultTab: React.FC<LibraryVaultTabProps> = ({
  activeTab,
  onOpenVaultAsTab,
  onPlacePortalOnCanvas,
  onOpenSaveTabModal,
  onNotify,
}) => {
  const [items, setItems] = useState<MapVaultItem[]>(() => mapVaultService.getAllItems());
  const [categories, setCategories] = useState<string[]>(() => mapVaultService.getCategories());
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmOverwriteId, setConfirmOverwriteId] = useState<string | null>(null);

  useEffect(() => {
    const refresh = () => {
      setItems(mapVaultService.getAllItems());
      setCategories(mapVaultService.getCategories());
    };
    return mapVaultService.subscribe(refresh);
  }, []);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (selectedCategory !== 'ALL' && item.category !== selectedCategory) return false;
      if (q) {
        const hay = `${item.name} ${item.category} ${item.description || ''} ${(item.tags || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, selectedCategory, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const downloadJson = (content: string, filename: string) => {
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportAll = () => {
    const json = mapVaultService.exportAllPackage();
    downloadJson(json, `aethermap-vault-${new Date().toISOString().slice(0, 10)}.json`);
    onNotify('Хранилище сцен экспортировано в JSON', 'success');
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const res = mapVaultService.importFromJson(text);
      if (res.success) {
        onNotify(`Импортировано сцен в хранилище: ${res.count}`, 'success');
      } else {
        onNotify(res.error || 'Не удалось импортировать JSON', 'error');
      }
    } catch (err: any) {
      onNotify(err?.message || 'Ошибка чтения JSON', 'error');
    }
  };

  const handleOverwrite = (item: MapVaultItem) => {
    if (!activeTab) return;
    const ok = mapVaultService.updateVaultItemFromTab(item.id, activeTab);
    setConfirmOverwriteId(null);
    if (ok) {
      onNotify(`Сцена «${item.name}» обновлена из текущей вкладки`, 'success');
    }
  };

  const handleDelete = (item: MapVaultItem) => {
    mapVaultService.deleteItem(item.id);
    setConfirmDeleteId(null);
    onNotify(`Сцена «${item.name}» удалена из хранилища`, 'info');
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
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
              placeholder="Поиск сцен..."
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

          <select
            value={selectedCategory}
            onChange={(e) => {
              setSelectedCategory(e.target.value);
              setPage(1);
            }}
            className="bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 outline-none focus:border-amber-500 cursor-pointer"
          >
            <option value="ALL">Все категории ({items.length})</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
          {onOpenSaveTabModal && (
            <button
              type="button"
              onClick={onOpenSaveTabModal}
              className="px-2.5 py-1.5 bg-amber-500 hover:bg-amber-400 text-zinc-950 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Сохранить текущую сцену</span>
            </button>
          )}
          <label className="px-2.5 py-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors">
            <Upload className="w-3.5 h-3.5 text-amber-400" />
            <span>JSON</span>
            <input type="file" accept=".json,application/json" onChange={handleImportJson} className="hidden" />
          </label>
          <button
            type="button"
            onClick={handleExportAll}
            className="px-2.5 py-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-zinc-400" />
            <span>Экспорт</span>
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 custom-scrollbar">
        {pageItems.length === 0 ? (
          <div className="h-full min-h-[240px] flex flex-col items-center justify-center text-center gap-3 p-6 border border-dashed border-zinc-800 rounded-xl bg-zinc-950/40">
            <Archive className="w-9 h-9 text-zinc-600" />
            <div className="space-y-1">
              <div className="text-sm font-semibold text-zinc-200">Сохранённых сцен нет</div>
              <div className="text-xs text-zinc-500 max-w-sm">
                Сохраните активную вкладку со всеми объектами, туманом и сеткой, чтобы переиспользовать её в кампаниях.
              </div>
            </div>
            {onOpenSaveTabModal && (
              <button
                type="button"
                onClick={onOpenSaveTabModal}
                className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-zinc-950 rounded-lg text-xs font-semibold cursor-pointer"
              >
                Сохранить текущую сцену
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {pageItems.map((item) => {
              const isDeleting = confirmDeleteId === item.id;
              const isOverwriting = confirmOverwriteId === item.id;
              return (
                <div
                  key={item.id}
                  className="rounded-xl border border-zinc-800 hover:border-zinc-700 bg-zinc-950 overflow-hidden flex flex-col"
                >
                  <div className="aspect-video bg-zinc-900 relative overflow-hidden">
                    {item.thumbnailUrl ? (
                      <img
                        src={item.thumbnailUrl}
                        alt={item.name}
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-zinc-700">
                        <Archive className="w-8 h-8" />
                      </div>
                    )}
                    <div className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 bg-zinc-950/85 rounded text-[10px] text-zinc-200">
                      {item.category}
                    </div>
                  </div>

                  <div className="p-3 flex-1 flex flex-col gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-zinc-100 truncate">{item.name}</div>
                      <div className="text-[11px] text-zinc-500 line-clamp-2 mt-0.5">
                        {item.description || 'Сохраненная сцена'}
                      </div>
                    </div>

                    <div className="text-[10px] text-zinc-500 tabular-nums">
                      Объектов: {item.tabSnapshot?.maps?.length || 0} · Пропсов:{' '}
                      {item.stats?.propsCount || 0} · Рисунков:{' '}
                      {item.tabSnapshot?.drawings?.length || (item.stats?.hasDrawings ? 'есть' : 0)}
                    </div>

                    <div className="flex items-center gap-1.5 mt-auto">
                      <button
                        type="button"
                        onClick={() => onOpenVaultAsTab(item)}
                        className="flex-1 px-2 py-1.5 bg-amber-500 hover:bg-amber-400 text-zinc-950 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Открыть</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onPlacePortalOnCanvas(item)}
                        className="px-2 py-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 rounded-lg text-[11px] font-medium flex items-center gap-1 cursor-pointer transition-colors"
                        title="Разместить портал на текущей карте"
                      >
                        <MapPin className="w-3 h-3 text-amber-400" />
                        <span>Портал</span>
                      </button>
                    </div>

                    <div className="flex items-center justify-between pt-1.5 border-t border-zinc-800/80">
                      {isOverwriting ? (
                        <div className="flex items-center gap-1 text-[10px]">
                          <span className="text-amber-300">Перезаписать?</span>
                          <button
                            type="button"
                            onClick={() => handleOverwrite(item)}
                            className="px-1.5 py-0.5 bg-amber-500 text-zinc-950 rounded font-semibold cursor-pointer"
                          >
                            Да
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmOverwriteId(null)}
                            className="px-1.5 py-0.5 bg-zinc-800 text-zinc-300 rounded cursor-pointer"
                          >
                            Нет
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmOverwriteId(item.id)}
                          disabled={!activeTab}
                          className="text-[10px] text-zinc-400 hover:text-amber-300 disabled:opacity-40 flex items-center gap-1 cursor-pointer transition-colors"
                          title="Перезаписать из текущей активной вкладки"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>Обновить из вкладки</span>
                        </button>
                      )}

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            const json = mapVaultService.exportItemToJson(item.id);
                            if (json) downloadJson(json, `${item.name.replace(/[^\wа-яА-Я0-9_-]+/g, '_')}.json`);
                          }}
                          className="p-1 text-zinc-500 hover:text-zinc-200 rounded cursor-pointer"
                          title="Экспорт сцены в JSON"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        {!item.isBuiltInPreset &&
                          (isDeleting ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleDelete(item)}
                                className="px-1.5 py-0.5 bg-rose-600 text-white rounded text-[10px] font-semibold cursor-pointer"
                              >
                                Да
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-1.5 py-0.5 bg-zinc-800 text-zinc-300 rounded text-[10px] cursor-pointer"
                              >
                                Нет
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(item.id)}
                              className="p-1 text-zinc-500 hover:text-rose-400 rounded cursor-pointer"
                              title="Удалить сцену"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          ))}
                      </div>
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
          Показано {pageItems.length} из {filtered.length}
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
