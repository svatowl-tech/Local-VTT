/**
 * Central helper to handle Express backend API routing and asset streaming
 * when running inside Tauri desktop shell (which uses tauri.localhost custom protocol)
 * versus a standard web environment.
 */

export function checkIsTauri(): boolean {
  if (typeof window !== 'undefined') {
    const origin = window.location.origin;
    return (
      origin.startsWith('tauri:') ||
      origin.includes('tauri.localhost') ||
      // @ts-ignore
      !!(window.__TAURI_INTERNALS__ || window.__TAURI__)
    );
  }
  return false;
}

/**
 * True when running inside a packaged Tauri desktop build (tauri:// or tauri.localhost)
 * where there is no local Node/Express backend serving /api/* or /ws.
 */
export function isStandaloneTauriRuntime(): boolean {
  if (!checkIsTauri() || typeof window === 'undefined') return false;
  const origin = (window.location?.origin || '').toLowerCase();
  const protocol = (window.location?.protocol || '').toLowerCase();
  return (
    protocol === 'tauri:' ||
    origin.startsWith('tauri:') ||
    origin.includes('tauri.localhost')
  );
}

export function getApiBaseUrl(): string {
  if (checkIsTauri()) {
    // Prepend the local Express backend server address
    return 'http://localhost:3000';
  }
  return '';
}

export function resolveApiUrl(url: string): string {
  if (!url) return url;
  if (url.startsWith('/api/')) {
    return `${getApiBaseUrl()}${url}`;
  }
  return url;
}
