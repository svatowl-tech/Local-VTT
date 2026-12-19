import React, { useEffect, useState } from 'react';
import {
  Archive,
  BookOpen,
  Box,
  CheckCircle2,
  FolderOpen,
  Globe,
  HardDrive,
  Image as ImageIcon,
  Info,
  Music,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Swords,
  Trash2,
  X,
} from 'lucide-react';
import { FloatingWindow } from '../FloatingWindow';
import { MapItem, MapVaultItem, TabletopSessionState, WorkspaceTab } from '../../types';
import { diskAssetAutoSync, DiskSyncState } from '../../services/diskAssetAutoSync';
import { fetchServerStorageInfo, ServerStorageInfo } from '../../services/apiClient';
import { pickDiskAssetDirectory } from '../../services/unifiedAssetFolderService';
import { checkIsTauri } from '../../utils/apiUrlHelper';
import { SystemSelectorSection } from '../systems/SystemSelectorSection';
import { MasterLoreWikiPanel } from '../lore/MasterLoreWikiPanel';
import { UniversalDataParserModal } from '../systems/UniversalDataParserModal';
import { DEFAULT_WORLDS, worldLoreService } from '../../services/worldLoreService';
import { systemContentService } from '../../services/systemContentService';
import { LibraryMapsTab } from './LibraryMapsTab';
import { LibraryPropsTab } from './LibraryPropsTab';
import { LibraryAudioTab } from './LibraryAudioTab';
import { LibraryVaultTab } from './LibraryVaultTab';
import { LibraryBackupTab } from './LibraryBackupTab';

export type FileLibrarySection =
  | 'maps'
  | 'props'
  | 'audio'
  | 'vault'
  | 'lore_systems'
  | 'backup';

interface UnifiedFileLibraryModalProps {
  isOpen: boolean;
  activeSection: FileLibrarySection;
  onChangeSection: (section: FileLibrarySection) => void;
  onClose: () => void;
  session: TabletopSessionState;
  activeTab: WorkspaceTab | null;
  libraryMaps: MapItem[];
  categories: string[];
  onSelectActiveMap: (map: MapItem) => void;
  onOpenMapInNewTab: (map: MapItem) => void;
  onPlacePropOnCanvas: (item: MapItem) => void;
  onUpdateCategories: (categories: string[]) => void;
  onDeleteMapFromSession?: (mapId: string) => void;
  onOpenVaultAsTab: (item: MapVaultItem) => void;
  onPlacePortalOnCanvas: (item: MapVaultItem) => void;
  onOpenSaveTabModal?: () => void;
  onOpenAudioPlayer?: () => void;
  onOpenSfxSoundboard?: () => void;
  onPlaceLoreOnCanvas?: (item: any) => void;
  onPlaceImageOnCanvas?: (imageUrl: string, name: string) => void;
  onExternalFilesDrop?: (files: File[]) => void;
  pendingBackupFile?: File | null;
  onClearPendingBackupFile?: () => void;
  onApplyImportedSession: (incoming: any, mode: 'merge' | 'replace') => void;
  zIndex?: number;
  onFocus?: () => void;
}

export const UnifiedFileLibraryModal: React.FC<UnifiedFileLibraryModalProps> = ({
  isOpen,
  activeSection,
  onChangeSection,
  onClose,
  session,
  activeTab,
  libraryMaps,
  categories,
  onSelectActiveMap,
  onOpenMapInNewTab,
  onPlacePropOnCanvas,
  onUpdateCategories,
  onDeleteMapFromSession,
  onOpenVaultAsTab,
  onPlacePortalOnCanvas,
  onOpenSaveTabModal,
  onOpenAudioPlayer,
  onOpenSfxSoundboard,
  onPlaceLoreOnCanvas,
  onPlaceImageOnCanvas,
  onExternalFilesDrop,
  pendingBackupFile,
  onClearPendingBackupFile,
  onApplyImportedSession,
  zIndex = 50,
  onFocus,
}) => {
  const [syncState, setSyncState] = useState<DiskSyncState>(() => diskAssetAutoSync.getState());
  const [storageInfo, setStorageInfo] = useState<ServerStorageInfo | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [notice, setNotice] = useState<{ text: string; type: 'success' | 'info' | 'error' } | null>(null);

  // Tauri folder binding input (inline)
  const [showTauriPath, setShowTauriPath] = useState(false);
  const [tauriPath, setTauriPath] = useState(
    () => localStorage.getItem('aethermap_tauri_folder_path') || 'assets'
  );

  // Lore & Systems sub-tabs
  const [loreSubTab, setLoreSubTab] = useState<'systems' | 'lore' | 'worlds'>('systems');
  const [selectedLoreWorldId, setSelectedLoreWorldId] = useState('dnd5e_faerun');
  const [isParserOpen, setIsParserOpen] = useState(false);
  const [confirmReparseWorldId, setConfirmReparseWorldId] = useState<string | null>(null);
  const [isReparsing, setIsReparsing] = useState(false);

  const notify = (text: string, type: 'success' | 'info' | 'error') => {
    setNotice({ text, type });
  };

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    return diskAssetAutoSync.subscribe(setSyncState);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    fetchServerStorageInfo().then((info) => {
      if (info) setStorageInfo(info);
    });
  }, [isOpen, syncState.lastSyncedAt]);

  if (!isOpen) return null;

  const isConnected = syncState.localFolderConnected || syncState.serverConnected;

  const handleManualSync = async () => {
    setIsSyncing(true);
    try {
      const res = await diskAssetAutoSync.manualSync();
      const info = await fetchServerStorageInfo();
      if (info) setStorageInfo(info);
      notify(res.message, res.success ? 'success' : 'error');
    } catch (err: any) {
      notify(err?.message || 'Ошибка синхронизации', 'error');
    } finally {
      setIsSyncing(false);
    }
  };

  const handlePickDirectory = async () => {
    if (checkIsTauri()) {
      setShowTauriPath((v) => !v);
      return;
    }
    try {
      const res = await pickDiskAssetDirectory(true);
      await diskAssetAutoSync.setConnectedDirectoryHandle(res.handle);
      notify(`Папка «${res.handle.name}» привязана`, 'success');
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        notify(err?.message || 'Не удалось открыть папку', 'error');
      }
    }
  };

  const handleReparseWorld = async (worldId: string) => {
    setIsReparsing(true);
    try {
      const res = await worldLoreService.reparseFolderFromScratch(worldId);
      await diskAssetAutoSync.manualSync();
      notify(res.message || `Мир «${worldId}» перепарсен заново`, 'success');
    } catch (err: any) {
      notify(err?.message || 'Ошибка перепарсинга', 'error');
    } finally {
      setIsReparsing(false);
      setConfirmReparseWorldId(null);
    }
  };

  const mapsCount = libraryMaps.filter((m) => !m.layer || m.layer === 'background').length;
  const propsCount = libraryMaps.filter((m) => m.layer === 'props' || m.layer === 'overhead').length;
  const audioCount = (syncState.stats.tracksCount || 0) + (syncState.stats.sfxCount || 0);

  const navItems: Array<{
    id: FileLibrarySection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }> = [
    { id: 'maps', label: 'Карты', icon: ImageIcon, count: mapsCount },
    { id: 'props', label: 'Пропсы и VFX', icon: Box, count: propsCount },
    { id: 'audio', label: 'Музыка и YouTube', icon: Music, count: audioCount },
    { id: 'vault', label: 'Хранилище сцен', icon: Archive },
    { id: 'lore_systems', label: 'Лор и системы', icon: BookOpen },
    { id: 'backup', label: 'Бэкап и перенос', icon: HardDrive },
  ];

  return (
    <FloatingWindow
      id="unified-file-library"
      title="Библиотека файлов и перенос данных"
      isOpen={isOpen}
      onClose={onClose}
      icon={HardDrive}
      defaultPosition={{ x: 70, y: 40 }}
      defaultSize={{ width: 1020, height: 680 }}
      minWidth={680}
      minHeight={460}
      zIndex={zIndex}
      onFocus={onFocus}
    >
      <div className="flex-1 flex flex-col min-h-0 overflow-hidden text-zinc-100 text-xs">
        {/* Compact Storage & Sync Header */}
        <div className="px-3 py-2 bg-zinc-950 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <HardDrive
              className={`w-4 h-4 shrink-0 ${isConnected ? 'text-emerald-400' : 'text-zinc-500'}`}
            />
            <span className="font-medium text-zinc-200 truncate">
              {storageInfo?.rootPath || syncState.folderName || 'Локальное хранилище'}
            </span>
            {storageInfo && (
              <span className="text-[11px] text-zinc-500 font-mono tabular-nums hidden sm:inline">
                · {storageInfo.totalFiles} файлов ·{' '}
                {(storageInfo.totalBytes / (1024 * 1024)).toFixed(1)} МБ
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleManualSync}
              disabled={isSyncing || syncState.isSyncing}
              className="px-2.5 py-1 bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 border border-zinc-700 text-zinc-200 rounded-lg text-[11px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <RefreshCw
                className={`w-3 h-3 text-amber-400 ${isSyncing || syncState.isSyncing ? 'animate-spin' : ''}`}
              />
              <span>Обновить</span>
            </button>
            <button
              type="button"
              onClick={handlePickDirectory}
              className="px-2.5 py-1 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 rounded-lg text-[11px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
              title="Привязать локальную папку (Umbrel / ПК / Tauri)"
            >
              <FolderOpen className="w-3 h-3 text-zinc-400" />
              <span>Папка</span>
            </button>
            {syncState.localFolderConnected && (
              <button
                type="button"
                onClick={async () => {
                  await diskAssetAutoSync.disconnectFolder();
                  notify('Привязка локальной папки сброшена', 'info');
                }}
                className="p-1 text-zinc-500 hover:text-rose-400 hover:bg-zinc-900 rounded-lg cursor-pointer transition-colors"
                title="Отвязать локальную папку"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Inline Tauri Path Binding */}
        {showTauriPath && (
          <div className="px-3 py-2 bg-zinc-900 border-b border-zinc-800 flex items-center gap-2 shrink-0">
            <span className="text-[11px] text-zinc-400 shrink-0">Путь Tauri:</span>
            <input
              type="text"
              value={tauriPath}
              onChange={(e) => setTauriPath(e.target.value)}
              className="flex-1 min-w-0 px-2.5 py-1 bg-zinc-950 border border-zinc-700 rounded text-xs font-mono text-zinc-100 outline-none focus:border-amber-500"
            />
            <button
              type="button"
              onClick={async () => {
                await diskAssetAutoSync.setConnectedDirectoryHandle(tauriPath);
                setShowTauriPath(false);
                notify(`Путь «${tauriPath}» сохранён`, 'success');
              }}
              className="px-2.5 py-1 bg-amber-500 text-zinc-950 rounded text-[11px] font-semibold cursor-pointer"
            >
              Сохранить
            </button>
            <button
              type="button"
              onClick={() => setShowTauriPath(false)}
              className="p-1 text-zinc-400 hover:text-zinc-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Inline Status Notice */}
        {notice && (
          <div
            className={`px-3 py-1.5 border-b text-[11px] flex items-center justify-between gap-2 shrink-0 ${
              notice.type === 'success'
                ? 'bg-emerald-950/50 border-emerald-500/30 text-emerald-300'
                : notice.type === 'error'
                ? 'bg-rose-950/50 border-rose-500/30 text-rose-300'
                : 'bg-zinc-900 border-zinc-800 text-zinc-200'
            }`}
          >
            <span className="flex items-center gap-1.5 truncate">
              {notice.type === 'success' ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Info className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="truncate">{notice.text}</span>
            </span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="opacity-70 hover:opacity-100 cursor-pointer shrink-0"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        {/* Main Split Body */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Left Navigation Rail */}
          <nav className="w-48 shrink-0 border-r border-zinc-800 bg-zinc-950 p-2 space-y-0.5 flex flex-col overflow-y-auto">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onChangeSection(item.id)}
                  className={`w-full px-2.5 py-2 rounded-lg text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-amber-500/15 text-amber-300 font-semibold'
                      : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${isActive ? 'text-amber-400' : 'text-zinc-500'}`}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {typeof item.count === 'number' && (
                    <span className="text-[10px] font-mono tabular-nums opacity-70 shrink-0">
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Active Tab Panel */}
          <div className="flex-1 flex flex-col min-h-0 min-w-0 bg-zinc-900/40 overflow-hidden">
            {activeSection === 'maps' && (
              <LibraryMapsTab
                libraryMaps={libraryMaps}
                categories={categories}
                activeMapId={session.activeMapId}
                onSelectActiveMap={onSelectActiveMap}
                onOpenMapInNewTab={onOpenMapInNewTab}
                onUpdateCategories={onUpdateCategories}
                onDeleteMapFromSession={onDeleteMapFromSession}
                onExternalMapsDrop={onExternalFilesDrop}
                onNotify={notify}
              />
            )}

            {activeSection === 'props' && (
              <LibraryPropsTab
                libraryMaps={libraryMaps}
                onPlacePropOnCanvas={onPlacePropOnCanvas}
                onNotify={notify}
              />
            )}

            {activeSection === 'audio' && (
              <LibraryAudioTab
                onOpenAudioPlayer={onOpenAudioPlayer}
                onOpenSfxSoundboard={onOpenSfxSoundboard}
                onNotify={notify}
              />
            )}

            {activeSection === 'vault' && (
              <LibraryVaultTab
                activeTab={activeTab}
                onOpenVaultAsTab={onOpenVaultAsTab}
                onPlacePortalOnCanvas={onPlacePortalOnCanvas}
                onOpenSaveTabModal={onOpenSaveTabModal}
                onNotify={notify}
              />
            )}

            {activeSection === 'lore_systems' && (
              <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
                <div className="px-3 py-2 border-b border-zinc-800 bg-zinc-950/60 flex flex-wrap items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center border border-zinc-800 rounded-lg overflow-hidden bg-zinc-900">
                    <button
                      type="button"
                      onClick={() => setLoreSubTab('systems')}
                      className={`px-2.5 py-1 text-[11px] font-medium flex items-center gap-1.5 cursor-pointer ${
                        loreSubTab === 'systems' ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <Swords className="w-3.5 h-3.5" />
                      <span>Системы</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setLoreSubTab('lore')}
                      className={`px-2.5 py-1 text-[11px] font-medium flex items-center gap-1.5 cursor-pointer ${
                        loreSubTab === 'lore' ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>Лор и Вики</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setLoreSubTab('worlds')}
                      className={`px-2.5 py-1 text-[11px] font-medium flex items-center gap-1.5 cursor-pointer ${
                        loreSubTab === 'worlds' ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <Globe className="w-3.5 h-3.5" />
                      <span>Миры</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setIsParserOpen(true)}
                    className="px-2.5 py-1 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-amber-300 rounded-lg text-[11px] font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Импорт книг / парсер</span>
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-3 space-y-3 custom-scrollbar">
                  {loreSubTab === 'systems' && <SystemSelectorSection />}

                  {loreSubTab === 'lore' && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-zinc-950 border border-zinc-800 rounded-xl">
                        <select
                          value={selectedLoreWorldId}
                          onChange={(e) => setSelectedLoreWorldId(e.target.value)}
                          className="bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-1 text-xs text-zinc-100 outline-none focus:border-amber-500"
                        >
                          {DEFAULT_WORLDS.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.name}
                            </option>
                          ))}
                        </select>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await worldLoreService.scanAndSyncFolder(selectedLoreWorldId, false);
                                await diskAssetAutoSync.manualSync();
                                notify(`Лор мира «${selectedLoreWorldId}» обновлён`, 'success');
                              } catch (err: any) {
                                notify(err?.message || 'Ошибка синхронизации лора', 'error');
                              }
                            }}
                            className="px-2.5 py-1 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 rounded-lg text-[11px] font-medium cursor-pointer"
                          >
                            Синхронизировать
                          </button>
                          {confirmReparseWorldId === selectedLoreWorldId ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={isReparsing}
                                onClick={() => handleReparseWorld(selectedLoreWorldId)}
                                className="px-2 py-1 bg-rose-600 text-white rounded text-[11px] font-semibold cursor-pointer"
                              >
                                {isReparsing ? '...' : 'Подтвердить'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmReparseWorldId(null)}
                                className="px-2 py-1 bg-zinc-800 text-zinc-300 rounded text-[11px] cursor-pointer"
                              >
                                Отмена
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmReparseWorldId(selectedLoreWorldId)}
                              className="px-2.5 py-1 bg-zinc-900 hover:bg-rose-950/50 border border-rose-500/30 text-rose-300 rounded-lg text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Перепарсить</span>
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="bg-zinc-950 border border-zinc-800 rounded-xl overflow-hidden min-h-[420px]">
                        <MasterLoreWikiPanel
                          onPlaceLoreOnCanvas={onPlaceLoreOnCanvas}
                          onPlaceImageOnCanvas={onPlaceImageOnCanvas}
                        />
                      </div>
                    </div>
                  )}

                  {loreSubTab === 'worlds' && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {DEFAULT_WORLDS.map((world) => (
                        <div
                          key={world.id}
                          className="p-3.5 bg-zinc-950 border border-zinc-800 rounded-xl space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-xs text-zinc-100">{world.name}</span>
                            <span className="text-[10px] font-mono text-amber-400">
                              {world.systemId}
                            </span>
                          </div>
                          <p className="text-[11px] text-zinc-400 leading-relaxed">
                            {world.description}
                          </p>
                          <div className="flex items-center justify-between pt-2 border-t border-zinc-800/80">
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await worldLoreService.scanAndSyncFolder(world.id, false);
                                  await diskAssetAutoSync.manualSync();
                                  notify(`Мир «${world.name}» синхронизирован`, 'success');
                                } catch (err: any) {
                                  notify(err?.message || 'Ошибка синхронизации', 'error');
                                }
                              }}
                              className="text-[11px] text-zinc-300 hover:text-amber-300 cursor-pointer"
                            >
                              Сканировать
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedLoreWorldId(world.id);
                                setLoreSubTab('lore');
                              }}
                              className="text-[11px] text-amber-400 hover:text-amber-300 font-medium cursor-pointer"
                            >
                              Открыть Вики →
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeSection === 'backup' && (
              <LibraryBackupTab
                session={session}
                pendingBackupFile={pendingBackupFile}
                onClearPendingBackupFile={onClearPendingBackupFile}
                onApplyImportedSession={onApplyImportedSession}
                onNotify={notify}
              />
            )}
          </div>
        </div>
      </div>

      {isParserOpen && (
        <UniversalDataParserModal
          isOpen={isParserOpen}
          onClose={() => setIsParserOpen(false)}
          targetSystemId={systemContentService.getActiveSystemId()}
          systems={systemContentService.getSystems()}
          onImportComplete={async () => {
            await diskAssetAutoSync.manualSync();
          }}
        />
      )}
    </FloatingWindow>
  );
};
