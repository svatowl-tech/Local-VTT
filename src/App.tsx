import React, { useState, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import { useTabletopSync } from './hooks/useTabletopSync';
import { WindowSwitcherBar } from './components/WindowSwitcherBar';
import { BrowserTabBar } from './components/BrowserTabBar';
import { MasterDashboard } from './components/MasterDashboard';
import { UpdateNotificationToast } from './components/UpdateNotificationToast';
import { ViewMode, MapItem, TabletopSessionState } from './types';

const PlayerView = lazy(() => import('./components/PlayerView').then((m) => ({ default: m.PlayerView })));
const MobileRemoteDeck = lazy(() => import('./components/remote/MobileRemoteDeck').then((m) => ({ default: m.MobileRemoteDeck })));
const UnifiedFileLibraryModal = lazy(() => import('./components/library/UnifiedFileLibraryModal').then((m) => ({ default: m.UnifiedFileLibraryModal })));
import type { FileLibrarySection } from './components/library/UnifiedFileLibraryModal';
const GridOverlayConfigModal = lazy(() => import('./components/GridOverlayConfigModal').then((m) => ({ default: m.GridOverlayConfigModal })));
const AudioPlayerModal = lazy(() => import('./components/AudioPlayerModal').then((m) => ({ default: m.AudioPlayerModal })));
const SfxSoundboardPanel = lazy(() => import('./components/SfxSoundboardPanel').then((m) => ({ default: m.SfxSoundboardPanel })));
const InitiativeModal = lazy(() => import('./components/InitiativeModal').then((m) => ({ default: m.InitiativeModal })));
const LayersManagementModal = lazy(() => import('./components/LayersManagementModal').then((m) => ({ default: m.LayersManagementModal })));
const ObjectLayerBindingModal = lazy(() => import('./components/ObjectLayerBindingModal').then((m) => ({ default: m.ObjectLayerBindingModal })));
const SaveTabToVaultModal = lazy(() => import('./components/SaveTabToVaultModal').then((m) => ({ default: m.SaveTabToVaultModal })));
const DevConsoleModal = lazy(() => import('./components/DevConsoleModal').then((m) => ({ default: m.DevConsoleModal })));
const AiProviderSettingsModal = lazy(() => import('./components/ai/AiProviderSettingsModal').then((m) => ({ default: m.AiProviderSettingsModal })));
import { subscribeOpenAiSettings } from './services/aiConfigService';
import {
  removeMapFromWorkspace,
  deleteServerAsset,
  moveServerAssetCategory,
  uploadCustomMap,
  uploadBatchAssetsToServer,
} from './services/apiClient';
import { diskAssetAutoSync, DiskSyncState } from './services/diskAssetAutoSync';
import { tauriWindowManager } from './services/tauriWindowManager';
import { resetCorruptedSessionState } from './services/defaultSession';
import { mapLibraryCatalog } from './services/mapLibraryCatalog';
import { mapVaultService } from './services/mapVaultService';
import { audioEngine } from './services/audioEngine';
import { wsSyncClient } from './services/wsSyncClient';
import { saveIDBMediaFile } from './services/db';

export default function App() {
  const {
    session,
    loading,
    setCamera,
    setFog,
    setGrid,
    setMaps,
    healMapUrls,
    updateMapItem,
    setLayersConfig,
    updateLayerItem,
    setMapCategories,
    setPlayerBlackout,
    togglePlayerBlackout,
    addDrawingStroke,
    clearDrawings,
    addSpellTemplate,
    updateSpellTemplate,
    removeSpellTemplate,
    clearSpellTemplates,
    addAnimatedEffect,
    removeAnimatedEffect,
    syncLaserPointer,
    clearWorkspaceExceptMap,
    switchTab,
    createTab,
    duplicateTab,
    closeTab,
    renameTab,
    updateTabNotes,
    setPlayerTransition,
    openTabFromVault,
    placeVaultPortalOnMap,
    createTabsFromMaps,
    replaceOrUpdateMapAcrossTabs,
    applyImportedSession,
  } = useTabletopSync();
  const [viewMode, setViewMode] = useState<ViewMode>('master');
  const [showEmergencyReset, setShowEmergencyReset] = useState<boolean>(false);
  const [isNarrowViewport, setIsNarrowViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [remoteModeOverride, setRemoteModeOverride] = useState<'auto' | 'remote' | 'desktop'>(() =>
    tauriWindowManager.isRemoteWindow() ? 'remote' : 'auto'
  );

  const sessionRef = useRef(session);
  sessionRef.current = session;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => setIsNarrowViewport(window.innerWidth < 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Show emergency reset button if loading takes more than 2.5 seconds
  useEffect(() => {
    if (loading) {
      const timer = setTimeout(() => setShowEmergencyReset(true), 2500);
      return () => clearTimeout(timer);
    } else {
      setShowEmergencyReset(false);
    }
  }, [loading]);

  // Modal states
  const [isFileLibraryOpen, setIsFileLibraryOpen] = useState<boolean>(false);
  const [isAiSettingsOpen, setIsAiSettingsOpen] = useState<boolean>(false);

  useEffect(() => {
    return subscribeOpenAiSettings(() => setIsAiSettingsOpen(true));
  }, []);
  const [fileLibrarySection, setFileLibrarySection] = useState<FileLibrarySection>('maps');
  const [pendingBackupFile, setPendingBackupFile] = useState<File | null>(null);
  const [isGridModalOpen, setIsGridModalOpen] = useState<boolean>(false);
  const [isAudioModalOpen, setIsAudioModalOpen] = useState<boolean>(false);
  const [isSfxModalOpen, setIsSfxModalOpen] = useState<boolean>(false);
  const [isInitiativeModalOpen, setIsInitiativeModalOpen] = useState<boolean>(false);
  const [isLayersModalOpen, setIsLayersModalOpen] = useState<boolean>(false);
  const [isSaveTabModalOpen, setIsSaveTabModalOpen] = useState<boolean>(false);
  const [isDevConsoleOpen, setIsDevConsoleOpen] = useState<boolean>(false);
  const [vaultMapsCount, setVaultMapsCount] = useState<number>(() => mapVaultService.getAllItems().length);
  const [libraryMaps, setLibraryMaps] = useState<MapItem[]>(() => mapLibraryCatalog.getMaps());
  const [libraryCategories, setLibraryCategories] = useState<string[]>(() => mapLibraryCatalog.getCategories());
  const [selectedObjectForLayer, setSelectedObjectForLayer] = useState<MapItem | null>(null);
  const [diskSyncStatus, setDiskSyncStatus] = useState<DiskSyncState | null>(null);
  const [dropToast, setDropToast] = useState<{ text: string; type: 'success' | 'info' | 'error' } | null>(null);

  const showDropToast = useCallback((text: string, type: 'success' | 'info' | 'error' = 'info') => {
    setDropToast({ text, type });
  }, []);

  useEffect(() => {
    if (!dropToast) return;
    const t = window.setTimeout(() => setDropToast(null), 4500);
    return () => window.clearTimeout(t);
  }, [dropToast]);

  // Subscribe to Map Vault updates for real-time count badges
  useEffect(() => {
    const unsub = mapVaultService.subscribe((items) => {
      setVaultMapsCount(items.length);
    });
    return unsub;
  }, []);

  // Subscribe to unified library catalog updates
  useEffect(() => {
    const unsub = mapLibraryCatalog.subscribe((maps, cats) => {
      setLibraryMaps(maps);
      setLibraryCategories(cats);
    });
    return unsub;
  }, []);

  // Auto-sync assets from disk watcher
  useEffect(() => {
    // Register update callbacks
    diskAssetAutoSync.registerCallbacks(
      (newMaps, categories, isServerSync) => {
        const currentSession = sessionRef.current;
        if (!currentSession) return;
        // Save to the Map Library Catalog without flooding active canvas session
        if (isServerSync) {
          mapLibraryCatalog.reconcileServerMaps(newMaps, categories);
        } else {
          mapLibraryCatalog.mergeLibraryMaps(newMaps, categories);
        }
        
        // RECONCILE: Heal broken blob URLs or old paths for maps already on the active canvas AND all inactive tabs
        healMapUrls(newMaps);

        // Heal URLs for Vault Items globally across the system
        try {
          if (typeof mapVaultService.reconcileUrls === 'function') {
            mapVaultService.reconcileUrls(newMaps);
          }
        } catch (e) {
          console.warn('Could not reconcile vault URLs', e);
        }

        if (categories && categories.length > 0) {
          const mergedCats = Array.from(new Set([...(currentSession.mapCategories || []), ...categories]));
          setMapCategories(mergedCats);
        }

        // If canvas is completely empty, activate the first discovered map
        if (currentSession.maps.length === 0 && newMaps.length > 0) {
          const firstMap = newMaps[0];
          setMaps([firstMap], firstMap.id);
        }
      },
      (newProps) => {
        if (!sessionRef.current) return;
        mapLibraryCatalog.mergeLibraryMaps(newProps as MapItem[]);
      }
    );

    const unsubscribe = diskAssetAutoSync.subscribe((state) => {
      setDiskSyncStatus(state);
    });

    return () => unsubscribe();
  }, [setMaps, healMapUrls, setMapCategories]);

  // Robust route check for standalone player window popup across web and Tauri desktop
  const isStandalonePlayer = tauriWindowManager.isPlayerWindow();
  const isMobileRemote =
    !isStandalonePlayer &&
    (remoteModeOverride === 'remote' || (remoteModeOverride === 'auto' && isNarrowViewport));

  useEffect(() => {
    if (isStandalonePlayer) {
      wsSyncClient.setRole('player');
      return;
    }
    if (isMobileRemote) {
      wsSyncClient.setRole('remote');
      audioEngine.setHostAudioReceiver(false);
    } else {
      wsSyncClient.setRole('master');
      audioEngine.setHostAudioReceiver(viewMode === 'master');
    }
    return () => {
      if (!isStandalonePlayer) {
        audioEngine.setHostAudioReceiver(false);
      }
    };
  }, [isStandalonePlayer, isMobileRemote, viewMode]);

  const openFileLibrary = useCallback((section: FileLibrarySection, backupFile?: File | null) => {
    setFileLibrarySection(section);
    if (backupFile !== undefined) {
      setPendingBackupFile(backupFile);
    }
    setIsFileLibraryOpen(true);
  }, []);

  const openMapLibrary = useCallback(() => openFileLibrary('maps'), [openFileLibrary]);
  const openUploadModal = useCallback(() => openFileLibrary('maps'), [openFileLibrary]);
  const openGridConfig = useCallback(() => setIsGridModalOpen(true), []);
  const openLayersConfig = useCallback(() => setIsLayersModalOpen(true), []);
  const openAudioPlayer = useCallback(() => setIsAudioModalOpen(true), []);
  const openSfxSoundboard = useCallback(() => setIsSfxModalOpen(true), []);
  const openInitiative = useCallback(() => setIsInitiativeModalOpen(true), []);
  const openUnifiedAssets = useCallback(() => openFileLibrary('lore_systems'), [openFileLibrary]);
  const openVault = useCallback(() => openFileLibrary('vault'), [openFileLibrary]);
  const openSaveTabToVault = useCallback(() => setIsSaveTabModalOpen(true), []);
  const openDevConsole = useCallback(() => setIsDevConsoleOpen(true), []);

  const handleExternalFilesDrop = useCallback(
    async (files: File[]) => {
      if (!files || files.length === 0) return;

      const zipFile = files.find((f) => f.name.toLowerCase().endsWith('.zip'));
      if (zipFile) {
        openFileLibrary('backup', zipFile);
        showDropToast(`Открыта проверка архива «${zipFile.name}»`, 'info');
        return;
      }

      const audioFiles = files.filter(
        (f) =>
          f.type.startsWith('audio/') ||
          /\.(mp3|wav|ogg|flac|m4a|aac|opus)$/i.test(f.name)
      );
      const mapFiles = files.filter(
        (f) =>
          f.type.startsWith('image/') ||
          f.type.startsWith('video/') ||
          /\.(png|jpg|jpeg|webp|gif|svg|bmp|mp4|webm|mov|m4v)$/i.test(f.name)
      );

      // 1. Handle OS Audio drop -> upload directly into music/Dropped/
      if (audioFiles.length > 0) {
        showDropToast(`Загрузка аудио (${audioFiles.length}) в библиотеку...`, 'info');
        try {
          const entries = audioFiles.map((file) => ({
            file,
            relativePath: `Dropped/${file.name}`,
          }));
          const res = await uploadBatchAssetsToServer(entries, {
            section: 'music',
            category: 'Dropped',
            autoDetectSections: false,
          });
          await diskAssetAutoSync.manualSync().catch(() => {});
          showDropToast(`Добавлено треков в music/Dropped: ${res.uploadedCount || audioFiles.length}`, 'success');
        } catch (err: any) {
          showDropToast(err?.message || 'Ошибка загрузки аудио на сервер', 'error');
        }
      }

      // 2. Handle OS Map (image/video) drop -> instant new scene tab(s) + background persist + URL heal
      if (mapFiles.length > 0) {
        const readMediaSize = (file: File, blobUrl: string): Promise<{ width: number; height: number }> =>
          new Promise((resolve) => {
            if (file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(file.name)) {
              const video = document.createElement('video');
              video.preload = 'metadata';
              video.onloadedmetadata = () =>
                resolve({ width: video.videoWidth || 1920, height: video.videoHeight || 1080 });
              video.onerror = () => resolve({ width: 1920, height: 1080 });
              video.src = blobUrl;
            } else {
              const img = new Image();
              img.onload = () =>
                resolve({ width: img.naturalWidth || 1920, height: img.naturalHeight || 1080 });
              img.onerror = () => resolve({ width: 1920, height: 1080 });
              img.src = blobUrl;
            }
          });

        const prepared: Array<{ file: File; optMap: MapItem; blobUrl: string }> = [];
        for (const file of mapFiles) {
          const blobUrl = URL.createObjectURL(file);
          const { width, height } = await readMediaSize(file, blobUrl);
          const isVideo = file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(file.name);
          const cleanName = file.name.replace(/\.[^.]+$/, '') || 'Новая карта';
          const ext = (file.name.split('.').pop() || (isVideo ? 'mp4' : 'png')).toUpperCase();
          const optId = `drop-map-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

          const optMap: MapItem = {
            id: optId,
            name: cleanName,
            type: isVideo ? 'video' : 'image',
            url: blobUrl,
            thumbnailUrl: blobUrl,
            width,
            height,
            aspectRatio: height > 0 ? width / height : 1.77,
            position: { x: 0, y: 0 },
            scale: { x: 1, y: 1 },
            rotation: 0,
            zIndex: 0,
            opacity: 1,
            hash: optId,
            fileSize: file.size || 0,
            format: ext,
            category: 'Custom',
            layer: 'background',
          };
          prepared.push({ file, optMap, blobUrl });
        }

        // Open new scene tab(s) immediately and switch to the first one
        createTabsFromMaps(prepared.map((p) => p.optMap), true);
        mapLibraryCatalog.mergeLibraryMaps(prepared.map((p) => p.optMap), ['Custom']);
        showDropToast(
          prepared.length === 1
            ? `Карта «${prepared[0].optMap.name}» открыта в новой сцене и сохраняется...`
            : `Открыто сцен: ${prepared.length}. Сохранение в библиотеку...`,
          'info'
        );

        // Background persist to server library (or IndexedDB fallback) + heal optimistic blob URLs
        let savedToServer = 0;
        for (const { file, optMap, blobUrl } of prepared) {
          try {
            const uploaded = await uploadCustomMap(file, 'Custom', { addToWorkspace: false });
            if (uploaded?.url) {
              const patched: Partial<MapItem> = {
                url: uploaded.url,
                thumbnailUrl: uploaded.thumbnailUrl || uploaded.url,
                hash: uploaded.hash || optMap.hash,
                category: uploaded.category || 'Custom',
              };
              replaceOrUpdateMapAcrossTabs(optMap.id, patched);
              mapLibraryCatalog.mergeLibraryMaps([{ ...optMap, ...patched }], [patched.category || 'Custom']);
              setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
              savedToServer++;
            } else {
              throw new Error('Fallback to IDB');
            }
          } catch {
            // Standalone Tauri / offline fallback -> persist blob safely in IndexedDB
            try {
              const idbKey = `drop-${optMap.id}`;
              const idbUrl = await saveIDBMediaFile(idbKey, file);
              replaceOrUpdateMapAcrossTabs(optMap.id, { url: idbUrl, thumbnailUrl: idbUrl });
              mapLibraryCatalog.mergeLibraryMaps([{ ...optMap, url: idbUrl, thumbnailUrl: idbUrl }], ['Custom']);
              setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
            } catch {
              // Keep live blobUrl for current session
            }
          }
        }

        if (savedToServer > 0) {
          await diskAssetAutoSync.manualSync().catch(() => {});
          showDropToast(`Сохранено в библиотеку карт: ${savedToServer}`, 'success');
        }
      }
    },
    [createTabsFromMaps, replaceOrUpdateMapAcrossTabs, openFileLibrary, showDropToast]
  );

  const handleUpdateMapsFromDashboard = useCallback(
    (updated: MapItem[], activeId?: string | null) => setMaps(updated, activeId),
    [setMaps]
  );

  if (isStandalonePlayer) {
    return (
      <Suspense fallback={<div className="w-full h-screen bg-zinc-950" />}>
        <PlayerView session={session} />
      </Suspense>
    );
  }

  if (loading || !session) {
    return (
      <div className="w-full h-screen bg-zinc-950 flex flex-col items-center justify-center text-zinc-400 font-mono text-xs space-y-4 select-none">
        <div className="w-8 h-8 rounded-full border-2 border-amber-500 border-t-transparent animate-spin" />
        <span>Загрузка движка AetherMap Master и проверка кэша сессии...</span>

        {showEmergencyReset && (
          <div className="mt-4 p-4 bg-zinc-900 border border-amber-500/40 rounded-2xl flex flex-col items-center space-y-2 max-w-sm text-center">
            <span className="text-amber-300 font-sans font-semibold text-sm">
              Сессия загружается дольше обычного?
            </span>
            <p className="text-[11px] text-zinc-400 font-sans">
              Если предыдущая сессия содержала слишком много объектов или поврежденные ссылки, сбросьте кэш стола.
            </p>
            <button
              onClick={async () => {
                await resetCorruptedSessionState();
                window.location.reload();
              }}
              className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold font-sans rounded-xl text-xs transition-all shadow-md active:scale-95 mt-1"
            >
              ⚡ Экстренный сброс кэша стола
            </button>
          </div>
        )}
      </div>
    );
  }

  const handleImportMapItemFromRemote = (item: MapItem) => {
    const nextItem: MapItem = {
      ...item,
      id: item.id || `remote-item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      position: item.position || {
        x: Math.round((session.camera.x || 0) + (session.camera.width || 1920) / 2 - (item.width || 140) / 2),
        y: Math.round((session.camera.y || 0) + (session.camera.height || 1080) / 2 - (item.height || 140) / 2),
      },
    };
    setMaps([...session.maps, nextItem], session.activeMapId);
  };

  if (isMobileRemote) {
    return (
      <>
        <Suspense fallback={<div className="w-full h-screen bg-zinc-950" />}>
          <MobileRemoteDeck
            session={session}
            onTogglePlayerBlackout={togglePlayerBlackout}
            onUpdatePlayerBlackout={setPlayerBlackout}
            onImportMapItem={handleImportMapItemFromRemote}
            onSwitchToDesktop={() => setRemoteModeOverride('desktop')}
          />
        </Suspense>
        <UpdateNotificationToast />
      </>
    );
  }

  const activeMap = session.maps.find((m) => m.id === session.activeMapId);

  const handleOpenPlayerWindow = async () => {
    try {
      const opened = await tauriWindowManager.openPlayerWindow('/player');
      if (!opened) {
        setViewMode('player');
      }
    } catch (e) {
      console.warn('Could not open separate window, switching view mode:', e);
      setViewMode('player');
    }
  };

  const handleSelectActiveMap = (mapId: string, chosenMapItem?: MapItem) => {
    const existing = session.maps.find((m) => m.id === mapId);
    if (existing) {
      setMaps(session.maps, mapId);
      return;
    }

    const candidate = chosenMapItem || mapLibraryCatalog.getMaps().find((m) => m.id === mapId);
    if (candidate) {
      const nonBackgroundMaps = session.maps.filter((m) => m.layer === 'props' || m.layer === 'overhead');
      setMaps([candidate, ...nonBackgroundMaps], candidate.id);
    }
  };

  const handleRemoveMap = async (mapId: string, deleteFromServer: boolean = false) => {
    const targetMap =
      session.maps.find((m) => m.id === mapId) ||
      mapLibraryCatalog.getMaps().find((m) => m.id === mapId);

    await removeMapFromWorkspace(mapId);
    mapLibraryCatalog.removeMap(mapId);
    const filtered = session.maps.filter((m) => m.id !== mapId);
    setMaps(filtered, filtered[0]?.id || null);

    if (
      deleteFromServer &&
      targetMap?.url &&
      (targetMap.url.startsWith('/api/assets/file/') || targetMap.url.startsWith('/api/ai/generated/'))
    ) {
      await deleteServerAsset(targetMap.url, 'maps');
      await diskAssetAutoSync.manualSync();
    }
  };

  const handleUpdateMapCategory = async (mapId: string, category: string) => {
    const targetMap =
      session.maps.find((m) => m.id === mapId) ||
      mapLibraryCatalog.getMaps().find((m) => m.id === mapId);

    let nextUrl = targetMap?.url;
    if (targetMap?.url?.startsWith('/api/assets/file/maps/')) {
      const moved = await moveServerAssetCategory('maps', targetMap.url, category);
      if (moved.success && moved.url) {
        nextUrl = moved.url;
      }
    }

    mapLibraryCatalog.updateMapCategory(mapId, category, nextUrl);

    const updatedMaps = session.maps.map((m) =>
      m.id === mapId
        ? {
            ...m,
            category,
            ...(nextUrl ? { url: nextUrl, thumbnailUrl: nextUrl } : {}),
          }
        : m
    );
    setMaps(updatedMaps, session.activeMapId);
  };

  const handleDuplicateMap = (mapItem: MapItem) => {
    const duplicated: MapItem = {
      ...mapItem,
      id: `map-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
      name: `${mapItem.name} (Копия)`,
      position: {
        x: mapItem.position.x + 40,
        y: mapItem.position.y + 40,
      },
      zIndex: (mapItem.zIndex || 0) + 1,
    };
    const updated = [...session.maps, duplicated];
    setMaps(updated, duplicated.id);
    setSelectedObjectForLayer(duplicated);
  };

  const handleLoadFolderMaps = async (newMaps: MapItem[]) => {
    mapLibraryCatalog.mergeLibraryMaps(newMaps);
    if (session.maps.length === 0 && newMaps.length > 0) {
      const firstMap = newMaps[0];
      setMaps([firstMap], firstMap.id);
    }
  };

  const handleImportSessionState = (importedSession: Partial<TabletopSessionState>) => {
    if (importedSession.maps) {
      setMaps(importedSession.maps, importedSession.activeMapId || null);
    }
    if (importedSession.grid) setGrid(importedSession.grid);
    if (importedSession.fog) setFog(importedSession.fog);
    if (importedSession.layersConfig) setLayersConfig(importedSession.layersConfig);
    if (importedSession.mapCategories) setMapCategories(importedSession.mapCategories);
  };

  const handleOpenSubmapTab = (portalItem: MapItem) => {
    // 1. If portal is tied to a specific vault map ID, load it from vault
    const vaultId = portalItem.submapVaultId || portalItem.targetVaultMapId;
    if (vaultId) {
      const vaultItem = mapVaultService.getById(vaultId) || mapVaultService.getItem(vaultId);
      if (vaultItem) {
        openTabFromVault(vaultItem);
        return;
      }
    }

    // 2. Look for existing tab by vault ID or by target scene name
    const targetName = portalItem.targetVaultMapName || portalItem.name.replace(/^Вход:\s*/, '');
    const existingTab = session.tabs?.find(
      (t) =>
        (vaultId && (t as any).vaultMapId === vaultId) ||
        t.name.toLowerCase() === targetName.toLowerCase() ||
        t.name.toLowerCase() === portalItem.name.toLowerCase()
    );
    if (existingTab) {
      switchTab(existingTab.id);
      return;
    }

    // 3. Search Vault by matching name
    const vaultItemByName = mapVaultService.getAll().find(
      (v) => v.name.toLowerCase() === targetName.toLowerCase()
    );
    if (vaultItemByName) {
      openTabFromVault(vaultItemByName);
      return;
    }

    // 4. Fallback: create a blank new tab for this scene
    createTab(targetName, '🏰');
  };

  const activeWorkspaceTab = session.tabs?.find((t) => t.id === session.activeTabId) || session.tabs?.[0];

  return (
    <div className="w-full h-screen bg-zinc-950 flex flex-col overflow-hidden text-zinc-100 font-sans">
      {/* Top Header Navigation Bar */}
      <WindowSwitcherBar
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        onOpenPlayerWindow={handleOpenPlayerWindow}
        onOpenMapLibrary={openMapLibrary}
        onOpenUploadModal={openUploadModal}
        onOpenGridConfig={openGridConfig}
        onOpenLayersConfig={openLayersConfig}
        onOpenAudioPlayer={openAudioPlayer}
        onOpenSfxSoundboard={openSfxSoundboard}
        onOpenInitiative={openInitiative}
        onOpenUnifiedAssets={openUnifiedAssets}
        gridEnabled={session.grid.enabled}
        onToggleGrid={() => setGrid({ enabled: !session.grid.enabled })}
        isSynced={true}
        activeMapName={activeMap?.name}
        playerBlackout={session.playerBlackout}
        onTogglePlayerBlackout={togglePlayerBlackout}
        diskSyncStatus={diskSyncStatus}
        onOpenDevConsole={openDevConsole}
      />

      {/* Browser Tab Bar for Multiple Prepared Scenes & Maps */}
      {viewMode === 'master' && (
        <BrowserTabBar
          tabs={session.tabs || []}
          activeTabId={session.activeTabId || ''}
          playerTransition={session.playerTransition}
          onSwitchTab={switchTab}
          onCreateTab={(name, icon) => createTab(name, icon)}
          onDuplicateTab={duplicateTab}
          onCloseTab={closeTab}
          onRenameTab={renameTab}
          onUpdateTabNotes={updateTabNotes}
          onUpdateTransitionConfig={setPlayerTransition}
          onOpenMapCatalog={openMapLibrary}
          onOpenUploadModal={openUploadModal}
          onOpenVault={openVault}
          onSaveCurrentTabToVault={openSaveTabToVault}
        />
      )}

      {/* Main Viewport Content */}
      <main className="flex-1 relative overflow-hidden">
        {viewMode === 'master' && (
          <MasterDashboard
            session={session}
            onUpdateCamera={setCamera}
            onUpdateMaps={handleUpdateMapsFromDashboard}
            onUpdateMapItem={updateMapItem}
            onUpdateFog={setFog}
            onUpdateGrid={setGrid}
            onTogglePlayerBlackout={togglePlayerBlackout}
            onUpdatePlayerBlackout={setPlayerBlackout}
            onAddDrawingStroke={addDrawingStroke}
            onClearDrawings={clearDrawings}
            onAddSpellTemplate={addSpellTemplate}
            onUpdateSpellTemplate={updateSpellTemplate}
            onRemoveSpellTemplate={removeSpellTemplate}
            onClearSpellTemplates={clearSpellTemplates}
            onAddAnimatedEffect={addAnimatedEffect}
            onRemoveAnimatedEffect={removeAnimatedEffect}
            onSyncLaserPointer={syncLaserPointer}
            onClearWorkspace={clearWorkspaceExceptMap}
            onOpenMapLibrary={openMapLibrary}
            onOpenUploadModal={openUploadModal}
            onOpenGridConfig={openGridConfig}
            onOpenLayersConfig={openLayersConfig}
            onOpenObjectLayerBinding={setSelectedObjectForLayer}
            onOpenAudioPlayer={openAudioPlayer}
            onOpenSfxSoundboard={openSfxSoundboard}
            onOpenInitiative={openInitiative}
            onOpenUnifiedAssets={openUnifiedAssets}
            onOpenVault={openVault}
            onOpenSaveTabToVault={openSaveTabToVault}
            onOpenSubmapTab={handleOpenSubmapTab}
            vaultMapsCount={vaultMapsCount}
            onDuplicateMap={handleDuplicateMap}
            onExternalFilesDrop={handleExternalFilesDrop}
            onDeleteMap={(id) => {
              handleRemoveMap(id);
              if (selectedObjectForLayer?.id === id) {
                setSelectedObjectForLayer(null);
              }
            }}
          />
        )}

        {viewMode === 'player' && (
          <Suspense fallback={<div className="w-full h-full bg-zinc-950" />}>
            <PlayerView session={session} />
          </Suspense>
        )}
      </main>

      {/* Dialog Modals (Mounted & code-split lazily only when opened) */}
      <Suspense fallback={null}>
        {isFileLibraryOpen && (
          <UnifiedFileLibraryModal
            isOpen={isFileLibraryOpen}
            activeSection={fileLibrarySection}
            onChangeSection={setFileLibrarySection}
            onClose={() => setIsFileLibraryOpen(false)}
            session={session}
            activeTab={activeWorkspaceTab || null}
            libraryMaps={libraryMaps}
            categories={Array.from(new Set([...(session.mapCategories || []), ...libraryCategories]))}
            onSelectActiveMap={(map) => {
              handleSelectActiveMap(map.id, map);
              setIsFileLibraryOpen(false);
            }}
            onOpenMapInNewTab={(map) => {
              createTabsFromMaps([map], true);
              setIsFileLibraryOpen(false);
            }}
            onPlacePropOnCanvas={(item) => {
              const spawnX = session.camera ? Math.round(session.camera.x) : 0;
              const spawnY = session.camera ? Math.round(session.camera.y) : 0;
              const nextProp: MapItem = {
                ...item,
                id: `prop-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                position: {
                  x: spawnX - Math.round((item.width || 240) / 2),
                  y: spawnY - Math.round((item.height || 240) / 2),
                },
                zIndex: item.layer === 'overhead' ? 50 : 12,
              };
              setMaps([...session.maps, nextProp], nextProp.id);
              showDropToast(`Объект «${item.name}» добавлен на сцену`, 'success');
            }}
            onUpdateCategories={setMapCategories}
            onDeleteMapFromSession={(id) => {
              const filtered = session.maps.filter((m) => m.id !== id);
              if (filtered.length !== session.maps.length) {
                setMaps(filtered, filtered[0]?.id || null);
              }
            }}
            onOpenVaultAsTab={(vaultItem) => {
              openTabFromVault(vaultItem);
              setIsFileLibraryOpen(false);
            }}
            onPlacePortalOnCanvas={(vaultItem) => {
              placeVaultPortalOnMap(vaultItem);
              setIsFileLibraryOpen(false);
            }}
            onOpenSaveTabModal={openSaveTabToVault}
            onOpenAudioPlayer={openAudioPlayer}
            onOpenSfxSoundboard={openSfxSoundboard}
            onExternalFilesDrop={handleExternalFilesDrop}
            pendingBackupFile={pendingBackupFile}
            onClearPendingBackupFile={() => setPendingBackupFile(null)}
            onApplyImportedSession={applyImportedSession}
          />
        )}

        {isGridModalOpen && (
          <GridOverlayConfigModal
            isOpen={isGridModalOpen}
            onClose={() => setIsGridModalOpen(false)}
            grid={session.grid}
            onUpdateGrid={setGrid}
          />
        )}

        {isAudioModalOpen && (
          <AudioPlayerModal
            isOpen={isAudioModalOpen}
            onClose={() => setIsAudioModalOpen(false)}
            onOpenSfxSoundboard={openSfxSoundboard}
          />
        )}

        {isSfxModalOpen && (
          <SfxSoundboardPanel
            isOpen={isSfxModalOpen}
            onClose={() => setIsSfxModalOpen(false)}
          />
        )}

        {isInitiativeModalOpen && (
          <InitiativeModal
            isOpen={isInitiativeModalOpen}
            onClose={() => setIsInitiativeModalOpen(false)}
          />
        )}

        {isLayersModalOpen && (
          <LayersManagementModal
            isOpen={isLayersModalOpen}
            onClose={() => setIsLayersModalOpen(false)}
            layersConfig={session.layersConfig}
            onUpdateLayersConfig={setLayersConfig}
            onUpdateLayerItem={updateLayerItem}
            session={session}
          />
        )}

        {selectedObjectForLayer && (
          <ObjectLayerBindingModal
            isOpen={!!selectedObjectForLayer}
            onClose={() => setSelectedObjectForLayer(null)}
            mapItem={selectedObjectForLayer}
            layersConfig={session.layersConfig}
            onUpdateMapItem={updateMapItem}
            onDuplicateMap={handleDuplicateMap}
            onDeleteMap={(id) => {
              handleRemoveMap(id);
              setSelectedObjectForLayer(null);
            }}
            onOpenLayersConfig={openLayersConfig}
          />
        )}

        {isSaveTabModalOpen && activeWorkspaceTab && (
          <SaveTabToVaultModal
            isOpen={isSaveTabModalOpen}
            onClose={() => setIsSaveTabModalOpen(false)}
            currentTab={activeWorkspaceTab}
            session={session}
            onSaved={() => {
              setVaultMapsCount(mapVaultService.getAllItems().length);
            }}
          />
        )}

        {isDevConsoleOpen && (
          <DevConsoleModal
            isOpen={isDevConsoleOpen}
            onClose={() => setIsDevConsoleOpen(false)}
          />
        )}

        {isAiSettingsOpen && (
          <AiProviderSettingsModal
            isOpen={isAiSettingsOpen}
            onClose={() => setIsAiSettingsOpen(false)}
          />
        )}
      </Suspense>

      {/* Non-blocking Drop / File Operation Toast */}
      {dropToast && (
        <div
          className={`fixed bottom-4 right-4 z-[120] px-3.5 py-2.5 rounded-xl border text-xs font-medium shadow-xl max-w-sm flex items-center gap-2 ${
            dropToast.type === 'success'
              ? 'bg-emerald-950/95 border-emerald-500/40 text-emerald-200'
              : dropToast.type === 'error'
              ? 'bg-rose-950/95 border-rose-500/40 text-rose-200'
              : 'bg-zinc-900/95 border-zinc-700 text-zinc-100'
          }`}
        >
          <span className="flex-1 break-words">{dropToast.text}</span>
          <button
            type="button"
            onClick={() => setDropToast(null)}
            className="text-zinc-400 hover:text-zinc-100 cursor-pointer shrink-0"
          >
            ✕
          </button>
        </div>
      )}

      {/* Non-blocking GitHub Release & Auto-Update Toast (Master UI only) */}
      {viewMode === 'master' && <UpdateNotificationToast />}
    </div>
  );
}
