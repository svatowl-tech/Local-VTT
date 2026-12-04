import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { systemDirectoryEngine } from './systemDirectoryEngine';
import { taggingEngine } from './taggingEngine';
import { CATEGORY_DEFINITIONS } from './regexTagDictionary';
import {
  getDataRootDir,
  resolveInsideDir,
  resolveFileInsideDir,
  sanitizeFileName,
  sanitizePathSegment,
  writeJsonAtomic,
} from './dataDirConfig';

export interface DiskAssetMap {
  id: string;
  name: string;
  type: 'image' | 'video';
  url: string;
  thumbnailUrl: string;
  category: string;
  layer: 'background' | 'props' | 'overhead';
  format: string;
  fileSize: number;
  width: number;
  height: number;
  aspectRatio: number;
  mtime: number;
  relativePath: string;
  tags?: string[];
}

export interface DiskAssetProp {
  id: string;
  name: string;
  category: string;
  categoryLabel: string;
  icon: string;
  url: string;
  defaultWidth: number;
  defaultHeight: number;
  gridCells: string;
  layer: 'props' | 'overhead' | 'background';
  format: string;
  fileSize: number;
  mtime: number;
  relativePath: string;
  tags?: string[];
}

export interface DiskAssetTrack {
  id: string;
  title: string;
  artist?: string;
  url: string;
  playlistName: string;
  format: string;
  fileSize: number;
  mtime: number;
  relativePath: string;
  tags?: string[];
}

export interface DiskAssetPlaylist {
  id: string;
  name: string;
  category: 'background' | 'combat' | 'alarm' | 'dungeon' | 'magic' | 'custom';
  icon: string;
  tracks: DiskAssetTrack[];
  tags?: string[];
}

export interface DiskAssetSFX {
  id: string;
  name: string;
  bank: string;
  icon: string;
  url: string;
  format: string;
  fileSize: number;
  mtime: number;
  relativePath: string;
  tags?: string[];
}

export interface DiskAssetEffect {
  id: string;
  name: string;
  category: string;
  url: string;
  type: 'fire' | 'water' | 'smoke' | 'lightning' | 'portal' | 'custom';
  format: string;
  fileSize: number;
  mtime: number;
  relativePath: string;
  tags?: string[];
}

export interface DiskScanResult {
  rootPath: string;
  revision: string;
  timestamp: number;
  maps: DiskAssetMap[];
  mapCategories: string[];
  props: DiskAssetProp[];
  propCategories: string[];
  playlists: DiskAssetPlaylist[];
  sfx: DiskAssetSFX[];
  sfxBanks: string[];
  effects: DiskAssetEffect[];
  savedSessions: Array<{ filename: string; size: number; mtime: number }>;
  systemsCount?: number;
  systemFilesCount?: number;
  tagSummary?: {
    totalTags: number;
    totalAssets: number;
    categories: Record<string, Array<{ tag: string; count: number }>>;
  };
  stats: {
    totalFiles: number;
    mapsCount: number;
    propsCount: number;
    tracksCount: number;
    playlistsCount: number;
    sfxCount: number;
    effectsCount: number;
    systemsCount?: number;
  };
}

// Canonical Asset Directories Structure
const DEFAULT_ASSETS_DIR_NAME = 'assets';

export function autoTagResource(
  name: string,
  category?: string,
  section: string = 'maps',
  fullDiskPath?: string,
  contentText?: string
): string[] {
  const result = taggingEngine.autoTag(name, category || '', section, fullDiskPath, contentText);
  return result.tags;
}

const SUBDIRECTORIES = {
  maps: ['Dungeons', 'Cities', 'Wilderness', 'Battlemaps', 'Taverns', 'Villages', 'Houses', 'Bosses', 'Castles', 'Caves', 'SciFi', 'Generated'],
  props: ['Tokens', 'Furniture', 'Decorations', 'Monsters', 'NPCs', 'Loot', 'Buildings', 'Vehicles', 'Effects'],
  music: ['Combat', 'Tavern', 'Exploration', 'Boss', 'Dungeon', 'Ambient', 'Peaceful', 'Suspense', 'Epic'],
  sfx: ['Combat', 'Magic', 'Monsters', 'Environment', 'Traps', 'Game', 'Spells', 'UI', 'Weather'],
  effects: ['Fire', 'Water', 'Portals', 'Lightning', 'Weather', 'Spells', 'Smoke', 'Magic_Runes'],
  systems: ['D&D_5e', 'Pathfinder_2e', 'Cyberpunk_RED', 'GURPS_4e', 'Call_of_Cthulhu', 'Generic_Rules'],
  lore: ['Faerun_DND5e', 'Cyberpunk_RED', 'Call_of_Cthulhu', 'Eberron_DND5e', 'GURPS_4e', 'Generic_Worlds'],
  data: ['Sessions', 'Presets', 'Layers', 'Backups'],
};

const SYSTEM_NESTED_SUBFOLDERS: Record<string, string[]> = {
  'D&D_5e': ['Monsters', 'Spells', 'Items', 'Classes', 'Races', 'Rules', 'Feats', 'Backgrounds'],
  'Pathfinder_2e': ['Monsters', 'Spells', 'Items', 'Classes', 'Ancestries', 'Feats', 'Rules'],
  'Cyberpunk_RED': ['Roles', 'Cyberware', 'Weapons', 'Gear', 'Netrunning', 'NPCs', 'Rules'],
  'Call_of_Cthulhu': ['Investigators', 'Monsters', 'Spells', 'Tomes', 'Occupations', 'Rules', 'Sanity'],
  'GURPS_4e': ['Advantages', 'Disadvantages', 'Skills', 'Equipment', 'Spells', 'Rules'],
  'Generic_Rules': ['Rules', 'Tables', 'Homebrew'],
};

const LORE_NESTED_SUBFOLDERS: Record<string, string[]> = {
  'Faerun_DND5e': ['Factions', 'NPCs', 'Locations', 'History', 'Chronicles', 'Deities', 'Articles'],
  'Eberron_DND5e': ['Dragonmarked_Houses', 'Nations', 'Factions', 'NPCs', 'Locations', 'History', 'Articles'],
  'Cyberpunk_RED': ['Corporations', 'Gangs', 'Fixers_and_Edgerunners', 'Districts', 'History', 'Articles'],
  'Call_of_Cthulhu': ['Cults', 'Entities', 'Artifacts', 'Locations', 'Investigators', 'Articles'],
  'GURPS_4e': ['Infinite_Worlds', 'Timelines', 'Patrol_Factions', 'NPCs', 'Locations', 'Articles'],
  'Generic_Worlds': ['Factions', 'NPCs', 'Locations', 'History', 'Chronicles', 'Articles'],
};

function fastHash(str: string): string {
  let hash = 5381;
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 33) ^ str.charCodeAt(i);
  }
  return (hash >>> 0).toString(16);
}

export class AssetDirectoryEngine {
  private assetsRoot: string;
  private cachedScan: DiskScanResult | null = null;
  private lastRevision: string = '';
  private isScanning: boolean = false;

  constructor(customPath?: string) {
    this.assetsRoot = customPath ? path.resolve(customPath) : getDataRootDir();

    this.ensureCanonicalStructure();
  }

  public getRootPath(): string {
    return this.assetsRoot;
  }

  /**
   * Initializes canonical folders on disk if they don't exist
   */
  public ensureCanonicalStructure(): void {
    try {
      if (!fs.existsSync(this.assetsRoot)) {
        fs.mkdirSync(this.assetsRoot, { recursive: true });
      }

      for (const [section, subs] of Object.entries(SUBDIRECTORIES)) {
        const sectionDir = path.join(this.assetsRoot, section);
        if (!fs.existsSync(sectionDir)) {
          fs.mkdirSync(sectionDir, { recursive: true });
        }

        for (const sub of subs) {
          const subDir = path.join(sectionDir, sub);
          if (!fs.existsSync(subDir)) {
            fs.mkdirSync(subDir, { recursive: true });
          }

          // Create nested subfolders for systems
          if (section === 'systems' && SYSTEM_NESTED_SUBFOLDERS[sub]) {
            for (const nested of SYSTEM_NESTED_SUBFOLDERS[sub]) {
              const nestedDir = path.join(subDir, nested);
              if (!fs.existsSync(nestedDir)) {
                fs.mkdirSync(nestedDir, { recursive: true });
              }
            }
            const sysReadmePath = path.join(subDir, 'README.txt');
            if (!fs.existsSync(sysReadmePath)) {
              fs.writeFileSync(
                sysReadmePath,
                `=== ПРАВИЛА И СПРАВОЧНИКИ: ${sub} ===\nКатегории:\n- Monsters: бестиарий, монстры и NPC\n- Spells: заклинания и способности\n- Items: экипировка, оружие и артефакты\n- Classes/Roles: классы и архетипы\n- Races/Ancestries: расы и происхождения\n- Rules: правила, таблицы и механики\n\nПомещайте сюда файлы .json, .md, .txt, .pdf или импортируйте через Универсальный Парсер.`,
                'utf8'
              );
            }
          }

          // Create nested subfolders for lore
          if (section === 'lore' && LORE_NESTED_SUBFOLDERS[sub]) {
            for (const nested of LORE_NESTED_SUBFOLDERS[sub]) {
              const nestedDir = path.join(subDir, nested);
              if (!fs.existsSync(nestedDir)) {
                fs.mkdirSync(nestedDir, { recursive: true });
              }
            }
            const loreReadmePath = path.join(subDir, 'README.txt');
            if (!fs.existsSync(loreReadmePath)) {
              fs.writeFileSync(
                loreReadmePath,
                `=== ЛОР И ЭНЦИКЛОПЕДИЯ СЕТТИНГА: ${sub} ===\nКатегории:\n- Factions / Corporations / Cults: фракции, гильдии, культы\n- NPCs / Fixers / Entities: ключевые персонажи и сущности\n- Locations / Districts / Regions: города, регионы, достопримечательности\n- History / Chronicles: хроники, таймлайны и события\n- Articles / Deities: статьи и божества\n\nПомещайте сюда файлы статей (.json, .md, .txt) или импортируйте книги через Универсальный Парсер.`,
                'utf8'
              );
            }
          }
        }

        // README info file
        const readmePath = path.join(sectionDir, 'README.txt');
        if (!fs.existsSync(readmePath)) {
          fs.writeFileSync(readmePath, this.getSectionReadme(section), 'utf8');
        }
      }
    } catch (err) {
      console.warn('Could not initialize canonical asset directories:', err);
    }
  }

  private getSectionReadme(section: string): string {
    switch (section) {
      case 'maps':
        return '=== AETHERMAP КАРТЫ ===\nПомещайте сюда файлы карт (.jpg, .png, .webp, .mp4, .webm).\nПодпапки (Dungeons, Cities, Wilderness, Battlemaps, Taverns, Bosses, Castles, Caves, SciFi) автоматически станут категориями карт в библиотеке.';
      case 'props':
        return '=== AETHERMAP ОБЪЕКТЫ И ТОКЕНЫ ===\nПомещайте сюда токены, мебель, крыши, ловушки и декорации (.png, .webp, .svg).\nПодпапки (Tokens, Furniture, Decorations, Monsters, NPCs, Loot, Buildings, Vehicles, Effects) станут категориями в каталоге объектов.';
      case 'music':
        return '=== AETHERMAP МУЗЫКА И САУНДТРЕКИ ===\nПомещайте сюда фоновую музыку (.mp3, .ogg, .wav, .m4a, .flac).\nКаждая подпапка (Combat, Tavern, Exploration, Boss, Dungeon, Ambient, Peaceful, Suspense, Epic) автоматически станет плейлистом в плеере.';
      case 'sfx':
        return '=== AETHERMAP ЗВУКОВЫЕ ЭФФЕКТЫ (SFX) ===\nПомещайте сюда звуки (.mp3, .wav, .ogg).\nПодпапки (Combat, Magic, Monsters, Environment, Traps, Game, Spells, UI, Weather) станут банками на звуковой панели (SFX Soundboard).';
      case 'effects':
        return '=== AETHERMAP АНИМИРОВАННЫЕ ЭФФЕКТЫ (VFX) ===\nПомещайте сюда анимированные видео-эффекты и спецэффекты (.webm с прозрачностью, .mp4, .gif).\nПодпапки (Fire, Water, Portals, Lightning, Weather, Spells, Smoke, Magic_Runes) используются для наложения на стол.';
      case 'systems':
        return '=== AETHERMAP РОЛЕВЫЕ СИСТЕМЫ И ПРАВИЛА (TTRPG SYSTEMS) ===\nПомещайте сюда папки систем с файлами монстров, заклинаний, рас, классов, предметов и правил (D&D_5e, Pathfinder_2e, Cyberpunk_RED, GURPS_4e, Call_of_Cthulhu, Generic_Rules).\nКаждая система содержит подпапки Monsters, Spells, Items, Classes, Rules и др.';
      case 'lore':
        return '=== AETHERMAP ЛОР И ЭНЦИКЛОПЕДИЯ ВСЕЛЕННЫХ (WORLD LORE) ===\nПомещайте сюда статьи энциклопедии, книги, фракции, НИП и хроники по вселенным (Faerun_DND5e, Eberron_DND5e, Cyberpunk_RED, Call_of_Cthulhu, GURPS_4e, Generic_Worlds).\nКаждый мир содержит подпапки Factions, NPCs, Locations, History, Articles.';
      case 'data':
        return '=== AETHERMAP СОХРАНЕНИЯ И ПРЕСЕТЫ ===\nЗдесь хранятся файлы резервных копий сессий (.json), пресеты стола и бэкапы (Sessions, Presets, Layers, Backups).';
      default:
        return 'AetherMap Asset Folder';
    }
  }

  /**
   * Scans the disk folder and extracts all maps, props, tracks, sfx, and effects
   */
  public scanDisk(forceRescan: boolean = false): DiskScanResult {
    if (!forceRescan && this.cachedScan && Date.now() - this.cachedScan.timestamp < 5000) {
      return this.cachedScan;
    }

    if (this.isScanning && this.cachedScan) {
      return this.cachedScan;
    }

    this.isScanning = true;
    try {
      this.ensureCanonicalStructure();

      const maps: DiskAssetMap[] = [];
      const mapCategoriesSet = new Set<string>();
      const props: DiskAssetProp[] = [];
      const propCategoriesSet = new Set<string>();
      const playlistsMap = new Map<string, DiskAssetTrack[]>();
      const sfx: DiskAssetSFX[] = [];
      const sfxBanksSet = new Set<string>();
      const effects: DiskAssetEffect[] = [];
      const savedSessions: Array<{ filename: string; size: number; mtime: number }> = [];

      // 0. Reset Inverted Index before scan
      taggingEngine.clearIndex();

      let totalMtimeSum = 0;
      let totalFilesCount = 0;

      // 1. Scan Maps (including empty category directories created on disk)
      const mapsRoot = path.join(this.assetsRoot, 'maps');
      if (fs.existsSync(mapsRoot)) {
        try {
          const topDirs = fs.readdirSync(mapsRoot, { withFileTypes: true });
          for (const d of topDirs) {
            if (d.isDirectory() && !d.name.startsWith('.')) {
              mapCategoriesSet.add(d.name);
            }
          }
        } catch {}

        this.scanDirectoryRecursive(mapsRoot, (fullPath, relPath, stat) => {
          const ext = path.extname(fullPath).toLowerCase();
          const isImage = ['.png', '.jpg', '.jpeg', '.webp', '.svg', '.gif'].includes(ext);
          const isVideo = ['.mp4', '.webm', '.m4v', '.mov'].includes(ext);

          if ((isImage || isVideo) && !path.basename(fullPath).startsWith('.')) {
            totalFilesCount++;
            totalMtimeSum += stat.mtimeMs;
            const category = path.dirname(relPath) === '.' ? 'Общие карты' : path.dirname(relPath).split(path.sep)[0];
            mapCategoriesSet.add(category);

            const fileName = path.basename(fullPath, ext);
            const cleanRelPath = relPath.replace(/\\/g, '/');
            const fileUrl = `/api/assets/file/maps/${encodeURIComponent(cleanRelPath)}`;
            const mapId = `disk-map-${crypto.createHash('md5').update(cleanRelPath).digest('hex').substring(0, 10)}`;

            const tagResult = taggingEngine.autoTag(fileName, cleanRelPath, 'maps', fullPath);

            const mapItem: DiskAssetMap = {
              id: mapId,
              name: fileName,
              type: isVideo ? 'video' : 'image',
              url: fileUrl,
              thumbnailUrl: fileUrl,
              category,
              layer: 'background',
              format: ext.replace('.', ''),
              fileSize: stat.size,
              width: 1920,
              height: 1080,
              aspectRatio: 1.77,
              mtime: stat.mtimeMs,
              relativePath: cleanRelPath,
              tags: tagResult.tags,
            };

            maps.push(mapItem);

            taggingEngine.indexAsset({
              id: mapId,
              name: fileName,
              category,
              primaryCategory: 'maps',
              section: 'maps',
              url: fileUrl,
              path: cleanRelPath,
              tags: tagResult.tags,
              metadata: tagResult.metadata,
              fileSize: stat.size,
              lastModified: stat.mtimeMs,
            });
          }
        });
      }

      // 2. Scan Props (Tokens, Furniture, Decor)
      const propsRoot = path.join(this.assetsRoot, 'props');
      if (fs.existsSync(propsRoot)) {
        this.scanDirectoryRecursive(propsRoot, (fullPath, relPath, stat) => {
          const ext = path.extname(fullPath).toLowerCase();
          const isImage = ['.png', '.jpg', '.jpeg', '.webp', '.svg'].includes(ext);

          if (isImage && !path.basename(fullPath).startsWith('.')) {
            totalFilesCount++;
            totalMtimeSum += stat.mtimeMs;
            const category = path.dirname(relPath) === '.' ? 'custom' : path.dirname(relPath).split(path.sep)[0];
            propCategoriesSet.add(category);

            const fileName = path.basename(fullPath, ext);
            const cleanRelPath = relPath.replace(/\\/g, '/');
            const fileUrl = `/api/assets/file/props/${encodeURIComponent(cleanRelPath)}`;
            const propId = `disk-prop-${crypto.createHash('md5').update(cleanRelPath).digest('hex').substring(0, 10)}`;

            const tagResult = taggingEngine.autoTag(fileName, cleanRelPath, 'props', fullPath);

            const propItem: DiskAssetProp = {
              id: propId,
              name: fileName,
              category: category.toLowerCase(),
              categoryLabel: category,
              icon: this.getPropCategoryIcon(category),
              url: fileUrl,
              defaultWidth: 100,
              defaultHeight: 100,
              gridCells: '1x1',
              layer: 'props',
              format: ext.replace('.', ''),
              fileSize: stat.size,
              mtime: stat.mtimeMs,
              relativePath: cleanRelPath,
              tags: tagResult.tags,
            };

            props.push(propItem);

            taggingEngine.indexAsset({
              id: propId,
              name: fileName,
              category,
              primaryCategory: tagResult.primaryCategory,
              section: 'props',
              url: fileUrl,
              path: cleanRelPath,
              tags: tagResult.tags,
              metadata: tagResult.metadata,
              fileSize: stat.size,
              lastModified: stat.mtimeMs,
            });
          }
        });
      }

      // 3. Scan Music
      const musicRoot = path.join(this.assetsRoot, 'music');
      if (fs.existsSync(musicRoot)) {
        this.scanDirectoryRecursive(musicRoot, (fullPath, relPath, stat) => {
          const ext = path.extname(fullPath).toLowerCase();
          const isAudio = ['.mp3', '.ogg', '.wav', '.m4a', '.flac', '.aac'].includes(ext);

          if (isAudio && !path.basename(fullPath).startsWith('.')) {
            totalFilesCount++;
            totalMtimeSum += stat.mtimeMs;
            const playlistName = path.dirname(relPath) === '.' ? 'Основной плейлист' : path.dirname(relPath).split(path.sep)[0];
            const fileName = path.basename(fullPath, ext);
            const cleanRelPath = relPath.replace(/\\/g, '/');
            const fileUrl = `/api/assets/file/music/${encodeURIComponent(cleanRelPath)}`;
            const trackId = `disk-track-${crypto.createHash('md5').update(cleanRelPath).digest('hex').substring(0, 10)}`;

            const tagResult = taggingEngine.autoTag(fileName, cleanRelPath, 'music', fullPath);

            const track: DiskAssetTrack = {
              id: trackId,
              title: fileName,
              url: fileUrl,
              playlistName,
              format: ext.replace('.', ''),
              fileSize: stat.size,
              mtime: stat.mtimeMs,
              relativePath: cleanRelPath,
              tags: tagResult.tags,
            };

            if (!playlistsMap.has(playlistName)) {
              playlistsMap.set(playlistName, []);
            }
            playlistsMap.get(playlistName)!.push(track);

            taggingEngine.indexAsset({
              id: trackId,
              name: fileName,
              category: playlistName,
              primaryCategory: 'music',
              section: 'music',
              url: fileUrl,
              path: cleanRelPath,
              tags: tagResult.tags,
              metadata: tagResult.metadata,
              fileSize: stat.size,
              lastModified: stat.mtimeMs,
            });
          }
        });
      }

      // 4. Scan SFX
      const sfxRoot = path.join(this.assetsRoot, 'sfx');
      if (fs.existsSync(sfxRoot)) {
        this.scanDirectoryRecursive(sfxRoot, (fullPath, relPath, stat) => {
          const ext = path.extname(fullPath).toLowerCase();
          const isAudio = ['.mp3', '.ogg', '.wav', '.m4a', '.flac'].includes(ext);

          if (isAudio && !path.basename(fullPath).startsWith('.')) {
            totalFilesCount++;
            totalMtimeSum += stat.mtimeMs;
            const bank = path.dirname(relPath) === '.' ? 'Общие звуки' : path.dirname(relPath).split(path.sep)[0];
            sfxBanksSet.add(bank);

            const fileName = path.basename(fullPath, ext);
            const cleanRelPath = relPath.replace(/\\/g, '/');
            const fileUrl = `/api/assets/file/sfx/${encodeURIComponent(cleanRelPath)}`;
            const sfxId = `disk-sfx-${crypto.createHash('md5').update(cleanRelPath).digest('hex').substring(0, 10)}`;

            const tagResult = taggingEngine.autoTag(fileName, cleanRelPath, 'sfx', fullPath);

            sfx.push({
              id: sfxId,
              name: fileName,
              bank,
              icon: this.getSfxIcon(fileName, bank),
              url: fileUrl,
              format: ext.replace('.', ''),
              fileSize: stat.size,
              mtime: stat.mtimeMs,
              relativePath: cleanRelPath,
              tags: tagResult.tags,
            });

            taggingEngine.indexAsset({
              id: sfxId,
              name: fileName,
              category: bank,
              primaryCategory: 'other',
              section: 'sfx',
              url: fileUrl,
              path: cleanRelPath,
              tags: tagResult.tags,
              metadata: tagResult.metadata,
              fileSize: stat.size,
              lastModified: stat.mtimeMs,
            });
          }
        });
      }

      // 5. Scan Effects (VFX)
      const effectsRoot = path.join(this.assetsRoot, 'effects');
      if (fs.existsSync(effectsRoot)) {
        this.scanDirectoryRecursive(effectsRoot, (fullPath, relPath, stat) => {
          const ext = path.extname(fullPath).toLowerCase();
          const isMedia = ['.mp4', '.webm', '.gif', '.png', '.webp'].includes(ext);

          if (isMedia && !path.basename(fullPath).startsWith('.')) {
            totalFilesCount++;
            totalMtimeSum += stat.mtimeMs;
            const category = path.dirname(relPath) === '.' ? 'Custom' : path.dirname(relPath).split(path.sep)[0];
            const fileName = path.basename(fullPath, ext);
            const cleanRelPath = relPath.replace(/\\/g, '/');
            const fileUrl = `/api/assets/file/effects/${encodeURIComponent(cleanRelPath)}`;
            const effectId = `disk-effect-${crypto.createHash('md5').update(cleanRelPath).digest('hex').substring(0, 10)}`;

            let vfxType: 'fire' | 'water' | 'smoke' | 'lightning' | 'portal' | 'custom' = 'custom';
            const lower = (fileName + ' ' + category).toLowerCase();
            if (lower.includes('fire') || lower.includes('огонь') || lower.includes('пламя')) vfxType = 'fire';
            else if (lower.includes('water') || lower.includes('вода') || lower.includes('волна')) vfxType = 'water';
            else if (lower.includes('smoke') || lower.includes('дым') || lower.includes('туман')) vfxType = 'smoke';
            else if (lower.includes('light') || lower.includes('молни')) vfxType = 'lightning';
            else if (lower.includes('portal') || lower.includes('портал')) vfxType = 'portal';

            const tagResult = taggingEngine.autoTag(fileName, cleanRelPath, 'effects', fullPath);

            effects.push({
              id: effectId,
              name: fileName,
              category,
              url: fileUrl,
              type: vfxType,
              format: ext.replace('.', ''),
              fileSize: stat.size,
              mtime: stat.mtimeMs,
              relativePath: cleanRelPath,
              tags: tagResult.tags,
            });

            taggingEngine.indexAsset({
              id: effectId,
              name: fileName,
              category,
              primaryCategory: 'other',
              section: 'effects',
              url: fileUrl,
              path: cleanRelPath,
              tags: tagResult.tags,
              metadata: tagResult.metadata,
              fileSize: stat.size,
              lastModified: stat.mtimeMs,
            });
          }
        });
      }

      // 6. Scan Data Sessions
      const dataSessionsRoot = path.join(this.assetsRoot, 'data', 'Sessions');
      if (fs.existsSync(dataSessionsRoot)) {
        this.scanDirectoryRecursive(dataSessionsRoot, (fullPath, relPath, stat) => {
          if (fullPath.endsWith('.json') && !path.basename(fullPath).startsWith('.')) {
            savedSessions.push({
              filename: path.basename(fullPath),
              size: stat.size,
              mtime: stat.mtimeMs,
            });
          }
        });
      }

      // Convert Playlists Map to Array
      const playlists: DiskAssetPlaylist[] = [];
      playlistsMap.forEach((tracks, name) => {
        let cat: 'background' | 'combat' | 'alarm' | 'dungeon' | 'magic' | 'custom' = 'custom';
        const lower = name.toLowerCase();
        if (lower.includes('combat') || lower.includes('битва') || lower.includes('бой')) cat = 'combat';
        else if (lower.includes('tavern') || lower.includes('таверна')) cat = 'background';
        else if (lower.includes('dungeon') || lower.includes('подземелье')) cat = 'dungeon';
        else if (lower.includes('magic') || lower.includes('магия')) cat = 'magic';
        else if (lower.includes('boss') || lower.includes('босс')) cat = 'alarm';

        playlists.push({
          id: `disk-pl-${crypto.createHash('md5').update(name).digest('hex').substring(0, 10)}`,
          name,
          category: cat,
          icon: this.getPlaylistIcon(name),
          tracks,
          tags: autoTagResource(name),
        });
      });

      // 7. Systems Summary Scan
      const systemsScan = systemDirectoryEngine.scanSystems();

      // Calculate Revision Hash
      const revision = crypto
        .createHash('sha256')
        .update(`${totalFilesCount}-${totalMtimeSum}-${maps.length}-${props.length}-${playlists.length}-${sfx.length}-${systemsScan.totalSystemFilesCount}`)
        .digest('hex')
        .substring(0, 16);

      this.lastRevision = revision;

      const result: DiskScanResult = {
        rootPath: this.assetsRoot,
        revision,
        timestamp: Date.now(),
        maps,
        mapCategories: Array.from(mapCategoriesSet),
        props,
        propCategories: Array.from(propCategoriesSet),
        playlists,
        sfx,
        sfxBanks: Array.from(sfxBanksSet),
        effects,
        savedSessions: savedSessions.sort((a, b) => b.mtime - a.mtime),
        systemsCount: systemsScan.totalSystemsCount,
        systemFilesCount: systemsScan.totalSystemFilesCount,
        tagSummary: taggingEngine.getTagSummary(),
        stats: {
          totalFiles: totalFilesCount + systemsScan.totalSystemFilesCount,
          mapsCount: maps.length,
          propsCount: props.length,
          tracksCount: Array.from(playlistsMap.values()).reduce((acc, t) => acc + t.length, 0),
          playlistsCount: playlists.length,
          sfxCount: sfx.length,
          effectsCount: effects.length,
          systemsCount: systemsScan.totalSystemsCount,
        },
      };

      this.cachedScan = result;
      return result;
    } finally {
      this.isScanning = false;
    }
  }

  public getRevision(): string {
    return this.lastRevision;
  }

  /**
   * Resolves safe local file path preventing Directory Traversal attacks
   */
  public resolveSafeFilePath(section: string, relativePath: string): string | null {
    const safeSection = sanitizePathSegment(section, '');
    if (!safeSection) return null;
    const expectedBase = path.resolve(this.assetsRoot, safeSection);
    const resolvedPath = resolveFileInsideDir(expectedBase, relativePath);
    if (!resolvedPath || !fs.existsSync(resolvedPath)) {
      return null;
    }
    try {
      if (!fs.statSync(resolvedPath).isFile()) {
        return null;
      }
    } catch {
      return null;
    }

    return resolvedPath;
  }

  /**
   * Saves an uploaded media file directly into `<DATA_DIR>/<section>/<category>/<filename>`
   * and returns a persistent `/api/assets/file/...` URL accessible across all devices.
   */
  public saveUploadedAsset(
    section: 'maps' | 'props' | 'music' | 'sfx' | 'effects' | 'data',
    category: string,
    originalFilename: string,
    buffer: Buffer
  ): { filePath: string; relativePath: string; url: string; category: string; filename: string } {
    this.ensureCanonicalStructure();
    const safeSection = sanitizePathSegment(section, 'maps');
    const cleanCat = sanitizePathSegment(
      category && category !== 'Без категории' ? category : safeSection === 'data' ? 'Uploads' : 'Custom',
      'Custom'
    );
    const { base, ext } = sanitizeFileName(originalFilename, 'asset');
    const safeExt = ext || '.bin';
    const uniqueName = `${base}_${Date.now().toString(36)}${safeExt}`;

    const targetDir = path.join(this.assetsRoot, safeSection, cleanCat);
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }

    const filePath = resolveFileInsideDir(targetDir, uniqueName);
    if (!filePath) {
      throw new Error('Rejected unsafe upload target path');
    }

    fs.writeFileSync(filePath, buffer);

    const relFromSection = path.relative(path.join(this.assetsRoot, safeSection), filePath).replace(/\\/g, '/');
    const url = `/api/assets/file/${safeSection}/${encodeURIComponent(relFromSection)}`;

    // Invalidate scan cache so the uploaded asset is immediately discoverable
    this.cachedScan = null;

    return {
      filePath,
      relativePath: relFromSection,
      url,
      category: cleanCat,
      filename: uniqueName,
    };
  }

  /**
   * Saves an uploaded file preserving nested subfolder hierarchy (e.g. from a folder upload or ZIP pack),
   * deduplicates identical files so re-uploading a library doesn't create duplicates, and returns asset metadata.
   */
  public saveAssetWithSubpath(
    section: 'maps' | 'props' | 'music' | 'sfx' | 'effects' | 'data',
    relativeSubpath: string,
    buffer: Buffer,
    options?: { defaultCategory?: string; deduplicate?: boolean; preserveExactName?: boolean }
  ): {
    id: string;
    filePath: string;
    relativePath: string;
    url: string;
    category: string;
    filename: string;
    skippedDuplicate: boolean;
    fileSize: number;
    format: string;
    type: 'image' | 'video';
  } {
    this.ensureCanonicalStructure();
    const safeSection = sanitizePathSegment(section, 'maps') as
      | 'maps'
      | 'props'
      | 'music'
      | 'sfx'
      | 'effects'
      | 'data';
    const sectionRoot = path.join(this.assetsRoot, safeSection);
    if (!fs.existsSync(sectionRoot)) {
      fs.mkdirSync(sectionRoot, { recursive: true });
    }

    const rawParts = String(relativeSubpath || '')
      .replace(/\\/g, '/')
      .split('/')
      .map((s) => s.trim())
      .filter((s) => s && s !== '.' && s !== '..');

    // Strip redundant leading root folder prefixes like "assets/maps/..." or "<section>/..."
    if (rawParts.length > 1 && ['assets', 'data_root', 'aethermap'].includes(rawParts[0].toLowerCase())) {
      rawParts.shift();
    }
    if (rawParts.length > 1 && rawParts[0].toLowerCase() === safeSection.toLowerCase()) {
      rawParts.shift();
    }

    const rawFilename = rawParts.pop() || 'asset.bin';
    const cleanDefaultCat = sanitizePathSegment(
      options?.defaultCategory && options.defaultCategory !== 'Без категории'
        ? options.defaultCategory
        : safeSection === 'data'
        ? 'Uploads'
        : 'Custom',
      'Custom'
    );

    const cleanDirSegments = rawParts.map((seg) => sanitizePathSegment(seg, 'Custom')).filter(Boolean);
    if (cleanDirSegments.length === 0) {
      cleanDirSegments.push(cleanDefaultCat);
    } else if (rawParts.length === 1 && cleanDirSegments[0] === 'Без категории') {
      cleanDirSegments[0] = cleanDefaultCat;
    }

    const targetCategory = cleanDirSegments[0];
    const targetDir = resolveInsideDir(sectionRoot, ...cleanDirSegments);
    if (!targetDir) {
      throw new Error('Rejected unsafe upload directory path');
    }
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }

    const { base, ext } = sanitizeFileName(rawFilename, 'asset');
    const safeExt = ext || '.bin';
    let targetName = `${base}${safeExt}`;
    let filePath = resolveFileInsideDir(targetDir, targetName);
    if (!filePath) {
      throw new Error('Rejected unsafe upload target path');
    }

    const incomingHash = crypto.createHash('sha256').update(buffer).digest('hex');
    const deduplicate = options?.deduplicate !== false;

    if (fs.existsSync(filePath)) {
      try {
        const existingBuf = fs.readFileSync(filePath);
        const existingHash = crypto.createHash('sha256').update(existingBuf).digest('hex');
        if (deduplicate && existingHash === incomingHash) {
          const relFromSection = path.relative(sectionRoot, filePath).replace(/\\/g, '/');
          const url = `/api/assets/file/${safeSection}/${encodeURIComponent(relFromSection)}`;
          const isVideo = /\.(mp4|webm|mov|m4v|avi|mkv)$/i.test(targetName);
          return {
            id: `disk-map-${crypto.createHash('md5').update(relFromSection).digest('hex').substring(0, 10)}`,
            filePath,
            relativePath: relFromSection,
            url,
            category: targetCategory,
            filename: targetName,
            skippedDuplicate: true,
            fileSize: existingBuf.length,
            format: safeExt.replace('.', '').toUpperCase(),
            type: isVideo ? 'video' : 'image',
          };
        }
      } catch {
        // Proceed with unique naming if existing file could not be read
      }

      if (!options?.preserveExactName) {
        targetName = `${base}_${incomingHash.slice(0, 6)}${safeExt}`;
        filePath = resolveFileInsideDir(targetDir, targetName);
        if (!filePath) {
          throw new Error('Rejected unsafe deduplicated path');
        }
      }
    }

    fs.writeFileSync(filePath, buffer);
    this.cachedScan = null;

    const relFromSection = path.relative(sectionRoot, filePath).replace(/\\/g, '/');
    const url = `/api/assets/file/${safeSection}/${encodeURIComponent(relFromSection)}`;
    const isVideo = /\.(mp4|webm|mov|m4v|avi|mkv)$/i.test(targetName);

    return {
      id: `disk-map-${crypto.createHash('md5').update(relFromSection).digest('hex').substring(0, 10)}`,
      filePath,
      relativePath: relFromSection,
      url,
      category: targetCategory,
      filename: targetName,
      skippedDuplicate: false,
      fileSize: buffer.length,
      format: safeExt.replace('.', '').toUpperCase(),
      type: isVideo ? 'video' : 'image',
    };
  }

  /**
   * Saves any procedurally or AI-generated map (PNG/JPEG/WebP/SVG data URL) directly
   * into `<DATA_DIR>/maps/<category>/` so it immediately appears in the persistent library.
   */
  public saveGeneratedMapFromDataUrl(
    dataUrl: string,
    name: string,
    category: string = 'Generated'
  ): {
    id: string;
    filePath: string;
    relativePath: string;
    url: string;
    category: string;
    filename: string;
    fileSize: number;
    format: string;
    hash: string;
    skippedDuplicate: boolean;
  } {
    if (!dataUrl || typeof dataUrl !== 'string') {
      throw new Error('Missing map image dataUrl');
    }

    let ext = '.png';
    let buffer: Buffer;

    const base64Match = dataUrl.match(/^data:([^;]+);base64,(.+)$/i);
    const utf8Match = dataUrl.match(/^data:([^;,]+)(?:;charset=[^,]+)?,([\s\S]+)$/i);

    if (base64Match) {
      const mime = base64Match[1].toLowerCase();
      if (mime.includes('jpeg') || mime.includes('jpg')) ext = '.jpg';
      else if (mime.includes('webp')) ext = '.webp';
      else if (mime.includes('svg')) ext = '.svg';
      else if (mime.includes('gif')) ext = '.gif';
      buffer = Buffer.from(base64Match[2], 'base64');
    } else if (utf8Match) {
      const mime = utf8Match[1].toLowerCase();
      if (mime.includes('svg')) ext = '.svg';
      buffer = Buffer.from(decodeURIComponent(utf8Match[2]), 'utf8');
    } else if (dataUrl.trim().startsWith('<svg')) {
      ext = '.svg';
      buffer = Buffer.from(dataUrl, 'utf8');
    } else {
      throw new Error('Unsupported generated map data format');
    }

    const contentHash = crypto.createHash('sha256').update(buffer).digest('hex');
    const cleanName = sanitizeFileName(name || 'generated_map', 'generated_map').base;
    const filename = `${cleanName}_${contentHash.slice(0, 6)}${ext}`;
    const cleanCat = sanitizePathSegment(category || 'Generated', 'Generated');

    const saved = this.saveAssetWithSubpath('maps', `${cleanCat}/${filename}`, buffer, {
      defaultCategory: cleanCat,
      deduplicate: true,
      preserveExactName: true,
    });

    return {
      ...saved,
      hash: contentHash,
    };
  }

  /**
   * Creates a persistent category folder inside `<DATA_DIR>/<section>/<category>`
   */
  public createCategoryFolder(
    section: 'maps' | 'props' | 'music' | 'sfx' | 'effects' | 'data',
    categoryName: string
  ): { category: string; path: string } {
    this.ensureCanonicalStructure();
    const safeSection = sanitizePathSegment(section, 'maps');
    const cleanCat = sanitizePathSegment(categoryName, '');
    if (!cleanCat || cleanCat === 'Без категории') {
      throw new Error('Укажите корректное название папки категории');
    }
    const sectionRoot = path.join(this.assetsRoot, safeSection);
    const targetDir = resolveInsideDir(sectionRoot, cleanCat);
    if (!targetDir) {
      throw new Error('Небезопасное имя категории');
    }
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }
    this.cachedScan = null;
    return { category: cleanCat, path: targetDir };
  }

  /**
   * Moves an existing disk asset into another category folder under the same section
   */
  public moveAssetCategory(
    section: 'maps' | 'props' | 'music' | 'sfx' | 'effects',
    relativePathOrUrl: string,
    targetCategory: string
  ): { url: string; relativePath: string; category: string; filename: string } {
    const safeSection = sanitizePathSegment(section, 'maps');
    const sectionRoot = path.resolve(this.assetsRoot, safeSection);
    let cleanRel = relativePathOrUrl;
    const apiPrefix = `/api/assets/file/${safeSection}/`;
    if (cleanRel.startsWith(apiPrefix)) {
      cleanRel = decodeURIComponent(cleanRel.slice(apiPrefix.length));
    }

    const sourcePath = resolveFileInsideDir(sectionRoot, cleanRel);
    if (!sourcePath || !fs.existsSync(sourcePath) || !fs.statSync(sourcePath).isFile()) {
      throw new Error('Исходный файл на сервере не найден');
    }

    const cleanTargetCat = sanitizePathSegment(
      targetCategory && targetCategory !== 'Без категории' ? targetCategory : 'Custom',
      'Custom'
    );
    const targetDir = resolveInsideDir(sectionRoot, cleanTargetCat);
    if (!targetDir) {
      throw new Error('Недопустимая целевая категория');
    }
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }

    const filename = path.basename(sourcePath);
    let destPath = resolveFileInsideDir(targetDir, filename);
    if (!destPath) {
      throw new Error('Недопустимый путь назначения');
    }

    if (destPath !== sourcePath && fs.existsSync(destPath)) {
      const parsed = path.parse(filename);
      destPath = resolveFileInsideDir(targetDir, `${parsed.name}_${Date.now().toString(36)}${parsed.ext}`);
      if (!destPath) {
        throw new Error('Недопустимый путь назначения');
      }
    }

    if (destPath !== sourcePath) {
      try {
        fs.renameSync(sourcePath, destPath);
      } catch {
        fs.copyFileSync(sourcePath, destPath);
        fs.unlinkSync(sourcePath);
      }
    }

    this.cachedScan = null;
    const newRel = path.relative(sectionRoot, destPath).replace(/\\/g, '/');
    return {
      url: `/api/assets/file/${safeSection}/${encodeURIComponent(newRel)}`,
      relativePath: newRel,
      category: cleanTargetCat,
      filename: path.basename(destPath),
    };
  }

  /**
   * Safely deletes a persisted file from `<DATA_DIR>` given an asset URL (`/api/assets/file/...` or `/api/ai/generated/...`)
   * or explicit `{ section, relativePath }`.
   */
  public deleteAssetByUrlOrPath(
    urlOrRelativePath: string,
    sectionHint?: string
  ): { deleted: boolean; section?: string; relativePath?: string } {
    if (!urlOrRelativePath || typeof urlOrRelativePath !== 'string') {
      return { deleted: false };
    }

    const cleanInput = urlOrRelativePath.split('?')[0].trim();

    if (cleanInput.startsWith('/api/assets/file/')) {
      const tail = cleanInput.slice('/api/assets/file/'.length);
      const slashIdx = tail.indexOf('/');
      if (slashIdx <= 0) return { deleted: false };
      const section = sanitizePathSegment(tail.slice(0, slashIdx), '');
      const rel = decodeURIComponent(tail.slice(slashIdx + 1));
      const filePath = this.resolveSafeFilePath(section, rel);
      if (!filePath) return { deleted: false };
      fs.unlinkSync(filePath);
      this.cachedScan = null;
      return { deleted: true, section, relativePath: rel };
    }

    if (cleanInput.startsWith('/api/ai/generated/')) {
      const filename = decodeURIComponent(cleanInput.slice('/api/ai/generated/'.length));
      const aiDir = path.resolve(this.assetsRoot, 'ai-generated');
      const target = resolveFileInsideDir(aiDir, filename);
      if (target && fs.existsSync(target) && fs.statSync(target).isFile()) {
        fs.unlinkSync(target);
        this.cachedScan = null;
        return { deleted: true, section: 'ai-generated', relativePath: filename };
      }
      return { deleted: false };
    }

    if (sectionHint) {
      const safeSec = sanitizePathSegment(sectionHint, '');
      if (safeSec) {
        const filePath = this.resolveSafeFilePath(safeSec, cleanInput);
        if (filePath) {
          fs.unlinkSync(filePath);
          this.cachedScan = null;
          return { deleted: true, section: safeSec, relativePath: cleanInput };
        }
      }
    }

    return { deleted: false };
  }

  /**
   * Returns disk storage breakdown inside `<DATA_DIR>` for Umbrel OS UI visibility.
   */
  public getStorageInfo(): {
    rootPath: string;
    isDockerDataDir: boolean;
    totalBytes: number;
    totalFiles: number;
    mapCategories: string[];
    sections: Record<string, { files: number; bytes: number }>;
  } {
    this.ensureCanonicalStructure();
    const sectionsList = ['maps', 'props', 'music', 'sfx', 'effects', 'systems', 'lore', 'data'];
    const sections: Record<string, { files: number; bytes: number }> = {};
    let totalBytes = 0;
    let totalFiles = 0;

    for (const sec of sectionsList) {
      let secFiles = 0;
      let secBytes = 0;
      const secDir = path.join(this.assetsRoot, sec);
      this.scanDirectoryRecursive(secDir, (_full, _rel, stat) => {
        secFiles++;
        secBytes += stat.size;
      });
      sections[sec] = { files: secFiles, bytes: secBytes };
      totalFiles += secFiles;
      totalBytes += secBytes;
    }

    const mapCategories: string[] = [];
    const mapsDir = path.join(this.assetsRoot, 'maps');
    if (fs.existsSync(mapsDir)) {
      try {
        for (const entry of fs.readdirSync(mapsDir, { withFileTypes: true })) {
          if (entry.isDirectory() && !entry.name.startsWith('.')) {
            mapCategories.push(entry.name);
          }
        }
      } catch {}
    }

    return {
      rootPath: this.assetsRoot,
      isDockerDataDir: Boolean(process.env.DATA_DIR),
      totalBytes,
      totalFiles,
      mapCategories: mapCategories.sort(),
      sections,
    };
  }

  /**
   * Saves a session JSON file to disk in `<DATA_DIR>/data/Sessions/`
   */
  public saveSessionSnapshot(sessionData: any, filename?: string): { success: boolean; filename: string; path: string } {
    this.ensureCanonicalStructure();
    const sessionsDir = path.join(this.assetsRoot, 'data', 'Sessions');
    if (!fs.existsSync(sessionsDir)) {
      fs.mkdirSync(sessionsDir, { recursive: true });
    }

    const d = new Date();
    const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}_${String(d.getHours()).padStart(2, '0')}-${String(d.getMinutes()).padStart(
      2,
      '0'
    )}`;
    const rawName = filename || `AetherMap_Session_${dateStr}.json`;
    const safeName = sanitizeFileName(rawName, `AetherMap_Session_${dateStr}`).full;
    const targetPath = resolveFileInsideDir(sessionsDir, safeName);
    if (!targetPath) {
      throw new Error('Invalid session filename');
    }

    writeJsonAtomic(targetPath, sessionData);
    return { success: true, filename: safeName, path: targetPath };
  }

  /**
   * Helper to scan directories recursively
   */
  private scanDirectoryRecursive(
    dir: string,
    callback: (fullPath: string, relPath: string, stat: fs.Stats) => void,
    baseDir: string = dir
  ): void {
    if (!fs.existsSync(dir)) return;

    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name.startsWith('.') || entry.name === 'README.txt') continue;

        const fullPath = path.join(dir, entry.name);
        const relPath = path.relative(baseDir, fullPath);

        if (entry.isDirectory()) {
          this.scanDirectoryRecursive(fullPath, callback, baseDir);
        } else if (entry.isFile()) {
          try {
            const stat = fs.statSync(fullPath);
            callback(fullPath, relPath, stat);
          } catch {}
        }
      }
    } catch (err) {
      console.warn(`Error scanning directory: ${dir}`, err);
    }
  }

  private getPropCategoryIcon(cat: string): string {
    const lower = cat.toLowerCase();
    if (lower.includes('token') || lower.includes('токен') || lower.includes('монстр')) return '⚔️';
    if (lower.includes('furnitur') || lower.includes('мебель') || lower.includes('стол')) return '🛋️';
    if (lower.includes('decor') || lower.includes('декор')) return '🏛️';
    if (lower.includes('loot') || lower.includes('сундук') || lower.includes('сокровищ')) return '💎';
    if (lower.includes('magic') || lower.includes('магия')) return '🔮';
    return '📦';
  }

  private getPlaylistIcon(name: string): string {
    const lower = name.toLowerCase();
    if (lower.includes('combat') || lower.includes('битва') || lower.includes('бой')) return '⚔️';
    if (lower.includes('tavern') || lower.includes('таверна')) return '🍻';
    if (lower.includes('boss') || lower.includes('босс')) return '🐉';
    if (lower.includes('explore') || lower.includes('исследовани')) return '🌲';
    if (lower.includes('dungeon') || lower.includes('подземелье')) return '🏰';
    if (lower.includes('town') || lower.includes('город')) return '🏙️';
    if (lower.includes('magic') || lower.includes('магия')) return '✨';
    return '🎵';
  }

  private getSfxIcon(name: string, bank: string): string {
    const lower = (name + ' ' + bank).toLowerCase();
    if (lower.includes('sword') || lower.includes('меч') || lower.includes('атака')) return '⚔️';
    if (lower.includes('fire') || lower.includes('огонь') || lower.includes('spell') || lower.includes('магия')) return '🔥';
    if (lower.includes('thunder') || lower.includes('гром') || lower.includes('молния')) return '⚡';
    if (lower.includes('dragon') || lower.includes('дракон') || lower.includes('рык')) return '🐲';
    if (lower.includes('dice') || lower.includes('кубик')) return '🎲';
    if (lower.includes('door') || lower.includes('дверь')) return '🚪';
    if (lower.includes('horn') || lower.includes('горн')) return '📯';
    return '🔊';
  }
}

export const assetDirectoryEngine = new AssetDirectoryEngine();
