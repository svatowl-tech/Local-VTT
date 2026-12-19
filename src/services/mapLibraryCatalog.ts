import { MapItem } from '../types';

type LibraryListener = (maps: MapItem[], categories: string[]) => void;

class MapLibraryCatalogService {
  private libraryMaps: MapItem[] = [];
  private categories: string[] = ['Подземелья', 'Города', 'Природа', 'Боссы', 'Здания', 'Общее'];
  private listeners: Set<LibraryListener> = new Set();
  private fileHandleMap: Map<string, any> = new Map(); // id -> FileSystemFileHandle

  constructor() {
    this.loadCachedCategories();
  }

  private loadCachedCategories() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const savedCats = localStorage.getItem('aethermap_map_categories');
        if (savedCats) {
          const parsed = JSON.parse(savedCats);
          if (Array.isArray(parsed) && parsed.length > 0) {
            this.categories = Array.from(new Set([...this.categories, ...parsed]));
          }
        }
      }
    } catch {
      // Ignore
    }
  }

  public subscribe(listener: LibraryListener): () => void {
    this.listeners.add(listener);
    listener(this.libraryMaps, this.categories);
    return () => this.listeners.delete(listener);
  }

  private notify() {
    this.listeners.forEach((l) => l(this.libraryMaps, this.categories));
  }

  public getMaps(): MapItem[] {
    return this.libraryMaps;
  }

  public getCategories(): string[] {
    return this.categories;
  }

  public setCategories(categories: string[]): void {
    this.categories = Array.from(new Set(categories));
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        localStorage.setItem('aethermap_map_categories', JSON.stringify(this.categories));
      }
    } catch {
      // Ignore
    }
    this.notify();
  }

  public addCategory(cat: string): void {
    const trimmed = cat.trim();
    if (!trimmed) return;
    if (!this.categories.includes(trimmed)) {
      this.setCategories([...this.categories, trimmed]);
    }
  }

  /**
   * Sets or merges maps into the catalog without flooding the active tabletop canvas
   */
  public setLibraryMaps(maps: MapItem[], categories?: string[]): void {
    this.libraryMaps = maps;
    if (categories && categories.length > 0) {
      this.categories = Array.from(new Set([...this.categories, ...categories]));
    }
    this.notify();
  }

  public mergeLibraryMaps(newMaps: MapItem[], categories?: string[]): void {
    const existingIds = new Set(this.libraryMaps.map((m) => m.id));
    const existingUrls = new Set(this.libraryMaps.map((m) => m.url));
    const toAdd = newMaps.filter((m) => !existingIds.has(m.id) && !existingUrls.has(m.url));

    if (toAdd.length > 0) {
      this.libraryMaps = [...this.libraryMaps, ...toAdd];
    }
    if (categories && categories.length > 0) {
      this.categories = Array.from(new Set([...this.categories, ...categories]));
    }
    this.notify();
  }

  /**
   * Reconciles server-backed disk maps (`/api/assets/file/...`) with the live server scan
   * so deletions, renames, or folder moves on Umbrel OS reflect accurately while preserving non-disk items.
   */
  public reconcileServerMaps(serverMaps: MapItem[], categories?: string[]): void {
    const nonServerMaps = this.libraryMaps.filter(
      (m) => !m.url || !m.url.startsWith('/api/assets/file/')
    );
    const seenUrls = new Set<string>();
    const combined: MapItem[] = [];

    for (const m of serverMaps) {
      if (m.url && !seenUrls.has(m.url)) {
        seenUrls.add(m.url);
        combined.push(m);
      }
    }
    for (const m of nonServerMaps) {
      if (!m.url || !seenUrls.has(m.url)) {
        if (m.url) seenUrls.add(m.url);
        combined.push(m);
      }
    }

    this.libraryMaps = combined;
    if (categories && categories.length > 0) {
      this.categories = Array.from(new Set([...this.categories, ...categories]));
    }
    this.notify();
  }

  public updateMapCategory(mapId: string, category: string, newUrl?: string): void {
    this.libraryMaps = this.libraryMaps.map((m) =>
      m.id === mapId
        ? {
            ...m,
            category,
            ...(newUrl ? { url: newUrl, thumbnailUrl: newUrl } : {}),
          }
        : m
    );
    if (category && !this.categories.includes(category)) {
      this.categories = [...this.categories, category];
    }
    this.notify();
  }

  public updateMapMetadata(mapId: string, updates: Partial<MapItem>): void {
    this.libraryMaps = this.libraryMaps.map((m) =>
      m.id === mapId
        ? {
            ...m,
            ...updates,
          }
        : m
    );
    if (updates.category && !this.categories.includes(updates.category)) {
      this.categories = [...this.categories, updates.category];
    }
    this.notify();
  }

  public removeMap(mapId: string): void {
    this.libraryMaps = this.libraryMaps.filter((m) => m.id !== mapId);
    this.fileHandleMap.delete(mapId);
    this.notify();
  }

  public registerFileHandle(mapId: string, handle: any): void {
    this.fileHandleMap.set(mapId, handle);
  }

  public async getFileForMap(mapItem: MapItem): Promise<File | null> {
    const handle = this.fileHandleMap.get(mapItem.id);
    if (handle && typeof handle.getFile === 'function') {
      try {
        return await handle.getFile();
      } catch (e) {
        console.warn('Failed to retrieve file from handle:', e);
      }
    }
    return null;
  }

  public applyBackupCategories(categories: string[], mode: 'merge' | 'replace'): void {
    const defaults = ['Подземелья', 'Города', 'Природа', 'Боссы', 'Здания', 'Общее'];
    const safeCats = Array.isArray(categories) ? categories : [];
    if (mode === 'replace') {
      this.setCategories(Array.from(new Set([...defaults, ...safeCats])));
    } else {
      this.setCategories(Array.from(new Set([...this.categories, ...safeCats])));
    }
  }
}

export const mapLibraryCatalog = new MapLibraryCatalogService();
