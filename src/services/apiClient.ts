import {
  TabletopSessionState,
  RustArchitectureResponse,
  MapItem,
  FogPoint,
  GridSettings,
  DrawingStroke,
  SpellTemplate,
  AnimatedEffect,
  LaserPointer,
  LayerStackConfig,
} from '../types';
import {
  getLocalSessionState,
  saveLocalSessionState,
  getSyncMemorySession,
} from './defaultSession';
import { saveIDBMediaFile, deleteIDBMediaFile } from './db';
import { generateImageThumbnail, generateVideoThumbnail } from './thumbnailGenerator';
import { mapLibraryCatalog } from './mapLibraryCatalog';
import { isStandaloneTauriRuntime } from '../utils/apiUrlHelper';

async function fetchWithTimeout(url: string, options: RequestInit = {}, timeoutMs = 3500): Promise<Response> {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
    });
    clearTimeout(id);
    return response;
  } catch (err) {
    clearTimeout(id);
    throw err;
  }
}

async function safeParseJson<T = any>(res: Response): Promise<T | null> {
  if (!res.ok) return null;
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    return null;
  }
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function fetchSessionState(): Promise<TabletopSessionState> {
  if (isStandaloneTauriRuntime()) {
    return await getLocalSessionState();
  }
  try {
    const res = await fetchWithTimeout('/api/session');
    const data = await safeParseJson<TabletopSessionState>(res);
    if (data) {
      await saveLocalSessionState(data);
      return data;
    }
  } catch (err) {
    // Desktop static / offline IndexedDB fallback
  }
  return await getLocalSessionState();
}

export async function updateSessionState(
  partial: Partial<TabletopSessionState>
): Promise<TabletopSessionState> {
  const current = await getLocalSessionState();
  const updated = { ...current, ...partial, updatedAt: Date.now() };
  await saveLocalSessionState(updated);

  if (isStandaloneTauriRuntime()) {
    return updated;
  }

  try {
    const res = await fetchWithTimeout('/api/session/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(partial),
    });
    const data = await safeParseJson<{ session: TabletopSessionState }>(res);
    if (data && data.session) {
      return data.session;
    }
  } catch (err) {
    // Offline / desktop static
  }

  return updated;
}

export async function setCameraAspectRatio(aspectRatio: number): Promise<{ camera: any }> {
  const session = await getLocalSessionState();
  const newCamera = { ...session.camera, aspectRatio };
  await saveLocalSessionState({ ...session, camera: newCamera, updatedAt: Date.now() });

  try {
    const res = await fetchWithTimeout('/api/camera/aspect-ratio', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ aspectRatio }),
    });
    const data = await safeParseJson<{ camera: any }>(res);
    if (data) return data;
  } catch (err) {
    // Fallback
  }

  return { camera: newCamera };
}

export async function addFogBrushPoint(
  point: FogPoint
): Promise<{ success: boolean; fog: any }> {
  const session = await getLocalSessionState();
  const updatedHistory = [...session.fog.history, point];
  const updatedFog = { ...session.fog, history: updatedHistory };
  await saveLocalSessionState({ ...session, fog: updatedFog, updatedAt: Date.now() });

  try {
    const res = await fetchWithTimeout('/api/fog/brush', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ point }),
    });
    const data = await safeParseJson<{ success: boolean; fog: any }>(res);
    if (data) return data;
  } catch (err) {
    // Fallback
  }

  return { success: true, fog: updatedFog };
}

export async function resetFog(
  fillWithFog: boolean = true,
  opacity?: number
): Promise<{ success: boolean; fog: any }> {
  const session = await getLocalSessionState();
  const updatedFog = {
    ...session.fog,
    enabled: fillWithFog,
    history: [],
    opacity: opacity !== undefined ? opacity : session.fog.opacity,
  };
  await saveLocalSessionState({ ...session, fog: updatedFog, updatedAt: Date.now() });

  try {
    const res = await fetchWithTimeout('/api/fog/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fillWithFog, opacity }),
    });
    const data = await safeParseJson<{ success: boolean; fog: any }>(res);
    if (data) return data;
  } catch (err) {
    // Fallback
  }

  return { success: true, fog: updatedFog };
}

export async function updateGridSettings(
  grid: Partial<GridSettings>
): Promise<{ success: boolean; grid: GridSettings }> {
  const session = await getLocalSessionState();
  const updatedGrid = { ...session.grid, ...grid };
  await saveLocalSessionState({ ...session, grid: updatedGrid, updatedAt: Date.now() });

  try {
    const res = await fetchWithTimeout('/api/grid/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(grid),
    });
    const data = await safeParseJson<{ success: boolean; grid: GridSettings }>(res);
    if (data) return data;
  } catch (err) {
    // Fallback
  }

  return { success: true, grid: updatedGrid };
}

export async function uploadAssetToServer(
  file: File,
  section: 'maps' | 'props' | 'music' | 'sfx' | 'effects' | 'data',
  category?: string
): Promise<{
  success: boolean;
  url: string;
  category: string;
  filename: string;
  fileSize: number;
  mimeType: string;
} | null> {
  try {
    const formData = new FormData();
    formData.append('section', section);
    if (category) {
      formData.append('category', category);
    }
    formData.append('file', file);

    const res = await fetchWithTimeout('/api/assets/upload', {
      method: 'POST',
      body: formData,
    }, 120000);

    const data = await safeParseJson<{
      success: boolean;
      url: string;
      category: string;
      filename: string;
      fileSize: number;
      mimeType: string;
    }>(res);
    if (data && data.success && data.url) {
      return data;
    }
  } catch (err) {
    console.warn('[apiClient] Asset server upload fallback triggered:', err);
  }
  return null;
}

export async function fetchVaultStateServer(): Promise<{ items: any[]; categories: string[]; updatedAt: number } | null> {
  try {
    const res = await fetchWithTimeout('/api/vault', {}, 5000);
    const data = await safeParseJson<{ success: boolean; items: any[]; categories: string[]; updatedAt: number }>(res);
    if (data && data.success) {
      return {
        items: Array.isArray(data.items) ? data.items : [],
        categories: Array.isArray(data.categories) ? data.categories : [],
        updatedAt: data.updatedAt || 0,
      };
    }
  } catch {
    // Offline fallback
  }
  return null;
}

export async function saveVaultStateServer(items: any[], categories: string[]): Promise<boolean> {
  try {
    const res = await fetchWithTimeout('/api/vault', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items, categories }),
    }, 8000);
    return res.ok;
  } catch {
    return false;
  }
}

export async function uploadCustomMap(
  file: File,
  category?: string,
  options?: { addToWorkspace?: boolean }
): Promise<MapItem> {
  const mapId = `custom-map-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
  const isVideo = file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|avi|mkv)$/i.test(file.name);

  // 1. Generate lightweight thumbnail and detect exact dimensions on client
  let mediaMeta = {
    width: isVideo ? 1920 : 1600,
    height: isVideo ? 1080 : 1200,
    aspectRatio: isVideo ? 16 / 9 : 1.33,
    thumbnailUrl: '',
  };

  try {
    if (isVideo) {
      mediaMeta = await generateVideoThumbnail(file);
    } else {
      mediaMeta = await generateImageThumbnail(file);
    }
  } catch (e) {
    console.warn('Could not generate client thumbnail:', e);
  }

  let fileHash = `${file.size}-${file.name}`;
  try {
    // @ts-ignore
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      const { invoke } = await import('@tauri-apps/api/core');
      fileHash = await invoke<string>('hash_file_data', { name: file.name, size: file.size });
    }
  } catch (err) {
    // fallback
  }

  // 2. Upload file to Umbrel / Express server first so all browsers/devices stream from server disk
  let serverDataUrl = '';
  let resolvedCategory = category || 'Custom';
  try {
    const formData = new FormData();
    if (category) {
      formData.append('category', category);
    }
    formData.append('section', 'maps');
    formData.append('mapFile', file);

    const res = await fetchWithTimeout('/api/map/parse', {
      method: 'POST',
      body: formData,
    }, 120000);

    const data = await safeParseJson<{ parsedMedia: any }>(res);
    if (data && data.parsedMedia) {
      serverDataUrl = data.parsedMedia.dataUrl || '';
      if (data.parsedMedia.hash) fileHash = data.parsedMedia.hash;
      if (data.parsedMedia.category) resolvedCategory = data.parsedMedia.category;
    }
  } catch (err) {
    // Backend offline / desktop static mode -> fall back to IndexedDB
  }

  // 3. Only persist large media binary in local IndexedDB if server upload did not succeed
  let fallbackBlobUrl = '';
  if (!serverDataUrl) {
    fallbackBlobUrl = await saveIDBMediaFile(mapId, file);
  }

  const effectiveUrl = serverDataUrl || fallbackBlobUrl || `idb://${mapId}`;
  const effectiveThumbnail = mediaMeta.thumbnailUrl || effectiveUrl;

  const mapItem: MapItem = {
    id: mapId,
    name: file.name.replace(/\.[^/.]+$/, ''),
    type: isVideo ? 'video' : 'image',
    url: effectiveUrl,
    thumbnailUrl: effectiveThumbnail,
    width: mediaMeta.width || (isVideo ? 1920 : 1600),
    height: mediaMeta.height || (isVideo ? 1080 : 1200),
    aspectRatio: mediaMeta.aspectRatio || (isVideo ? 16 / 9 : 1.33),
    position: { x: 0, y: 0 },
    scale: { x: 1, y: 1 },
    rotation: 0,
    zIndex: Date.now() % 1000000,
    opacity: 1,
    hash: fileHash,
    fileSize: file.size,
    format: file.name.split('.').pop()?.toUpperCase() || (isVideo ? 'MP4' : 'PNG'),
    gridSize: 50,
    category: resolvedCategory === 'Без категории' ? 'Custom' : resolvedCategory,
  };

  // Register in library catalog so it immediately appears in all categories/modals
  mapLibraryCatalog.mergeLibraryMaps(
    [mapItem],
    mapItem.category ? [mapItem.category] : undefined
  );

  // Add to active workspace canvas unless caller requested library-only import
  if (options?.addToWorkspace !== false) {
    await addMapToWorkspace(mapItem);
  }
  return mapItem;
}

export async function addMapToWorkspace(mapItem: MapItem): Promise<void> {
  const session = await getLocalSessionState();
  const exists = session.maps.some((m) => m.id === mapItem.id);
  const updatedMaps = exists
    ? session.maps.map((m) => (m.id === mapItem.id ? mapItem : m))
    : [...session.maps, mapItem];

  await saveLocalSessionState({
    ...session,
    maps: updatedMaps,
    activeMapId: mapItem.id,
    updatedAt: Date.now(),
  });

  try {
    await fetchWithTimeout('/api/map/add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(mapItem),
    });
  } catch (err) {
    // Fallback
  }
}

export async function removeMapFromWorkspace(mapId: string): Promise<void> {
  const session = await getLocalSessionState();
  const updatedMaps = session.maps.filter((m) => m.id !== mapId);
  const newActiveId = session.activeMapId === mapId ? (updatedMaps[0]?.id || null) : session.activeMapId;

  await deleteIDBMediaFile(mapId);

  await saveLocalSessionState({
    ...session,
    maps: updatedMaps,
    activeMapId: newActiveId,
    updatedAt: Date.now(),
  });

  try {
    await fetchWithTimeout('/api/map/remove', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mapId }),
    });
  } catch (err) {
    // Fallback
  }
}

export async function fetchRustArchitecture(): Promise<RustArchitectureResponse> {
  try {
    const res = await fetchWithTimeout('/api/rust/architecture');
    const data = await safeParseJson<RustArchitectureResponse>(res);
    if (data) return data;
  } catch (err) {
    // Fallback
  }

  return {
    success: true,
    files: [
      {
        filename: 'main.rs',
        path: 'src-tauri/src/main.rs',
        language: 'rust',
        content: `#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]\n\nfn main() {\n  tauri::Builder::default()\n    .plugin(tauri_plugin_shell::init())\n    .run(tauri::generate_context!())\n    .expect("error while running tauri application");\n}`,
        description: 'Tauri Rust main entry point',
      },
    ],
    instructions: {
      macOS: '1. Install Rust\n2. Run `npm run tauri dev` or `npm run tauri build`',
      windows: '1. Install Rust & Visual Studio C++ Build Tools\n2. Run `npm run tauri build`',
    },
  };
}

export async function addDrawingStrokeSync(stroke: DrawingStroke): Promise<DrawingStroke[]> {
  const session = await getLocalSessionState();
  const updatedDrawings = [...(session.drawings || []), stroke];
  await saveLocalSessionState({ ...session, drawings: updatedDrawings, updatedAt: Date.now() });

  try {
    const res = await fetchWithTimeout('/api/drawings/stroke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(stroke),
    });
    const data = await safeParseJson<{ success: boolean; drawings: DrawingStroke[] }>(res);
    if (data?.drawings) return data.drawings;
  } catch (err) {
    // Fallback
  }
  return updatedDrawings;
}

export async function clearDrawingsSync(): Promise<void> {
  const session = await getLocalSessionState();
  await saveLocalSessionState({ ...session, drawings: [], updatedAt: Date.now() });

  try {
    await fetchWithTimeout('/api/drawings/clear', { method: 'POST' });
  } catch (err) {
    // Fallback
  }
}

export async function addSpellTemplateSync(template: SpellTemplate): Promise<SpellTemplate[]> {
  const session = await getLocalSessionState();
  const updatedTemplates = [...(session.spellTemplates || []), template];
  await saveLocalSessionState({ ...session, spellTemplates: updatedTemplates, updatedAt: Date.now() });

  try {
    const res = await fetchWithTimeout('/api/spells/add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(template),
    });
    const data = await safeParseJson<{ success: boolean; spellTemplates: SpellTemplate[] }>(res);
    if (data?.spellTemplates) return data.spellTemplates;
  } catch (err) {
    // Fallback
  }
  return updatedTemplates;
}

export async function updateSpellTemplateSync(
  id: string,
  partial: Partial<SpellTemplate>
): Promise<SpellTemplate[]> {
  const session = await getLocalSessionState();
  const updatedTemplates = (session.spellTemplates || []).map((t) =>
    t.id === id ? { ...t, ...partial } : t
  );
  await saveLocalSessionState({ ...session, spellTemplates: updatedTemplates, updatedAt: Date.now() });

  try {
    const res = await fetchWithTimeout('/api/spells/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, ...partial }),
    });
    const data = await safeParseJson<{ success: boolean; spellTemplates: SpellTemplate[] }>(res);
    if (data?.spellTemplates) return data.spellTemplates;
  } catch (err) {
    // Fallback
  }
  return updatedTemplates;
}

export async function removeSpellTemplateSync(id: string): Promise<SpellTemplate[]> {
  const session = await getLocalSessionState();
  const updatedTemplates = (session.spellTemplates || []).filter((t) => t.id !== id);
  await saveLocalSessionState({ ...session, spellTemplates: updatedTemplates, updatedAt: Date.now() });

  try {
    const res = await fetchWithTimeout('/api/spells/remove', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    const data = await safeParseJson<{ success: boolean; spellTemplates: SpellTemplate[] }>(res);
    if (data?.spellTemplates) return data.spellTemplates;
  } catch (err) {
    // Fallback
  }
  return updatedTemplates;
}

export async function addAnimatedEffectSync(effect: AnimatedEffect): Promise<AnimatedEffect[]> {
  const session = await getLocalSessionState();
  const updatedEffects = [...(session.animatedEffects || []), effect];
  await saveLocalSessionState({ ...session, animatedEffects: updatedEffects, updatedAt: Date.now() });

  try {
    const res = await fetchWithTimeout('/api/effects/add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(effect),
    });
    const data = await safeParseJson<{ success: boolean; animatedEffects: AnimatedEffect[] }>(res);
    if (data?.animatedEffects) return data.animatedEffects;
  } catch (err) {
    // Fallback
  }
  return updatedEffects;
}

export async function removeAnimatedEffectSync(id: string): Promise<AnimatedEffect[]> {
  const session = await getLocalSessionState();
  const updatedEffects = (session.animatedEffects || []).filter((e) => e.id !== id);
  await saveLocalSessionState({ ...session, animatedEffects: updatedEffects, updatedAt: Date.now() });

  try {
    const res = await fetchWithTimeout('/api/effects/remove', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    const data = await safeParseJson<{ success: boolean; animatedEffects: AnimatedEffect[] }>(res);
    if (data?.animatedEffects) return data.animatedEffects;
  } catch (err) {
    // Fallback
  }
  return updatedEffects;
}

export async function syncLaserPointer(laser: LaserPointer | null): Promise<void> {
  const session = await getLocalSessionState();
  await saveLocalSessionState({ ...session, laserPointer: laser, updatedAt: Date.now() });

  try {
    await fetchWithTimeout('/api/laser/point', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ laser }),
    });
  } catch (err) {
    // Fallback
  }
}

export async function updatePlayerBlackout(
  blackoutPartial: Partial<TabletopSessionState['playerBlackout']>
): Promise<{ success: boolean; playerBlackout: any }> {
  const session = await getLocalSessionState();
  const current = session.playerBlackout || {
    enabled: false,
    title: 'Мастер подготавливает карту...',
    subtitle: 'Пожалуйста, подождите. Идет расстановка поля битвы и декораций',
    preset: 'prep',
  };
  const updatedBlackout = { ...current, ...blackoutPartial };
  await saveLocalSessionState({ ...session, playerBlackout: updatedBlackout, updatedAt: Date.now() });

  try {
    const res = await fetchWithTimeout('/api/blackout/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(blackoutPartial),
    });
    const data = await safeParseJson<{ success: boolean; playerBlackout: any }>(res);
    if (data) return data;
  } catch (err) {
    // Fallback
  }

  return { success: true, playerBlackout: updatedBlackout };
}

export async function fetchInitiativeState(): Promise<any | null> {
  try {
    const res = await fetchWithTimeout('/api/initiative/state');
    const data = await safeParseJson<any>(res);
    if (data && data.encounter) {
      return data;
    }
  } catch (err) {
    // Offline / fallback
  }
  return null;
}

export async function updateInitiativeStateServer(payload: any): Promise<void> {
  try {
    await fetchWithTimeout('/api/initiative/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    // Fallback
  }
}

export async function updateLayersConfig(layersConfig: Partial<LayerStackConfig>): Promise<{ success: boolean; layersConfig: LayerStackConfig }> {
  const session = await getLocalSessionState();
  const currentLayers = session.layersConfig?.layers || [];
  const updatedLayers = layersConfig.layers || currentLayers;
  const newLayersConfig: LayerStackConfig = { layers: updatedLayers };

  await saveLocalSessionState({
    ...session,
    layersConfig: newLayersConfig,
    updatedAt: Date.now(),
  });

  try {
    const res = await fetchWithTimeout('/api/layers/update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(layersConfig),
    });
    const data = await safeParseJson<{ success: boolean; layersConfig: LayerStackConfig }>(res);
    if (data) return data;
  } catch (err) {
    // Fallback
  }

  return { success: true, layersConfig: newLayersConfig };
}

export interface ServerStorageInfo {
  rootPath: string;
  isDockerDataDir: boolean;
  totalBytes: number;
  totalFiles: number;
  mapCategories: string[];
  sections: Record<string, { files: number; bytes: number }>;
}

export async function fetchServerStorageInfo(): Promise<ServerStorageInfo | null> {
  try {
    const res = await fetchWithTimeout('/api/assets/storage-info', {}, 5000);
    const data = await safeParseJson<ServerStorageInfo & { success?: boolean }>(res);
    if (data && data.rootPath) {
      return data;
    }
  } catch {
    // Offline or non-server runtime
  }
  return null;
}

export async function createServerCategory(
  section: 'maps' | 'props' | 'music' | 'sfx' | 'effects' | 'data',
  category: string
): Promise<{ success: boolean; category: string; mapCategories?: string[]; error?: string }> {
  try {
    const res = await fetchWithTimeout('/api/assets/categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ section, category }),
    }, 8000);
    const data = await res.json();
    if (data?.success) {
      if (section === 'maps' && Array.isArray(data.mapCategories)) {
        mapLibraryCatalog.setCategories(
          Array.from(new Set([...mapLibraryCatalog.getCategories(), ...data.mapCategories]))
        );
      }
      return data;
    }
    return { success: false, category, error: data?.error || 'Ошибка создания папки' };
  } catch (err: any) {
    return { success: false, category, error: err?.message || 'Сервер недоступен' };
  }
}

export async function moveServerAssetCategory(
  section: 'maps' | 'props' | 'music' | 'sfx' | 'effects',
  urlOrPath: string,
  targetCategory: string
): Promise<{ success: boolean; url?: string; category?: string; relativePath?: string; error?: string }> {
  try {
    const res = await fetchWithTimeout('/api/assets/move', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ section, url: urlOrPath, targetCategory }),
    }, 10000);
    const data = await res.json();
    return data;
  } catch (err: any) {
    return { success: false, error: err?.message || 'Не удалось переместить файл на сервере' };
  }
}

export async function deleteServerAsset(
  urlOrPath: string,
  section?: string
): Promise<{ success: boolean; deleted?: boolean; error?: string }> {
  try {
    const res = await fetchWithTimeout('/api/assets/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: urlOrPath, section }),
    }, 10000);
    const data = await res.json();
    return data;
  } catch (err: any) {
    return { success: false, error: err?.message || 'Не удалось удалить файл с сервера' };
  }
}

export interface BatchUploadEntry {
  file: File;
  relativePath?: string;
}

export interface BatchUploadResult {
  success: boolean;
  uploadedCount: number;
  skippedCount: number;
  ignoredCount: number;
  items: any[];
  error?: string;
}

export async function uploadBatchAssetsToServer(
  entries: BatchUploadEntry[],
  options: {
    section?: 'maps' | 'props' | 'music' | 'sfx' | 'effects' | 'data';
    category?: string;
    autoDetectSections?: boolean;
    chunkSize?: number;
    onProgress?: (processed: number, total: number, currentLabel?: string) => void;
  } = {}
): Promise<BatchUploadResult> {
  const total = entries.length;
  if (total === 0) {
    return { success: true, uploadedCount: 0, skippedCount: 0, ignoredCount: 0, items: [] };
  }

  const chunkSize = options.chunkSize || 20;
  const section = options.section || 'maps';
  const category = options.category || 'Custom';
  let uploadedCount = 0;
  let skippedCount = 0;
  let ignoredCount = 0;
  const allItems: any[] = [];

  for (let i = 0; i < total; i += chunkSize) {
    const chunk = entries.slice(i, i + chunkSize);
    const formData = new FormData();
    formData.append('section', section);
    formData.append('category', category);
    formData.append('autoDetectSections', String(Boolean(options.autoDetectSections)));

    const relPaths = chunk.map((c) => c.relativePath || c.file.webkitRelativePath || c.file.name);
    formData.append('relativePaths', JSON.stringify(relPaths));
    chunk.forEach((c) => formData.append('files', c.file));

    options.onProgress?.(i, total, chunk[0]?.file.name);

    const res = await fetchWithTimeout('/api/assets/upload-batch', {
      method: 'POST',
      body: formData,
    }, 300000);

    const data = await res.json();
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || `Ошибка пакетной загрузки (HTTP ${res.status})`);
    }

    uploadedCount += Number(data.uploadedCount || 0);
    skippedCount += Number(data.skippedCount || 0);
    ignoredCount += Number(data.ignoredCount || 0);
    if (Array.isArray(data.items)) {
      allItems.push(...data.items);
    }
  }

  options.onProgress?.(total, total);

  // Immediately register uploaded map items in the local library catalog
  const uploadedMapItems: MapItem[] = allItems
    .filter((item) => item.section === 'maps')
    .map((item) => ({
      id: item.id || `disk-map-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: String(item.filename || 'Карта').replace(/\.[^/.]+$/, ''),
      type: item.type === 'video' ? 'video' : 'image',
      url: item.url,
      thumbnailUrl: item.url,
      width: 1920,
      height: 1080,
      aspectRatio: 16 / 9,
      position: { x: 0, y: 0 },
      scale: { x: 1, y: 1 },
      rotation: 0,
      zIndex: 0,
      opacity: 1,
      hash: item.id || item.relativePath || item.url,
      fileSize: item.fileSize || 0,
      format: item.format || 'PNG',
      category: item.category || category,
      layer: 'background',
      gridSize: 50,
    }));

  if (uploadedMapItems.length > 0) {
    const cats = Array.from(new Set(uploadedMapItems.map((m) => m.category || 'Custom')));
    mapLibraryCatalog.mergeLibraryMaps(uploadedMapItems, cats);
  }

  return {
    success: true,
    uploadedCount,
    skippedCount,
    ignoredCount,
    items: allItems,
  };
}

export async function uploadZipLibraryToServer(
  archiveFile: File,
  options: { section?: 'maps' | 'props' | 'music' | 'sfx' | 'effects'; category?: string } = {}
): Promise<BatchUploadResult> {
  const formData = new FormData();
  formData.append('section', options.section || 'maps');
  formData.append('category', options.category || 'Custom');
  formData.append('archive', archiveFile);

  const res = await fetchWithTimeout('/api/assets/upload-zip', {
    method: 'POST',
    body: formData,
  }, 300000);

  const data = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || `Ошибка импорта ZIP-архива (HTTP ${res.status})`);
  }

  const allItems = Array.isArray(data.items) ? data.items : [];
  const uploadedMapItems: MapItem[] = allItems
    .filter((item: any) => item.section === 'maps')
    .map((item: any) => ({
      id: item.id || `disk-map-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: String(item.filename || 'Карта').replace(/\.[^/.]+$/, ''),
      type: item.type === 'video' ? 'video' : 'image',
      url: item.url,
      thumbnailUrl: item.url,
      width: 1920,
      height: 1080,
      aspectRatio: 16 / 9,
      position: { x: 0, y: 0 },
      scale: { x: 1, y: 1 },
      rotation: 0,
      zIndex: 0,
      opacity: 1,
      hash: item.id || item.relativePath || item.url,
      fileSize: item.fileSize || 0,
      format: item.format || 'PNG',
      category: item.category || options.category || 'Custom',
      layer: 'background',
      gridSize: 50,
    }));

  if (uploadedMapItems.length > 0) {
    const cats = Array.from(new Set(uploadedMapItems.map((m) => m.category || 'Custom')));
    mapLibraryCatalog.mergeLibraryMaps(uploadedMapItems, cats);
  }

  return {
    success: true,
    uploadedCount: Number(data.uploadedCount || 0),
    skippedCount: Number(data.skippedCount || 0),
    ignoredCount: Number(data.ignoredCount || 0),
    items: allItems,
  };
}

export async function saveGeneratedMapToDisk(
  dataUrl: string,
  name: string,
  category: string,
  meta?: { width?: number; height?: number; gridSize?: number; displayName?: string }
): Promise<{
  id: string;
  url: string;
  category: string;
  relativePath: string;
  filename: string;
  fileSize: number;
  format: string;
  hash: string;
} | null> {
  if (!dataUrl || (!dataUrl.startsWith('data:') && !dataUrl.trim().startsWith('<svg'))) {
    return null;
  }

  try {
    const res = await fetchWithTimeout('/api/assets/save-generated-map', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataUrl, name, category }),
    }, 30000);

    const data = await safeParseJson<any>(res);
    if (data?.success && data?.url) {
      const w = meta?.width || 1600;
      const h = meta?.height || 1200;
      const catalogItem: MapItem = {
        id: data.id || `gen-map-${Date.now()}`,
        name: meta?.displayName || name,
        type: 'image',
        url: data.url,
        thumbnailUrl: data.url,
        width: w,
        height: h,
        aspectRatio: w / h,
        position: { x: 0, y: 0 },
        scale: { x: 1, y: 1 },
        rotation: 0,
        zIndex: 0,
        opacity: 1,
        hash: data.hash || data.id || data.url,
        fileSize: data.fileSize || 0,
        format: data.format || 'PNG',
        gridSize: meta?.gridSize || 70,
        category: data.category || category,
        layer: 'background',
      };

      mapLibraryCatalog.mergeLibraryMaps([catalogItem], [catalogItem.category || category]);
      return data;
    }
  } catch (err) {
    console.warn('[saveGeneratedMapToDisk] Server save failed, keeping local dataUrl:', err);
  }
  return null;
}

// =========================================================================
// YOUTUBE & YOUTUBE MUSIC SERVER DOWNLOADER CLIENT
// =========================================================================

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

export async function inspectYouTubeAudioServer(url: string): Promise<YouTubeInspectResult> {
  const res = await fetchWithTimeout('/api/audio/youtube/inspect', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  }, 45000);
  const data = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || `Не удалось проанализировать ссылку (${res.status})`);
  }
  return {
    kind: data.kind,
    sourceUrl: data.sourceUrl,
    isMusic: Boolean(data.isMusic),
    playlistId: data.playlistId,
    playlistTitle: data.playlistTitle || 'YouTube Playlist',
    suggestedFolderName: data.suggestedFolderName || 'YouTube',
    tracks: Array.isArray(data.tracks) ? data.tracks : [],
  };
}

export async function startYouTubeDownloadServer(payload: {
  playlistTitle: string;
  folderName?: string;
  tracks: YouTubeInspectedTrack[];
}): Promise<YouTubeDownloadJob> {
  const res = await fetchWithTimeout('/api/audio/youtube/download', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }, 20000);
  const data = await res.json();
  if (!res.ok || !data?.success || !data?.job) {
    throw new Error(data?.error || `Не удалось запустить загрузку (${res.status})`);
  }
  return data.job as YouTubeDownloadJob;
}

export async function fetchYouTubeDownloadJob(jobId: string): Promise<YouTubeDownloadJob | null> {
  try {
    const res = await fetchWithTimeout(`/api/audio/youtube/jobs/${encodeURIComponent(jobId)}`, {}, 8000);
    const data = await safeParseJson<{ success: boolean; job: YouTubeDownloadJob }>(res);
    if (data?.success && data.job) return data.job;
  } catch {
    // Polling error handled gracefully
  }
  return null;
}

export async function listYouTubeDownloadJobsServer(): Promise<YouTubeDownloadJob[]> {
  try {
    const res = await fetchWithTimeout('/api/audio/youtube/jobs', {}, 8000);
    const data = await safeParseJson<{ success: boolean; jobs: YouTubeDownloadJob[] }>(res);
    if (data?.success && Array.isArray(data.jobs)) return data.jobs;
  } catch {
    // ignore
  }
  return [];
}

// =========================================================================
// PORTABLE FULL BACKUP ARCHIVE (.ZIP) CLIENT
// =========================================================================

export interface BackupIdbMediaEntry {
  key: string;
  base64: string;
  mimeType?: string;
}

export interface BackupClientSnapshotPayload {
  session?: any;
  vault?: { items?: any[]; categories?: string[] };
  initiative?: { playerDatabase?: any[]; monsterDatabase?: any[]; encounter?: any };
  activeCampaign?: any;
  campaigns?: any[];
  loreItems?: any[];
  mapCategories?: string[];
  audioPlaylists?: any[];
  soundEffects?: any[];
  localStoragePrefs?: Record<string, string>;
  idbMediaEntries?: BackupIdbMediaEntry[];
}

export interface BackupArchiveStats {
  tabsCount: number;
  mapsCount: number;
  propsCount: number;
  tracksCount: number;
  sfxCount: number;
  effectsCount: number;
  vaultCount: number;
  loreCount: number;
  campaignsCount: number;
  diskFilesCount: number;
  idbMediaCount: number;
  totalBytes: number;
}

export interface BackupInspectResult {
  valid: boolean;
  format: string;
  createdAt: number;
  isFullBackup: boolean;
  manifest?: {
    format: string;
    createdAt: number;
    appName: string;
    stats: BackupArchiveStats;
  };
  stats: BackupArchiveStats;
}

export interface BackupImportServerResult {
  success: boolean;
  mode: 'merge' | 'replace';
  restoredDiskFiles: number;
  skippedDiskFiles: number;
  clientSnapshot: BackupClientSnapshotPayload | null;
  session: any;
  vault: { items: any[]; categories: string[] };
  initiative: any;
  error?: string;
}

export async function exportBackupZipServer(
  snapshot: BackupClientSnapshotPayload
): Promise<{ blob: Blob; filename: string }> {
  const res = await fetchWithTimeout('/api/backup/export', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(snapshot),
  }, 300000);

  if (!res.ok) {
    let errText = `HTTP ${res.status}`;
    try {
      const json = await res.json();
      if (json?.error) errText = json.error;
    } catch {
      // ignore
    }
    throw new Error(errText);
  }

  const disposition = res.headers.get('content-disposition') || '';
  const match = /filename="?([^"]+)"?/i.exec(disposition);
  const filename = match?.[1] || `aethermap-backup-${new Date().toISOString().slice(0, 10)}.zip`;
  const blob = await res.blob();
  return { blob, filename };
}

export async function inspectBackupZipServer(archiveFile: File): Promise<BackupInspectResult> {
  const formData = new FormData();
  formData.append('archive', archiveFile);

  const res = await fetchWithTimeout('/api/backup/inspect', {
    method: 'POST',
    body: formData,
  }, 60000);
  const data = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || `Ошибка чтения архива (${res.status})`);
  }
  return {
    valid: Boolean(data.valid),
    format: String(data.format || 'unknown'),
    createdAt: Number(data.createdAt || Date.now()),
    isFullBackup: Boolean(data.isFullBackup),
    manifest: data.manifest,
    stats: data.stats,
  };
}

export async function importBackupZipServer(
  archiveFile: File,
  mode: 'merge' | 'replace'
): Promise<BackupImportServerResult> {
  const formData = new FormData();
  formData.append('mode', mode);
  formData.append('archive', archiveFile);

  const res = await fetchWithTimeout('/api/backup/import', {
    method: 'POST',
    body: formData,
  }, 300000);
  const data = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || `Ошибка импорта архива (${res.status})`);
  }
  return data as BackupImportServerResult;
}
