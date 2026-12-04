import fs from 'fs';
import path from 'path';

/**
 * Central Server Data Directory & Path Confinement Utilities
 * Supports Docker/Umbrel persistent volume via DATA_DIR (or ASSETS_DIR)
 * with cross-platform fallback to `<cwd>/assets`.
 */

export function getDataRootDir(): string {
  const envDir = (process.env.DATA_DIR || process.env.ASSETS_DIR || '').trim();
  const root = envDir ? path.resolve(envDir) : path.resolve(process.cwd(), 'assets');
  if (!fs.existsSync(root)) {
    fs.mkdirSync(root, { recursive: true });
  }
  return root;
}

export function getDataSubDir(...segments: string[]): string {
  const root = getDataRootDir();
  const safeSegments = segments.map((s) => sanitizePathSegment(s, 'default'));
  const target = resolveInsideDir(root, ...safeSegments);
  if (!target) {
    throw new Error('Invalid subdirectory path');
  }
  if (!fs.existsSync(target)) {
    fs.mkdirSync(target, { recursive: true });
  }
  return target;
}

/**
 * Strictly confines a relative path inside `baseDir` using path.resolve + trailing path.sep check.
 */
export function resolveInsideDir(baseDir: string, ...relativeSegments: string[]): string | null {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, ...relativeSegments);

  if (resolvedTarget === resolvedBase) {
    return resolvedTarget;
  }

  const baseWithSep = resolvedBase.endsWith(path.sep) ? resolvedBase : resolvedBase + path.sep;
  if (!resolvedTarget.startsWith(baseWithSep)) {
    return null;
  }

  return resolvedTarget;
}

/**
 * Strictly confines a file path strictly beneath `baseDir` (must not equal `baseDir` itself).
 */
export function resolveFileInsideDir(baseDir: string, relativePath: string): string | null {
  if (!relativePath || typeof relativePath !== 'string') return null;
  let decoded = relativePath;
  try {
    decoded = decodeURIComponent(relativePath);
  } catch {
    return null;
  }

  if (decoded.includes('\0')) return null;

  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, decoded);
  const baseWithSep = resolvedBase.endsWith(path.sep) ? resolvedBase : resolvedBase + path.sep;

  if (!resolvedTarget.startsWith(baseWithSep)) {
    return null;
  }

  return resolvedTarget;
}

export function sanitizePathSegment(raw: string, fallback: string = 'item'): string {
  if (!raw || typeof raw !== 'string') return fallback;
  const cleaned = raw
    .replace(/[\0<>:"/\\|?*]/g, '_')
    .replace(/\.\.+/g, '_')
    .trim()
    .slice(0, 80);
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return fallback;
  }
  return cleaned;
}

export function sanitizeFileName(raw: string, fallbackBase: string = 'file'): { base: string; ext: string; full: string } {
  const parsed = path.parse(raw || fallbackBase);
  const cleanExt = (parsed.ext || '').replace(/[^a-zA-Z0-9.]/g, '').toLowerCase().slice(0, 16);
  const cleanBase = sanitizePathSegment(parsed.name || fallbackBase, fallbackBase)
    .replace(/\s+/g, '_')
    .slice(0, 80);
  return {
    base: cleanBase,
    ext: cleanExt,
    full: `${cleanBase}${cleanExt}`,
  };
}

/**
 * Atomic JSON file write via temp file + rename to prevent JSON corruption on container stop/restart.
 */
export function writeJsonAtomic(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmpPath, filePath);
}
