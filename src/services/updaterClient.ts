import { wsSyncClient } from './wsSyncClient';
import { tauriWindowManager } from './tauriWindowManager';

export type UpdaterRuntimeType = 'umbrel' | 'docker' | 'tauri' | 'node_git' | 'node_standalone';
export type UpdateChannel = 'all' | 'stable';
export type UpdateKind = 'release' | 'tag' | 'docker_build' | 'git_commit' | 'none';

export interface ReleaseAssetInfo {
  name: string;
  url: string;
  size: number;
  platform: 'windows' | 'macos' | 'linux' | 'archive' | 'other';
}

export interface UpdateStatusData {
  success: boolean;
  runtimeType: UpdaterRuntimeType;
  canAutoApply: boolean;
  autoApplyMethod: 'watchtower' | 'git_rebuild' | 'tauri_download' | 'manual';
  githubRepo: string;
  channel: UpdateChannel;
  currentVersion: string;
  currentCommit: string;
  currentBuildTime: string;
  serverBuildId: string;
  latestVersion: string;
  latestTag: string;
  latestCommit: string;
  latestBuildName: string;
  releaseUrl: string;
  releaseNotes: string;
  publishedAt: string | null;
  updateAvailable: boolean;
  updateKey: string;
  updateKind: UpdateKind;
  isDismissed: boolean;
  isUpdating: boolean;
  updateStage: string;
  lastError: string | null;
  lastCheckedAt: number;
  assets: ReleaseAssetInfo[];
  manualCommand: string;
}

export interface UpdaterClientState {
  status: UpdateStatusData | null;
  checking: boolean;
  applying: boolean;
  applyStage: string;
  error: string | null;
  popoverOpen: boolean;
}

type UpdaterListener = (state: UpdaterClientState) => void;

const VALID_REPO_RE = /^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/;
const STORAGE_REPO_KEY = 'aethermap_updater_repo';
const STORAGE_DISMISSED_KEY = 'aethermap_updater_dismissed';

declare const __APP_VERSION__: string | undefined;

function getClientFallbackVersion(): string {
  if (typeof __APP_VERSION__ === 'string' && __APP_VERSION__.trim() && __APP_VERSION__ !== '0.0.0') {
    return __APP_VERSION__.trim();
  }
  return '1.0.0';
}

function compareSemverClient(aRaw: string, bRaw: string): number {
  const clean = (s: string) =>
    s
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((n) => parseInt(n, 10) || 0);
  const a = clean(aRaw);
  const b = clean(bRaw);
  const len = Math.max(a.length, b.length, 3);
  for (let i = 0; i < len; i++) {
    const av = a[i] || 0;
    const bv = b[i] || 0;
    if (av > bv) return 1;
    if (av < bv) return -1;
  }
  return 0;
}

function detectClientOsPlatform(): 'windows' | 'macos' | 'linux' {
  if (typeof navigator === 'undefined') return 'linux';
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes('win')) return 'windows';
  if (ua.includes('mac')) return 'macos';
  return 'linux';
}

function isSafeGithubUrl(url: string): boolean {
  return (
    url.startsWith('https://github.com/') ||
    url.startsWith('https://objects.githubusercontent.com/') ||
    url.startsWith('https://release-assets.githubusercontent.com/')
  );
}

class UpdaterClientService {
  private state: UpdaterClientState = {
    status: null,
    checking: false,
    applying: false,
    applyStage: '',
    error: null,
    popoverOpen: false,
  };

  private listeners: Set<UpdaterListener> = new Set();
  private started = false;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setInterval> | null = null;

  public subscribe(listener: UpdaterListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getSnapshot(): UpdaterClientState {
    return {
      ...this.state,
      status: this.state.status ? { ...this.state.status } : null,
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    this.listeners.forEach((cb) => {
      try {
        cb(snap);
      } catch {
        // ignore
      }
    });
  }

  public setPopoverOpen(open: boolean): void {
    this.state.popoverOpen = open;
    this.emit();
  }

  public start(): void {
    if (this.started || typeof window === 'undefined') return;
    this.started = true;

    wsSyncClient.subscribeEvents((evt) => {
      if (evt.type === 'UPDATER_AVAILABLE' && evt.update) {
        this.state.status = evt.update as UpdateStatusData;
        this.emit();
      } else if (evt.type === 'UPDATER_STATUS') {
        this.state.applying = Boolean(evt.isUpdating);
        this.state.applyStage = evt.updateStage || '';
        this.state.error = evt.lastError || null;
        if (this.state.status) {
          this.state.status = {
            ...this.state.status,
            isUpdating: Boolean(evt.isUpdating),
            updateStage: evt.updateStage || '',
            lastError: evt.lastError || null,
          };
        }
        this.emit();
      }
    });

    setTimeout(() => {
      this.checkForUpdates(false).catch(() => {});
    }, 1800);

    this.pollTimer = setInterval(() => {
      this.checkForUpdates(false).catch(() => {});
    }, 15 * 60 * 1000);
  }

  public async checkForUpdates(force = false): Promise<UpdateStatusData | null> {
    if (this.state.checking) return this.state.status;
    this.state.checking = true;
    this.state.error = null;
    this.emit();

    try {
      const endpoint = force ? '/api/updater/check' : '/api/updater/status';
      const res = await fetch(endpoint, { method: force ? 'POST' : 'GET' });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.toLowerCase().includes('application/json')) {
        const data = (await res.json()) as UpdateStatusData;
        if (data && data.success) {
          this.state.status = data;
          if (data.isUpdating) {
            this.state.applying = true;
            this.state.applyStage = data.updateStage || '';
          }
          return data;
        }
      }
    } catch {
      // Fallback for static Tauri desktop without local Node server
    } finally {
      this.state.checking = false;
    }

    // Static Tauri Desktop / offline direct GitHub Release check fallback
    if (tauriWindowManager.isTauri()) {
      const desktopStatus = await this.checkGithubDirectForDesktop();
      if (desktopStatus) {
        this.state.status = desktopStatus;
        this.emit();
        return desktopStatus;
      }
    }

    this.emit();
    return this.state.status;
  }

  private async checkGithubDirectForDesktop(): Promise<UpdateStatusData | null> {
    const savedRepo =
      (typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_REPO_KEY)) ||
      'svatowl-tech/Local-VTT';
    const repo = VALID_REPO_RE.test(savedRepo) ? savedRepo : 'svatowl-tech/Local-VTT';

    let currentVer = getClientFallbackVersion();
    try {
      const { getVersion } = await import('@tauri-apps/api/app');
      const v = await getVersion();
      if (v) currentVer = v;
    } catch {
      // ignore
    }

    try {
      const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (!res.ok) return null;
      const rel = await res.json();
      const tag = typeof rel?.tag_name === 'string' ? rel.tag_name : `v${currentVer}`;
      const latestVer = tag.replace(/^v/i, '').trim() || currentVer;
      const updateAvailable = compareSemverClient(latestVer, currentVer) > 0;
      const updateKey = updateAvailable ? `release:${tag}` : '';
      const dismissedKey =
        typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_DISMISSED_KEY) : null;

      const assets: ReleaseAssetInfo[] = Array.isArray(rel?.assets)
        ? rel.assets
            .filter(
              (a: any) =>
                a &&
                typeof a.name === 'string' &&
                typeof a.browser_download_url === 'string' &&
                isSafeGithubUrl(a.browser_download_url)
            )
            .map((a: any) => {
              const lower = String(a.name).toLowerCase();
              const platform: ReleaseAssetInfo['platform'] =
                lower.endsWith('.msi') || lower.endsWith('.exe')
                  ? 'windows'
                  : lower.endsWith('.dmg') || lower.endsWith('.app.tar.gz')
                    ? 'macos'
                    : lower.endsWith('.appimage') || lower.endsWith('.deb')
                      ? 'linux'
                      : 'other';
              return {
                name: String(a.name),
                url: String(a.browser_download_url),
                size: Number(a.size) || 0,
                platform,
              };
            })
        : [];

      return {
        success: true,
        runtimeType: 'tauri',
        canAutoApply: assets.some((a) => a.platform === detectClientOsPlatform()),
        autoApplyMethod: 'tauri_download',
        githubRepo: repo,
        channel: 'all',
        currentVersion: currentVer,
        currentCommit: '',
        currentBuildTime: '',
        serverBuildId: currentVer,
        latestVersion: latestVer,
        latestTag: tag,
        latestCommit: '',
        latestBuildName: '',
        releaseUrl:
          typeof rel?.html_url === 'string' && isSafeGithubUrl(rel.html_url)
            ? rel.html_url
            : `https://github.com/${repo}/releases/latest`,
        releaseNotes: typeof rel?.body === 'string' ? rel.body.slice(0, 4000) : '',
        publishedAt: typeof rel?.published_at === 'string' ? rel.published_at : null,
        updateAvailable,
        updateKey,
        updateKind: updateAvailable ? 'release' : 'none',
        isDismissed: Boolean(updateKey && dismissedKey === updateKey),
        isUpdating: false,
        updateStage: '',
        lastError: null,
        lastCheckedAt: Date.now(),
        assets,
        manualCommand: `https://github.com/${repo}/releases/latest`,
      };
    } catch {
      return null;
    }
  }

  public async updateConfig(patch: { githubRepo?: string; channel?: UpdateChannel }): Promise<boolean> {
    this.state.error = null;
    if (patch.githubRepo && typeof localStorage !== 'undefined') {
      const normalized = patch.githubRepo.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '');
      if (VALID_REPO_RE.test(normalized)) {
        localStorage.setItem(STORAGE_REPO_KEY, normalized);
      }
    }

    try {
      const res = await fetch('/api/updater/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        this.state.error = data?.error || 'Не удалось сохранить настройки обновлений';
        this.emit();
        return false;
      }
      if (data.status) {
        this.state.status = data.status;
      }
      this.emit();
      return true;
    } catch {
      await this.checkForUpdates(true);
      return true;
    }
  }

  public async dismissCurrentUpdate(): Promise<void> {
    const key = this.state.status?.updateKey;
    if (!key) return;

    if (this.state.status) {
      this.state.status = { ...this.state.status, isDismissed: true };
      this.emit();
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_DISMISSED_KEY, key);
    }

    try {
      await fetch('/api/updater/dismiss', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ updateKey: key }),
      });
    } catch {
      // ignore offline
    }
  }

  public async applyUpdate(): Promise<void> {
    const status = this.state.status;
    if (!status || this.state.applying) return;

    // Desktop Tauri installer / download flow
    if (status.autoApplyMethod === 'tauri_download' || (tauriWindowManager.isTauri() && !status.canAutoApply)) {
      const osPlatform = detectClientOsPlatform();
      const matchingAsset =
        status.assets.find((a) => a.platform === osPlatform) ||
        status.assets.find((a) => a.platform !== 'other');
      const targetUrl = matchingAsset?.url || status.releaseUrl;
      if (targetUrl && isSafeGithubUrl(targetUrl)) {
        const a = document.createElement('a');
        a.href = targetUrl;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      return;
    }

    this.state.applying = true;
    this.state.error = null;
    this.state.applyStage = 'Запуск процесса обновления на сервере...';
    this.emit();

    const initialBuildId = status.serverBuildId;

    try {
      const res = await fetch('/api/updater/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data) {
        if (!data.success && !data.restarting) {
          this.state.applying = false;
          this.state.applyStage = '';
          this.state.error = data.message || 'Автообновление недоступно в данном окружении.';
          this.emit();
          return;
        }
        this.state.applyStage = data.message || 'Загрузка образа и перезапуск сервера...';
        this.emit();
      }
    } catch {
      // Connection dropped because container is restarting
      this.state.applyStage = 'Перезапуск сервера с новой версией...';
      this.emit();
    }

    this.waitForServerRecoveryAndReload(initialBuildId);
  }

  private waitForServerRecoveryAndReload(initialBuildId: string): void {
    if (this.reconnectTimer) {
      clearInterval(this.reconnectTimer);
    }

    let sawDowntime = false;
    const startedAt = Date.now();

    this.reconnectTimer = setInterval(async () => {
      const elapsed = Date.now() - startedAt;
      if (elapsed > 150_000) {
        if (this.reconnectTimer) clearInterval(this.reconnectTimer);
        this.reconnectTimer = null;
        this.state.applying = false;
        this.state.applyStage = '';
        this.state.error = 'Сервер не ответил за 2.5 минуты. Обновите страницу вручную.';
        this.emit();
        return;
      }

      try {
        const controller = new AbortController();
        const t = setTimeout(() => controller.abort(), 1400);
        const res = await fetch(`/api/health?_t=${Date.now()}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        clearTimeout(t);

        if (!res.ok) {
          sawDowntime = true;
          return;
        }

        const health = await res.json();
        const newBuildId = typeof health?.serverBuildId === 'string' ? health.serverBuildId : '';
        if ((newBuildId && newBuildId !== initialBuildId) || (sawDowntime && elapsed > 3000)) {
          if (this.reconnectTimer) clearInterval(this.reconnectTimer);
          this.reconnectTimer = null;
          this.state.applyStage = 'Обновление установлено! Перезагрузка интерфейса...';
          this.emit();
          setTimeout(() => {
            window.location.reload();
          }, 500);
        }
      } catch {
        sawDowntime = true;
        this.state.applyStage = 'Сервер перезапускается (установка новой версии)...';
        this.emit();
      }
    }, 1500);
  }
}

export const updaterClient = new UpdaterClientService();
