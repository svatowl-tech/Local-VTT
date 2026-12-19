import JSZip from 'jszip';
import { TabletopSessionState } from '../types';
import {
  BackupArchiveStats,
  BackupClientSnapshotPayload,
  BackupIdbMediaEntry,
  BackupInspectResult,
  exportBackupZipServer,
  importBackupZipServer,
  inspectBackupZipServer,
} from './apiClient';
import { clearAllIDBMedia, getAllIDBBlobEntries, saveIDBMediaFile } from './db';
import { audioEngine } from './audioEngine';
import { mapVaultService } from './mapVaultService';
import { initiativeEngine } from './initiativeEngine';
import { worldLoreService } from './worldLoreService';
import { campaignService } from './campaignService';
import { mapLibraryCatalog } from './mapLibraryCatalog';
import { diskAssetAutoSync } from './diskAssetAutoSync';

const BACKUP_FORMAT = 'aethermap-backup-v2';

const PORTABLE_LOCALSTORAGE_PREFIXES = [
  'aethermap_ai_',
  'aethermap_polza_',
  'aethermap_low_spec_',
  'aethermap_tauri_folder_path',
  'aethermap_map_categories',
  'aethermap_master_open_panels_v1',
  'aethermap_ui_density',
];

function isPortablePrefKey(key: string): boolean {
  return PORTABLE_LOCALSTORAGE_PREFIXES.some((prefix) => key.startsWith(prefix));
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToBlob(base64: string, mimeType?: string): Blob {
  const clean = base64.includes(',') ? base64.split(',')[1] : base64;
  const binary = atob(clean);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType || 'application/octet-stream' });
}

function collectLocalStoragePrefs(): Record<string, string> {
  const prefs: Record<string, string> = {};
  if (typeof window === 'undefined' || !window.localStorage) return prefs;
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !isPortablePrefKey(key)) continue;
    const val = localStorage.getItem(key);
    if (typeof val === 'string') {
      prefs[key] = val;
    }
  }
  return prefs;
}

function applyLocalStoragePrefs(prefs: Record<string, string> | undefined, mode: 'merge' | 'replace'): void {
  if (!prefs || typeof window === 'undefined' || !window.localStorage) return;
  if (mode === 'replace') {
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && isPortablePrefKey(key)) toRemove.push(key);
    }
    toRemove.forEach((k) => localStorage.removeItem(k));
  }
  Object.entries(prefs).forEach(([key, val]) => {
    if (!isPortablePrefKey(key) || typeof val !== 'string') return;
    if (mode === 'merge' && localStorage.getItem(key) !== null) return;
    try {
      localStorage.setItem(key, val);
    } catch {
      // Ignore quota errors
    }
  });
}

function collectExtraCampaigns(): any[] {
  const campaigns: any[] = [];
  if (typeof window === 'undefined' || !window.localStorage) return campaigns;
  try {
    const listStr = localStorage.getItem('aethermap_campaign_list_fallback');
    if (!listStr) return campaigns;
    const list = JSON.parse(listStr);
    if (!Array.isArray(list)) return campaigns;
    for (const meta of list) {
      if (!meta?.id) continue;
      const raw = localStorage.getItem(`aethermap_campaign_${meta.id}`);
      if (!raw) continue;
      try {
        campaigns.push(JSON.parse(raw));
      } catch {
        // ignore broken entry
      }
    }
  } catch {
    // ignore
  }
  return campaigns;
}

export interface BackupLiveSummaryCounts {
  tabsCount: number;
  mapsCount: number;
  propsCount: number;
  tracksCount: number;
  sfxCount: number;
  vaultCount: number;
  loreCount: number;
  campaignsCount: number;
  idbMediaCount: number;
}

export async function getBackupLiveSummaryCounts(
  currentSession: TabletopSessionState
): Promise<BackupLiveSummaryCounts> {
  const syncStats = diskAssetAutoSync.getState().stats;
  const loreItems = await worldLoreService.getLoreItems().catch(() => []);
  const idbEntries = await getAllIDBBlobEntries().catch(() => []);
  const extraCampaigns = collectExtraCampaigns();
  return {
    tabsCount: currentSession.tabs?.length || 0,
    mapsCount: Math.max(syncStats.mapsCount || 0, currentSession.maps?.length || 0),
    propsCount: syncStats.propsCount || 0,
    tracksCount: syncStats.tracksCount || 0,
    sfxCount: syncStats.sfxCount || 0,
    vaultCount: mapVaultService.getAllItems().length,
    loreCount: loreItems.length,
    campaignsCount: Math.max(1, extraCampaigns.length),
    idbMediaCount: idbEntries.length,
  };
}

export async function collectBackupClientSnapshot(
  currentSession: TabletopSessionState
): Promise<BackupClientSnapshotPayload> {
  const loreItems = await worldLoreService.getLoreItems().catch(() => []);
  const idbBlobEntries = await getAllIDBBlobEntries().catch(() => []);
  const initState = initiativeEngine.getSerializableState();

  const idbMediaEntries: BackupIdbMediaEntry[] = [];
  for (const entry of idbBlobEntries) {
    try {
      const ab = await entry.blob.arrayBuffer();
      idbMediaEntries.push({
        key: entry.key,
        base64: uint8ArrayToBase64(new Uint8Array(ab)),
        mimeType: entry.blob.type || 'application/octet-stream',
      });
    } catch {
      // Skip unreadable blob entry
    }
  }

  return {
    session: currentSession,
    vault: {
      items: mapVaultService.getAllItems(),
      categories: mapVaultService.getCategories(),
    },
    initiative: {
      playerDatabase: initState.playerDb,
      monsterDatabase: initState.monsterDb,
      encounter: initState.encounter,
    },
    activeCampaign: campaignService.getState(),
    campaigns: collectExtraCampaigns(),
    loreItems,
    mapCategories: mapLibraryCatalog.getCategories(),
    audioPlaylists: audioEngine.exportCustomPlaylists(),
    soundEffects: audioEngine.exportCustomSoundEffects(),
    localStoragePrefs: collectLocalStoragePrefs(),
    idbMediaEntries,
  };
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function exportFullBackupArchive(
  currentSession: TabletopSessionState
): Promise<{ filename: string; usedOfflineFallback: boolean; sizeBytes: number }> {
  const snapshot = await collectBackupClientSnapshot(currentSession);

  try {
    const { blob, filename } = await exportBackupZipServer(snapshot);
    triggerBlobDownload(blob, filename);
    return { filename, usedOfflineFallback: false, sizeBytes: blob.size };
  } catch (serverErr) {
    console.warn('[backupArchiveService] Server export unavailable, building client-side ZIP:', serverErr);
  }

  // Offline / standalone Tauri fallback using JSZip directly in browser
  const zip = new JSZip();
  const createdAt = Date.now();
  const { idbMediaEntries = [], ...snapshotWithoutMedia } = snapshot;

  zip.file('client/snapshot.json', JSON.stringify(snapshotWithoutMedia, null, 2));
  zip.file('server/session.json', JSON.stringify(snapshot.session || {}, null, 2));
  zip.file('server/vault.json', JSON.stringify(snapshot.vault || { items: [], categories: [] }, null, 2));
  zip.file('server/initiative.json', JSON.stringify(snapshot.initiative || {}, null, 2));

  const idbIndex: Array<{ key: string; file: string; mimeType: string }> = [];
  idbMediaEntries.forEach((entry, idx) => {
    const safeFile = `blob_${idx}.bin`;
    zip.file(`client/idb-media/${safeFile}`, entry.base64, { base64: true });
    idbIndex.push({
      key: entry.key,
      file: `client/idb-media/${safeFile}`,
      mimeType: entry.mimeType || 'application/octet-stream',
    });
  });
  if (idbIndex.length > 0) {
    zip.file('client/idb-media/index.json', JSON.stringify(idbIndex, null, 2));
  }

  const stats: BackupArchiveStats = {
    tabsCount: currentSession.tabs?.length || 0,
    mapsCount: currentSession.maps?.length || 0,
    propsCount: 0,
    tracksCount: (snapshot.audioPlaylists || []).reduce((acc, p) => acc + (p?.tracks?.length || 0), 0),
    sfxCount: (snapshot.soundEffects || []).length,
    effectsCount: 0,
    vaultCount: snapshot.vault?.items?.length || 0,
    loreCount: snapshot.loreItems?.length || 0,
    campaignsCount: Math.max(1, snapshot.campaigns?.length || 0),
    diskFilesCount: 0,
    idbMediaCount: idbMediaEntries.length,
    totalBytes: 0,
  };

  zip.file(
    'manifest.json',
    JSON.stringify({ format: BACKUP_FORMAT, createdAt, appName: 'Local-VTT', stats }, null, 2)
  );

  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  const filename = `aethermap-backup-${new Date(createdAt).toISOString().slice(0, 10)}.zip`;
  triggerBlobDownload(blob, filename);
  return { filename, usedOfflineFallback: true, sizeBytes: blob.size };
}

async function inspectBackupLocally(file: File): Promise<BackupInspectResult> {
  const zip = await JSZip.loadAsync(file);
  const manifestFile = zip.file('manifest.json');
  if (manifestFile) {
    const manifest = JSON.parse(await manifestFile.async('string'));
    return {
      valid: true,
      format: manifest.format || BACKUP_FORMAT,
      createdAt: Number(manifest.createdAt || Date.now()),
      isFullBackup: manifest.format === BACKUP_FORMAT,
      manifest,
      stats: {
        tabsCount: manifest.stats?.tabsCount || 0,
        mapsCount: manifest.stats?.mapsCount || 0,
        propsCount: manifest.stats?.propsCount || 0,
        tracksCount: manifest.stats?.tracksCount || 0,
        sfxCount: manifest.stats?.sfxCount || 0,
        effectsCount: manifest.stats?.effectsCount || 0,
        vaultCount: manifest.stats?.vaultCount || 0,
        loreCount: manifest.stats?.loreCount || 0,
        campaignsCount: manifest.stats?.campaignsCount || 0,
        diskFilesCount: manifest.stats?.diskFilesCount || 0,
        idbMediaCount: manifest.stats?.idbMediaCount || 0,
        totalBytes: file.size,
      },
    };
  }

  const entryNames = Object.keys(zip.files).filter((k) => !zip.files[k].dir);
  const hasSnapshot = Boolean(zip.file('client/snapshot.json'));
  if (!hasSnapshot && entryNames.length === 0) {
    throw new Error('Архив пуст или не является резервной копией Local-VTT');
  }

  return {
    valid: true,
    format: hasSnapshot ? BACKUP_FORMAT : 'legacy-assets-zip',
    createdAt: file.lastModified || Date.now(),
    isFullBackup: hasSnapshot,
    stats: {
      tabsCount: 0,
      mapsCount: 0,
      propsCount: 0,
      tracksCount: 0,
      sfxCount: 0,
      effectsCount: 0,
      vaultCount: 0,
      loreCount: 0,
      campaignsCount: 0,
      diskFilesCount: entryNames.length,
      idbMediaCount: 0,
      totalBytes: file.size,
    },
  };
}

export async function inspectBackupArchive(file: File): Promise<BackupInspectResult> {
  try {
    return await inspectBackupZipServer(file);
  } catch (err) {
    console.warn('[backupArchiveService] Server inspect failed, falling back to local JSZip:', err);
    return await inspectBackupLocally(file);
  }
}

export interface BackupSessionRestoreHandlers {
  applyImportedSession: (incoming: any, mode: 'merge' | 'replace') => void;
}

export interface BackupImportSummaryResult {
  mode: 'merge' | 'replace';
  restoredDiskFiles: number;
  skippedDiskFiles: number;
  restoredIdbMedia: number;
  usedOfflineFallback: boolean;
}

async function applyClientSnapshotData(
  snapshot: BackupClientSnapshotPayload | null | undefined,
  sessionFallback: any,
  vaultFallback: { items?: any[]; categories?: string[] } | null | undefined,
  initiativeFallback: any,
  mode: 'merge' | 'replace',
  handlers: BackupSessionRestoreHandlers
): Promise<number> {
  let restoredIdbMedia = 0;

  if (snapshot?.idbMediaEntries && Array.isArray(snapshot.idbMediaEntries)) {
    if (mode === 'replace') {
      await clearAllIDBMedia().catch(() => {});
    }
    for (const entry of snapshot.idbMediaEntries) {
      if (!entry?.key || !entry?.base64) continue;
      try {
        const blob = base64ToBlob(entry.base64, entry.mimeType);
        await saveIDBMediaFile(entry.key, blob);
        restoredIdbMedia++;
      } catch {
        // skip corrupted blob
      }
    }
  } else if (mode === 'replace') {
    await clearAllIDBMedia().catch(() => {});
  }

  applyLocalStoragePrefs(snapshot?.localStoragePrefs, mode);

  if (Array.isArray(snapshot?.mapCategories)) {
    mapLibraryCatalog.applyBackupCategories(snapshot.mapCategories, mode);
  }

  const vaultData = snapshot?.vault || vaultFallback;
  if (vaultData) {
    mapVaultService.applyBackupVaultData(
      Array.isArray(vaultData.items) ? vaultData.items : [],
      Array.isArray(vaultData.categories) ? vaultData.categories : [],
      mode
    );
  }

  const initData = snapshot?.initiative || initiativeFallback;
  if (initData) {
    initiativeEngine.applyBackupState(initData, mode);
  }

  if (snapshot?.activeCampaign || (snapshot?.campaigns && snapshot.campaigns.length > 0)) {
    await campaignService.applyBackupCampaignData(
      snapshot.activeCampaign,
      snapshot.campaigns || [],
      mode
    );
  }

  if (Array.isArray(snapshot?.loreItems)) {
    await worldLoreService.applyBackupLoreData(snapshot.loreItems, mode);
  }

  if (snapshot?.audioPlaylists || snapshot?.soundEffects) {
    audioEngine.applyBackupPlaylists(
      snapshot.audioPlaylists || [],
      snapshot.soundEffects || [],
      mode
    );
  }

  const sessionToApply = sessionFallback || snapshot?.session;
  if (sessionToApply) {
    handlers.applyImportedSession(sessionToApply, mode);
  }

  return restoredIdbMedia;
}

export async function importBackupArchive(
  file: File,
  mode: 'merge' | 'replace',
  handlers: BackupSessionRestoreHandlers
): Promise<BackupImportSummaryResult> {
  try {
    const res = await importBackupZipServer(file, mode);
    const restoredIdbMedia = await applyClientSnapshotData(
      res.clientSnapshot,
      res.session,
      res.vault,
      res.initiative,
      mode,
      handlers
    );
    await diskAssetAutoSync.manualSync().catch(() => {});
    return {
      mode,
      restoredDiskFiles: res.restoredDiskFiles || 0,
      skippedDiskFiles: res.skippedDiskFiles || 0,
      restoredIdbMedia,
      usedOfflineFallback: false,
    };
  } catch (serverErr) {
    console.warn('[backupArchiveService] Server import unavailable, trying local JSZip restore:', serverErr);
  }

  // Offline / standalone fallback
  const zip = await JSZip.loadAsync(file);
  const snapshotFile = zip.file('client/snapshot.json');
  const snapshot: BackupClientSnapshotPayload | null = snapshotFile
    ? JSON.parse(await snapshotFile.async('string'))
    : null;

  const sessionFile = zip.file('server/session.json');
  const sessionFallback = sessionFile ? JSON.parse(await sessionFile.async('string')) : null;
  const vaultFile = zip.file('server/vault.json');
  const vaultFallback = vaultFile ? JSON.parse(await vaultFile.async('string')) : null;
  const initFile = zip.file('server/initiative.json');
  const initFallback = initFile ? JSON.parse(await initFile.async('string')) : null;

  const idbMediaEntries: BackupIdbMediaEntry[] = [];
  const idxFile = zip.file('client/idb-media/index.json');
  if (idxFile) {
    try {
      const idxList = JSON.parse(await idxFile.async('string'));
      if (Array.isArray(idxList)) {
        for (const item of idxList) {
          const zf = item?.file ? zip.file(item.file) : null;
          if (!zf || !item.key) continue;
          const b64 = await zf.async('base64');
          idbMediaEntries.push({ key: item.key, base64: b64, mimeType: item.mimeType });
        }
      }
    } catch {
      // ignore corrupted index
    }
  }

  const mergedSnapshot: BackupClientSnapshotPayload | null = snapshot
    ? { ...snapshot, idbMediaEntries }
    : idbMediaEntries.length > 0
    ? { idbMediaEntries }
    : null;

  const restoredIdbMedia = await applyClientSnapshotData(
    mergedSnapshot,
    sessionFallback,
    vaultFallback,
    initFallback,
    mode,
    handlers
  );

  return {
    mode,
    restoredDiskFiles: 0,
    skippedDiskFiles: 0,
    restoredIdbMedia,
    usedOfflineFallback: true,
  };
}
