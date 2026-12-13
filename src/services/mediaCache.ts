import { getIDBMediaUrl } from './db';
import { mapLibraryCatalog } from './mapLibraryCatalog';
import { resolveApiUrl, isStandaloneTauriRuntime } from '../utils/apiUrlHelper';

// In-memory cache for resolved Blob object URLs to avoid continuous IDB reads and memory leaks
// Bounded LRU cache size (max 40 entries) to prevent RAM exhaustion on low-spec laptops
const MAX_CACHED_MEDIA = 40;
const urlCache = new Map<string, string>();
const pendingPromises = new Map<string, Promise<string | null>>();

function evictOldestIfNeeded(): void {
  while (urlCache.size > MAX_CACHED_MEDIA) {
    const oldestKey = urlCache.keys().next().value;
    if (!oldestKey) break;

    const oldUrl = urlCache.get(oldestKey);
    urlCache.delete(oldestKey);

    // Only revoke blob URL if no remaining cache key references it
    if (oldUrl && oldUrl.startsWith('blob:')) {
      let stillReferenced = false;
      for (const val of urlCache.values()) {
        if (val === oldUrl) {
          stillReferenced = true;
          break;
        }
      }
      if (!stillReferenced) {
        try {
          URL.revokeObjectURL(oldUrl);
        } catch {
          // ignore
        }
      }
    }
  }
}

function setCacheEntries(keys: string[], url: string): void {
  for (const key of keys) {
    if (!key) continue;
    if (urlCache.has(key)) {
      urlCache.delete(key);
    }
    urlCache.set(key, url);
  }
  evictOldestIfNeeded();
}

/**
 * Gets or loads a cached object URL for a given map item.
 * Automatically resolves `idb://`, `blob:`, FileSystem handles, and custom uploaded maps across all windows.
 */
export async function getCachedMediaUrl(mapId: string, rawUrl: string): Promise<string> {
  if (!rawUrl) {
    return isStandaloneTauriRuntime() ? '' : resolveApiUrl(`/api/media/${mapId}`);
  }

  // If raw URL is a direct web/HTTP or data URL, return immediately
  if (
    rawUrl.startsWith('data:') ||
    rawUrl.startsWith('http://') ||
    rawUrl.startsWith('https://')
  ) {
    return rawUrl;
  }

  const cleanKey = rawUrl.startsWith('idb://') ? rawUrl.replace('idb://', '') : mapId;

  // Check in-memory cache for current window (refresh LRU order on hit)
  if (urlCache.has(cleanKey)) {
    const hit = urlCache.get(cleanKey)!;
    urlCache.delete(cleanKey);
    urlCache.set(cleanKey, hit);
    return hit;
  }
  if (urlCache.has(mapId)) {
    const hit = urlCache.get(mapId)!;
    urlCache.delete(mapId);
    urlCache.set(mapId, hit);
    return hit;
  }

  // If rawUrl is already a blob: URL and it's present, return it and cache
  if (rawUrl.startsWith('blob:')) {
    setCacheEntries([cleanKey, mapId], rawUrl);
    return rawUrl;
  }

  // Deduplicate concurrent requests for the same media
  if (pendingPromises.has(cleanKey)) {
    const res = await pendingPromises.get(cleanKey)!;
    return res || rawUrl || resolveApiUrl(`/api/media/${cleanKey}`);
  }

  const fetchPromise = (async (): Promise<string> => {
    try {
      // Priority 1: Check local IndexedDB storage in this window's origin
      const blobUrl = await getIDBMediaUrl(cleanKey);
      if (blobUrl) {
        setCacheEntries([cleanKey, mapId], blobUrl);
        return blobUrl;
      }

      // Also try mapId directly
      if (mapId && mapId !== cleanKey) {
        const fallbackBlob = await getIDBMediaUrl(mapId);
        if (fallbackBlob) {
          setCacheEntries([cleanKey, mapId], fallbackBlob);
          return fallbackBlob;
        }
      }
    } catch (err) {
      console.warn('Failed to retrieve media from IDB cache for key:', cleanKey, err);
    }

    // Priority 2: Check if mapLibraryCatalog has an active FileSystem handle
    try {
      const file = await mapLibraryCatalog.getFileForMap({ id: mapId } as any);
      if (file) {
        const newBlobUrl = URL.createObjectURL(file);
        setCacheEntries([cleanKey, mapId], newBlobUrl);
        return newBlobUrl;
      }
    } catch {
      // ignore
    }

    // Priority 3: Fallback to backend media stream endpoint if running (skip in standalone desktop runtime)
    if (!isStandaloneTauriRuntime()) {
      const backendMediaUrl = resolveApiUrl(`/api/media/${cleanKey}`);
      try {
        const checkRes = await fetch(backendMediaUrl, { method: 'HEAD' });
        const contentType = checkRes.headers.get('content-type') || '';
        if (checkRes.ok && (contentType.includes('image') || contentType.includes('video'))) {
          setCacheEntries([cleanKey], backendMediaUrl);
          return backendMediaUrl;
        }
      } catch {
        // ignore
      }
    }

    // Priority 4: Return rawUrl if non-empty
    if (rawUrl && !rawUrl.startsWith('idb://')) {
      return rawUrl;
    }

    return isStandaloneTauriRuntime() ? '' : resolveApiUrl(`/api/media/${cleanKey}`);
  })();

  pendingPromises.set(cleanKey, fetchPromise);

  try {
    const result = await fetchPromise;
    return result;
  } finally {
    pendingPromises.delete(cleanKey);
  }
}

/**
 * Register a newly created object URL in cache
 */
export function registerCachedMediaUrl(key: string, url: string): void {
  setCacheEntries([key], url);
}

/**
 * Clear cached URL and revoke object URL to free memory
 */
export function revokeCachedMediaUrl(key: string): void {
  const url = urlCache.get(key);
  if (url && url.startsWith('blob:')) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }
  urlCache.delete(key);
}
