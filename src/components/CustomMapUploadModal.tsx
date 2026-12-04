import React, { useState, useRef } from 'react';
import {
  uploadCustomMap,
  uploadBatchAssetsToServer,
  uploadZipLibraryToServer,
  createServerCategory,
} from '../services/apiClient';
import { diskAssetAutoSync } from '../services/diskAssetAutoSync';
import { MapItem } from '../types';
import { FloatingWindow } from './FloatingWindow';
import {
  Upload,
  FileVideo,
  FileImage,
  Folder,
  Archive,
  CheckCircle2,
  X,
  Loader2,
  ShieldCheck,
  Cpu,
} from 'lucide-react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onMapUploaded: (mapItem: MapItem) => void;
  categories?: string[];
  zIndex?: number;
  onFocus?: () => void;
}

export const CustomMapUploadModal: React.FC<Props> = ({
  isOpen,
  onClose,
  onMapUploaded,
  categories = ['Dungeons', 'Cities', 'Wilderness', 'Battlemaps', 'Taverns'],
  zIndex = 50,
  onFocus,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [progressText, setProgressText] = useState<string>('Сохранение на сервер...');
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState<boolean>(false);
  const [selectedCategory, setSelectedCategory] = useState<string>('Custom');
  const [customCategoryInput, setCustomCategoryInput] = useState<string>('');
  const [isCreatingCategory, setIsCreatingCategory] = useState<boolean>(false);
  const [addSingleToTable, setAddSingleToTable] = useState<boolean>(true);

  if (!isOpen) return null;

  const resolveCategory = async (): Promise<string> => {
    if (isCreatingCategory && customCategoryInput.trim()) {
      const trimmed = customCategoryInput.trim();
      await createServerCategory('maps', trimmed);
      return trimmed;
    }
    return selectedCategory === 'Без категории' ? 'Custom' : selectedCategory;
  };

  const handleFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    setLoading(true);
    setError(null);
    setSuccessMsg(null);

    try {
      const targetCategory = await resolveCategory();

      // Single ZIP pack
      if (files.length === 1 && files[0].name.toLowerCase().endsWith('.zip')) {
        setProgressText(`Распаковка ZIP-библиотеки «${files[0].name}» в хранилище...`);
        const res = await uploadZipLibraryToServer(files[0], {
          section: 'maps',
          category: targetCategory,
        });
        await diskAssetAutoSync.manualSync();
        setSuccessMsg(
          `Импортировано из архива: ${res.uploadedCount} карт (пропущено дублей: ${res.skippedCount})`
        );
        setLoading(false);
        return;
      }

      // Single media file -> upload persistently + optionally place onto tabletop
      if (files.length === 1 && !files[0].webkitRelativePath) {
        setProgressText('Загрузка и сохранение на диск сервера...');
        const uploadedMap = await uploadCustomMap(files[0], targetCategory, {
          addToWorkspace: addSingleToTable,
        });
        await diskAssetAutoSync.manualSync();
        if (addSingleToTable) {
          onMapUploaded(uploadedMap);
          setLoading(false);
          onClose();
        } else {
          setSuccessMsg(`Карта «${uploadedMap.name}» сохранена в папку «${uploadedMap.category}»`);
          setLoading(false);
        }
        return;
      }

      // Multi-file or folder upload -> batch upload directly to DATA_DIR/maps/...
      const entries = files.map((file) => ({
        file,
        relativePath: (file as any).webkitRelativePath || `${targetCategory}/${file.name}`,
      }));

      const res = await uploadBatchAssetsToServer(entries, {
        section: 'maps',
        category: targetCategory,
        autoDetectSections: false,
        chunkSize: 20,
        onProgress: (done, total, label) => {
          setProgressText(`Загрузка библиотеки: ${done} / ${total}${label ? ` (${label})` : ''}`);
        },
      });

      await diskAssetAutoSync.manualSync();
      setSuccessMsg(
        `Сохранено в библиотеку: ${res.uploadedCount} карт (пропущено дублей: ${res.skippedCount})`
      );
      setLoading(false);
    } catch (err: any) {
      setError(err.message || 'Не удалось загрузить файлы на сервер');
      setLoading(false);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(true);
  };

  const handleDragLeave = () => {
    setDragActive(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFiles(e.dataTransfer.files);
    }
  };

  return (
    <FloatingWindow
      id="custom-map-upload-panel"
      title="Загрузка карт и библиотек на сервер"
      isOpen={isOpen}
      onClose={onClose}
      icon={Upload}
      defaultPosition={{ x: 100, y: 70 }}
      defaultSize={{ width: 510, height: 530 }}
      minWidth={350}
      minHeight={340}
      zIndex={zIndex}
      onFocus={onFocus}
    >
      <div className="flex-1 flex flex-col overflow-hidden text-zinc-100 p-4 space-y-3">
        {/* Category Selection Toolbar */}
        <div className="flex flex-col space-y-1.5 shrink-0">
          <label className="text-xs font-semibold text-zinc-300 flex items-center justify-between">
            <span>Папка категории на сервере (maps/):</span>
            <button
              type="button"
              onClick={() => setIsCreatingCategory(!isCreatingCategory)}
              className="text-[11px] text-amber-400 hover:text-amber-300 underline font-medium cursor-pointer"
            >
              {isCreatingCategory ? 'Выбрать существующую' : '+ Создать новую папку'}
            </button>
          </label>

          {isCreatingCategory ? (
            <input
              type="text"
              placeholder="Название новой папки категории..."
              value={customCategoryInput}
              onChange={(e) => setCustomCategoryInput(e.target.value)}
              className="w-full bg-zinc-950 border border-amber-500/50 rounded-xl px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:ring-1 focus:ring-amber-400"
            />
          ) : (
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-zinc-200 focus:outline-none focus:border-zinc-700"
            >
              <option value="Custom">📂 Общая (Custom)</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  📁 {cat}
                </option>
              ))}
            </select>
          )}

          <label className="flex items-center space-x-2 text-[11px] text-zinc-400 cursor-pointer select-none pt-0.5">
            <input
              type="checkbox"
              checked={addSingleToTable}
              onChange={(e) => setAddSingleToTable(e.target.checked)}
              className="rounded accent-amber-500"
            />
            <span>При загрузке 1 карты сразу открыть её на игровом столе</span>
          </label>
        </div>

        {/* Drag and Drop Zone */}
        <div className="flex-1 flex flex-col justify-center">
          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`flex-1 min-h-[190px] border-2 border-dashed rounded-xl p-5 flex flex-col items-center justify-center text-center cursor-pointer transition-all ${
              dragActive
                ? 'border-emerald-400 bg-emerald-500/10'
                : 'border-zinc-800 hover:border-zinc-700 bg-zinc-950/60'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*,video/*,.zip,.mp4,.webm,.mov,.png,.jpg,.jpeg,.webp,.gif,.svg"
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  handleFiles(e.target.files);
                }
                e.target.value = '';
              }}
            />

            <input
              ref={folderInputRef}
              type="file"
              // @ts-ignore
              webkitdirectory=""
              directory=""
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  handleFiles(e.target.files);
                }
                e.target.value = '';
              }}
            />

            {loading ? (
              <div className="flex flex-col items-center space-y-3">
                <Loader2 className="w-10 h-10 text-emerald-400 animate-spin" />
                <div className="text-xs font-semibold text-zinc-200">{progressText}</div>
                <div className="flex items-center space-x-1.5 text-[11px] text-zinc-400 font-mono bg-zinc-900 px-2.5 py-1 rounded border border-zinc-800">
                  <Cpu className="w-3.5 h-3.5 text-cyan-400 animate-pulse" />
                  <span>Persistent Server Disk Sync</span>
                </div>
              </div>
            ) : (
              <>
                <div className="flex space-x-2 mb-2.5">
                  <div className="p-2 bg-zinc-900 rounded-xl border border-zinc-800 text-amber-400">
                    <FileImage className="w-5 h-5" />
                  </div>
                  <div className="p-2 bg-zinc-900 rounded-xl border border-zinc-800 text-cyan-400">
                    <FileVideo className="w-5 h-5" />
                  </div>
                  <div className="p-2 bg-zinc-900 rounded-xl border border-zinc-800 text-emerald-400">
                    <Archive className="w-5 h-5" />
                  </div>
                </div>

                <h3 className="font-semibold text-xs text-zinc-200">
                  Перетащите карты, несколько файлов или .ZIP архив сюда
                </h3>
                <p className="text-[11px] text-zinc-400 mt-1">
                  PNG, JPG, WEBP, SVG, MP4, WEBM или готовая коллекция в .ZIP
                </p>

                <div
                  className="mt-3 flex flex-wrap items-center justify-center gap-2"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold text-xs rounded-lg transition-all shadow-md cursor-pointer"
                  >
                    Выбрать файлы / ZIP
                  </button>
                  <button
                    type="button"
                    onClick={() => folderInputRef.current?.click()}
                    className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700 font-semibold text-xs rounded-lg transition-all flex items-center space-x-1.5 cursor-pointer"
                  >
                    <Folder className="w-3.5 h-3.5 text-amber-400" />
                    <span>Загрузить папку</span>
                  </button>
                </div>
              </>
            )}
          </div>

          {successMsg && (
            <div className="mt-2 p-2.5 bg-emerald-500/15 border border-emerald-500/40 rounded-xl text-emerald-300 text-xs flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center space-x-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{successMsg}</span>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="px-2 py-1 bg-emerald-500/20 hover:bg-emerald-500/30 rounded text-[11px] font-bold cursor-pointer"
              >
                Готово
              </button>
            </div>
          )}

          {error && (
            <div className="mt-2 p-2.5 bg-red-500/10 border border-red-500/30 rounded-xl text-red-300 text-xs flex items-center space-x-2 shrink-0">
              <X className="w-4 h-4 text-red-400 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Backend Specs */}
          <div className="mt-3 pt-2 border-t border-zinc-800/80 flex items-center justify-between text-[11px] text-zinc-400 shrink-0">
            <div className="flex items-center space-x-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span>Сохраняется на сервере в /app/data/maps</span>
            </div>
            <span className="font-mono text-zinc-400">Umbrel Storage</span>
          </div>
        </div>
      </div>
    </FloatingWindow>
  );
};

