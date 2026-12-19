import fs from 'fs';
import path from 'path';
import JSZip from 'jszip';
import {
  getDataRootDir,
  resolveFileInsideDir,
  resolveInsideDir,
  sanitizePathSegment,
} from './dataDirConfig';
import { assetDirectoryEngine } from './assetDirectoryEngine';
import { getVaultState, saveVaultState } from './vaultEngine';
import {
  getInitiativeState,
  getSessionState,
  mergeInitiativeState,
  mergeSessionState,
  replaceInitiativeState,
  replaceSessionState,
} from './syncState';
import { broadcastWsEvent } from './wsSyncServer';

const BACKUP_FORMAT = 'aethermap-backup-v2';
const MAX_ZIP_ENTRIES = 6000;
const MAX_UNCOMPRESSED_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB zip bomb cap

const EXPORTABLE_DISK_SECTIONS = [
  'maps',
  'props',
  'music',
  'sfx',
  'effects',
  'ai-generated',
  'lore',
  'systems',
  'campaigns',
  'data',
] as const;

export interface BackupClientSnapshot {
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
  idbMediaEntries?: Array<{ key: string; base64: string; mimeType?: string }>;
}

export interface BackupManifest {
  format: typeof BACKUP_FORMAT;
  createdAt: number;
  appName: string;
  stats: {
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
  };
}

export interface BackupInspectResult {
  valid: boolean;
  format: string;
  createdAt: number;
  isFullBackup: boolean;
  manifest?: BackupManifest;
  stats: {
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
  };
}

export interface BackupImportResult {
  success: boolean;
  mode: 'merge' | 'replace';
  restoredDiskFiles: number;
  skippedDiskFiles: number;
  clientSnapshot: BackupClientSnapshot | null;
  session: any;
  vault: { items: any[]; categories: string[] };
  initiative: any;
}

function walkDiskFiles(
  dir: string,
  baseDir: string,
  out: Array<{ fullPath: string; relPath: string; size: number }>
): void {
  if (!fs.existsSync(dir)) return;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'README.txt') continue;
    // Skip recursive backup archives folder if any
    if (entry.isDirectory() && entry.name === 'Backups') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkDiskFiles(full, baseDir, out);
    } else if (entry.isFile()) {
      try {
        const stat = fs.statSync(full);
        const rel = path.relative(baseDir, full).replace(/\\/g, '/');
        out.push({ fullPath: full, relPath: rel, size: stat.size });
      } catch {
        // skip unreadable file
      }
    }
  }
}

function countExtensionCategory(relPath: string): 'maps' | 'props' | 'music' | 'sfx' | 'effects' | 'lore' | 'campaigns' | 'other' {
  const lower = relPath.toLowerCase();
  if (lower.startsWith('disk/maps/')) return 'maps';
  if (lower.startsWith('disk/props/')) return 'props';
  if (lower.startsWith('disk/music/')) return 'music';
  if (lower.startsWith('disk/sfx/')) return 'sfx';
  if (lower.startsWith('disk/effects/')) return 'effects';
  if (lower.startsWith('disk/lore/')) return 'lore';
  if (lower.startsWith('disk/campaigns/') || lower.startsWith('disk/data/campaigns/')) return 'campaigns';
  return 'other';
}

export async function buildFullBackupZipBuffer(clientPayload: BackupClientSnapshot = {}): Promise<{
  buffer: Buffer;
  manifest: BackupManifest;
  filename: string;
}> {
  const zip = new JSZip();
  const dataRoot = getDataRootDir();

  // 1. Collect disk files from DATA_DIR
  const diskFiles: Array<{ fullPath: string; relPath: string; size: number }> = [];
  for (const sec of EXPORTABLE_DISK_SECTIONS) {
    const secDir = resolveInsideDir(dataRoot, sec);
    if (secDir && fs.existsSync(secDir)) {
      walkDiskFiles(secDir, dataRoot, diskFiles);
    }
  }

  let totalBytes = 0;
  let mapsDiskCount = 0;
  let propsDiskCount = 0;
  let musicDiskCount = 0;
  let sfxDiskCount = 0;
  let effectsDiskCount = 0;
  let campaignsDiskCount = 0;

  for (const f of diskFiles) {
    try {
      const buf = fs.readFileSync(f.fullPath);
      const zipPath = `disk/${f.relPath}`;
      zip.file(zipPath, buf, { compression: 'DEFLATE', compressionOptions: { level: 3 } });
      totalBytes += buf.length;

      const kind = countExtensionCategory(zipPath);
      if (kind === 'maps') mapsDiskCount++;
      else if (kind === 'props') propsDiskCount++;
      else if (kind === 'music') musicDiskCount++;
      else if (kind === 'sfx') sfxDiskCount++;
      else if (kind === 'effects') effectsDiskCount++;
      else if (kind === 'campaigns') campaignsDiskCount++;
    } catch {
      // skip unreadable file
    }
  }

  // 2. Pack server authoritative snapshots cleanly in server/
  const serverSession = clientPayload.session || getSessionState();
  const serverVault = getVaultState();
  const mergedVaultItems =
    Array.isArray(serverVault.items) && serverVault.items.length > 0
      ? serverVault.items
      : clientPayload.vault?.items || [];
  const mergedVaultCategories = Array.from(
    new Set([...(serverVault.categories || []), ...(clientPayload.vault?.categories || [])])
  );
  const serverInitiative = getInitiativeState();

  zip.file('server/session.json', JSON.stringify(serverSession, null, 2));
  zip.file(
    'server/vault.json',
    JSON.stringify({ items: mergedVaultItems, categories: mergedVaultCategories }, null, 2)
  );
  zip.file('server/initiative.json', JSON.stringify(serverInitiative, null, 2));

  // 3. Pack client snapshot + IDB media files
  const idbEntries = Array.isArray(clientPayload.idbMediaEntries) ? clientPayload.idbMediaEntries : [];
  const idbIndex: Array<{ key: string; zipEntry: string; mimeType?: string }> = [];
  for (let i = 0; i < idbEntries.length; i++) {
    const entry = idbEntries[i];
    if (!entry?.key || !entry?.base64) continue;
    const safeKey = sanitizePathSegment(entry.key, `idb_${i}`);
    const bin = Buffer.from(entry.base64, 'base64');
    const zipEntry = `client/idb-media/${safeKey}.bin`;
    zip.file(zipEntry, bin, { compression: 'DEFLATE', compressionOptions: { level: 3 } });
    totalBytes += bin.length;
    idbIndex.push({ key: entry.key, zipEntry, mimeType: entry.mimeType });
  }

  const sanitizedClientSnapshot: BackupClientSnapshot = {
    ...clientPayload,
    idbMediaEntries: undefined, // stored separately as binaries in client/idb-media/
  };
  zip.file(
    'client/snapshot.json',
    JSON.stringify({ ...sanitizedClientSnapshot, idbIndex }, null, 2)
  );

  // 4. Build manifest
  const tabsCount = Array.isArray(serverSession?.tabs) ? serverSession.tabs.length : 1;
  const manifest: BackupManifest = {
    format: BACKUP_FORMAT,
    createdAt: Date.now(),
    appName: 'AetherMap VTT',
    stats: {
      tabsCount,
      mapsCount: Math.max(mapsDiskCount, Array.isArray(serverSession?.maps) ? serverSession.maps.length : 0),
      propsCount: propsDiskCount,
      tracksCount: musicDiskCount,
      sfxCount: sfxDiskCount,
      effectsCount: effectsDiskCount,
      vaultCount: mergedVaultItems.length,
      loreCount: Array.isArray(clientPayload.loreItems) ? clientPayload.loreItems.length : 0,
      campaignsCount: Math.max(
        campaignsDiskCount,
        (Array.isArray(clientPayload.campaigns) ? clientPayload.campaigns.length : 0) +
          (clientPayload.activeCampaign ? 1 : 0)
      ),
      diskFilesCount: diskFiles.length,
      idbMediaCount: idbIndex.length,
      totalBytes,
    },
  };

  zip.file('manifest.json', JSON.stringify(manifest, null, 2));

  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 3 },
  });

  const d = new Date();
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}_${String(d.getHours()).padStart(2, '0')}-${String(d.getMinutes()).padStart(2, '0')}`;
  const filename = `AetherMap_Backup_${stamp}.zip`;

  return { buffer, manifest, filename };
}

export async function inspectBackupZipBuffer(zipBuffer: Buffer): Promise<BackupInspectResult> {
  const zip = await JSZip.loadAsync(zipBuffer);
  const entryNames = Object.keys(zip.files);

  if (entryNames.length > MAX_ZIP_ENTRIES) {
    throw new Error(`Архив содержит слишком много файлов (${entryNames.length} > ${MAX_ZIP_ENTRIES})`);
  }

  let manifest: BackupManifest | undefined;
  const manifestFile = zip.file('manifest.json');
  if (manifestFile) {
    try {
      const raw = await manifestFile.async('string');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        manifest = parsed as BackupManifest;
      }
    } catch {
      // ignore invalid manifest JSON
    }
  }

  let totalBytes = 0;
  let diskFilesCount = 0;
  let mapsCount = 0;
  let propsCount = 0;
  let tracksCount = 0;
  let sfxCount = 0;
  let effectsCount = 0;
  let idbMediaCount = 0;

  for (const name of entryNames) {
    const entry = zip.files[name];
    if (entry.dir) continue;
    const uncompressedSize = Number((entry as any)._data?.uncompressedSize || 0);
    totalBytes += uncompressedSize;
    if (totalBytes > MAX_UNCOMPRESSED_BYTES) {
      throw new Error('Архив превышает лимит распакованного размера (2 GB)');
    }

    if (name.startsWith('disk/')) {
      diskFilesCount++;
      const cat = countExtensionCategory(name);
      if (cat === 'maps') mapsCount++;
      else if (cat === 'props') propsCount++;
      else if (cat === 'music') tracksCount++;
      else if (cat === 'sfx') sfxCount++;
      else if (cat === 'effects') effectsCount++;
    } else if (name.startsWith('client/idb-media/')) {
      idbMediaCount++;
    }
  }

  let tabsCount = manifest?.stats?.tabsCount || 0;
  let vaultCount = manifest?.stats?.vaultCount || 0;
  let loreCount = manifest?.stats?.loreCount || 0;
  let campaignsCount = manifest?.stats?.campaignsCount || 0;

  const sessionEntry = zip.file('server/session.json');
  if (sessionEntry && !tabsCount) {
    try {
      const parsed = JSON.parse(await sessionEntry.async('string'));
      tabsCount = Array.isArray(parsed?.tabs) ? parsed.tabs.length : 1;
    } catch {}
  }

  const vaultEntry = zip.file('server/vault.json');
  if (vaultEntry && !vaultCount) {
    try {
      const parsed = JSON.parse(await vaultEntry.async('string'));
      vaultCount = Array.isArray(parsed?.items) ? parsed.items.length : 0;
    } catch {}
  }

  const isFullBackup = Boolean(manifest?.format === BACKUP_FORMAT || zip.file('client/snapshot.json') || zip.file('server/session.json'));

  return {
    valid: true,
    format: manifest?.format || (isFullBackup ? BACKUP_FORMAT : 'raw-assets-zip'),
    createdAt: manifest?.createdAt || Date.now(),
    isFullBackup,
    manifest,
    stats: {
      tabsCount,
      mapsCount: manifest?.stats?.mapsCount ?? mapsCount,
      propsCount: manifest?.stats?.propsCount ?? propsCount,
      tracksCount: manifest?.stats?.tracksCount ?? tracksCount,
      sfxCount: manifest?.stats?.sfxCount ?? sfxCount,
      effectsCount: manifest?.stats?.effectsCount ?? effectsCount,
      vaultCount,
      loreCount,
      campaignsCount,
      diskFilesCount: manifest?.stats?.diskFilesCount ?? diskFilesCount,
      idbMediaCount: manifest?.stats?.idbMediaCount ?? idbMediaCount,
      totalBytes: manifest?.stats?.totalBytes || totalBytes,
    },
  };
}

function clearDirectoryContents(dirPath: string): void {
  if (!fs.existsSync(dirPath)) return;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    if (entry.name === 'Backups' || entry.name === 'ai-endpoint-config.json') continue;
    const target = path.join(dirPath, entry.name);
    fs.rmSync(target, { recursive: true, force: true });
  }
}

export async function importBackupZipBuffer(
  zipBuffer: Buffer,
  mode: 'merge' | 'replace'
): Promise<BackupImportResult> {
  const zip = await JSZip.loadAsync(zipBuffer);
  const entryNames = Object.keys(zip.files);

  if (entryNames.length > MAX_ZIP_ENTRIES) {
    throw new Error(`Слишком много файлов в архиве (${entryNames.length})`);
  }

  const dataRoot = getDataRootDir();

  // If replacing everything cleanly, clear exportable user sections (preserving README / Backups)
  if (mode === 'replace') {
    for (const sec of EXPORTABLE_DISK_SECTIONS) {
      const secDir = resolveInsideDir(dataRoot, sec);
      if (secDir && fs.existsSync(secDir)) {
        clearDirectoryContents(secDir);
      }
    }
  }

  let restoredDiskFiles = 0;
  let skippedDiskFiles = 0;
  let totalBytes = 0;

  for (const name of entryNames) {
    const entry = zip.files[name];
    if (entry.dir) continue;

    const uncompressedSize = Number((entry as any)._data?.uncompressedSize || 0);
    totalBytes += uncompressedSize;
    if (totalBytes > MAX_UNCOMPRESSED_BYTES) {
      throw new Error('Превышен лимит размера распаковываемых данных (2 GB)');
    }

    if (name.startsWith('disk/')) {
      const relInsideData = name.slice('disk/'.length);
      if (!relInsideData || relInsideData.includes('\0')) {
        skippedDiskFiles++;
        continue;
      }

      // Enforce top-level section whitelist & path confinement (Zip-Slip guard)
      const normalizedRel = relInsideData.replace(/\\/g, '/').replace(/^\/+/, '');
      const topSection = normalizedRel.split('/')[0];
      if (!EXPORTABLE_DISK_SECTIONS.includes(topSection as any)) {
        skippedDiskFiles++;
        continue;
      }

      const targetPath = resolveFileInsideDir(dataRoot, normalizedRel);
      if (!targetPath) {
        skippedDiskFiles++;
        continue;
      }

      if (mode === 'merge' && fs.existsSync(targetPath)) {
        // In merge mode, preserve existing disk files without clobbering
        skippedDiskFiles++;
        continue;
      }

      const buf = await entry.async('nodebuffer');
      const dir = path.dirname(targetPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(targetPath, buf);
      restoredDiskFiles++;
    }
  }

  // Restore server/session.json
  let nextSession = getSessionState();
  const sessionEntry = zip.file('server/session.json');
  if (sessionEntry) {
    try {
      const parsed = JSON.parse(await sessionEntry.async('string'));
      if (parsed && typeof parsed === 'object') {
        nextSession = mode === 'replace' ? replaceSessionState(parsed) : mergeSessionState(parsed);
      }
    } catch (err) {
      console.warn('[BackupImport] Failed to restore server/session.json:', err);
    }
  }

  // Restore server/vault.json
  let nextVault = getVaultState();
  const vaultEntry = zip.file('server/vault.json');
  if (vaultEntry) {
    try {
      const parsed = JSON.parse(await vaultEntry.async('string'));
      if (parsed && typeof parsed === 'object') {
        const incomingItems = Array.isArray(parsed.items) ? parsed.items : [];
        const incomingCats = Array.isArray(parsed.categories) ? parsed.categories : [];
        if (mode === 'replace') {
          nextVault = saveVaultState({ items: incomingItems, categories: incomingCats });
        } else {
          const existingIds = new Set(nextVault.items.map((i: any) => i.id));
          const mergedItems = [
            ...nextVault.items,
            ...incomingItems.filter((i: any) => i && i.id && !existingIds.has(i.id)),
          ];
          const mergedCats = Array.from(new Set([...nextVault.categories, ...incomingCats]));
          nextVault = saveVaultState({ items: mergedItems, categories: mergedCats });
        }
      }
    } catch (err) {
      console.warn('[BackupImport] Failed to restore server/vault.json:', err);
    }
  }

  // Restore server/initiative.json
  let nextInitiative = getInitiativeState();
  const initEntry = zip.file('server/initiative.json');
  if (initEntry) {
    try {
      const parsed = JSON.parse(await initEntry.async('string'));
      if (parsed && typeof parsed === 'object') {
        nextInitiative = mode === 'replace' ? replaceInitiativeState(parsed) : mergeInitiativeState(parsed);
      }
    } catch (err) {
      console.warn('[BackupImport] Failed to restore server/initiative.json:', err);
    }
  }

  // Read client snapshot + idb-media blobs
  let clientSnapshot: BackupClientSnapshot | null = null;
  const clientEntry = zip.file('client/snapshot.json');
  if (clientEntry) {
    try {
      const parsed = JSON.parse(await clientEntry.async('string'));
      if (parsed && typeof parsed === 'object') {
        const idbIndex: Array<{ key: string; zipEntry: string; mimeType?: string }> = Array.isArray(
          parsed.idbIndex
        )
          ? parsed.idbIndex
          : [];
        const idbMediaEntries: Array<{ key: string; base64: string; mimeType?: string }> = [];
        for (const item of idbIndex) {
          if (!item?.key || !item?.zipEntry || !item.zipEntry.startsWith('client/idb-media/')) continue;
          const fileEntry = zip.file(item.zipEntry);
          if (!fileEntry) continue;
          const buf = await fileEntry.async('nodebuffer');
          idbMediaEntries.push({
            key: item.key,
            base64: buf.toString('base64'),
            mimeType: item.mimeType,
          });
        }
        clientSnapshot = {
          ...parsed,
          idbMediaEntries,
        };
      }
    } catch (err) {
      console.warn('[BackupImport] Failed to read client/snapshot.json:', err);
    }
  }

  // Force asset scan & notify connected clients
  try {
    assetDirectoryEngine.scanDisk(true);
    broadcastWsEvent({
      type: 'INIT_STATE',
      session: nextSession,
      initiative: nextInitiative,
      timestamp: Date.now(),
    });
    broadcastWsEvent({
      type: 'VAULT_UPDATED',
      timestamp: Date.now(),
    });
    broadcastWsEvent({
      type: 'ASSETS_UPDATED',
      section: 'all',
      timestamp: Date.now(),
    });
  } catch (err) {
    console.warn('[BackupImport] Post-import broadcast failed:', err);
  }

  return {
    success: true,
    mode,
    restoredDiskFiles,
    skippedDiskFiles,
    clientSnapshot,
    session: nextSession,
    vault: { items: nextVault.items, categories: nextVault.categories },
    initiative: nextInitiative,
  };
}
