import fs from 'fs';
import path from 'path';
import { execFile, spawn } from 'child_process';
import { promisify } from 'util';
import { getDataRootDir, getDataSubDir, writeJsonAtomic } from './dataDirConfig';
import { flushPersistenceToDisk } from './syncState';
import { broadcastWsEvent } from './wsSyncServer';

const execFileAsync = promisify(execFile);

export type UpdaterRuntimeType = 'umbrel' | 'docker' | 'node_git' | 'node_standalone';
export type UpdateChannel = 'all' | 'stable';
export type UpdateKind = 'release' | 'tag' | 'docker_build' | 'git_commit' | 'none';

export interface ReleaseAssetInfo {
  name: string;
  url: string;
  size: number;
  platform: 'windows' | 'macos' | 'linux' | 'archive' | 'other';
}

export interface UpdaterConfig {
  githubRepo: string;
  channel: UpdateChannel;
  dismissedKey: string | null;
}

export interface UpdateCheckResult {
  success: boolean;
  runtimeType: UpdaterRuntimeType;
  canAutoApply: boolean;
  autoApplyMethod: 'watchtower' | 'git_rebuild' | 'manual';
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

const VALID_REPO_RE = /^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/;
const CONFIG_FILE_NAME = 'updater_config.json';
const BOOT_TIMESTAMP = Date.now();

let cachedCheck: UpdateCheckResult | null = null;
let cachedAt = 0;
let isChecking = false;
let isApplying = false;
let currentStage = '';
let lastUpdaterError: string | null = null;
let backgroundTimer: ReturnType<typeof setInterval> | null = null;

function readPackageVersion(): string {
  try {
    const pkgPath = path.resolve(process.cwd(), 'package.json');
    if (fs.existsSync(pkgPath)) {
      const parsed = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
      if (parsed && typeof parsed.version === 'string' && parsed.version.trim() && parsed.version !== '0.0.0') {
        return parsed.version.trim();
      }
    }
  } catch {
    // ignore
  }
  return '1.0.0';
}

function readUmbrelManifestInfo(): { version?: string; repo?: string } {
  try {
    const ymlPath = path.resolve(process.cwd(), 'aethermap-aethermap', 'umbrel-app.yml');
    if (!fs.existsSync(ymlPath)) return {};
    const raw = fs.readFileSync(ymlPath, 'utf-8');
    const verMatch = raw.match(/^version:\s*["']?([^"'\r\n]+)["']?/m);
    const repoMatch = raw.match(/^repo:\s*["']?https?:\/\/github\.com\/([^"'\s\r\n]+)["']?/m);
    return {
      version: verMatch?.[1]?.trim(),
      repo: repoMatch?.[1]?.replace(/\.git$/i, '').trim(),
    };
  } catch {
    return {};
  }
}

function detectGitRemoteRepo(): string | null {
  try {
    const gitConfigPath = path.resolve(process.cwd(), '.git', 'config');
    if (!fs.existsSync(gitConfigPath)) return null;
    const raw = fs.readFileSync(gitConfigPath, 'utf-8');
    const match = raw.match(/github\.com[:/]([a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+?)(?:\.git)?[\s\r\n]/);
    if (match?.[1] && VALID_REPO_RE.test(match[1])) {
      return match[1];
    }
  } catch {
    // ignore
  }
  return null;
}

function getConfigPath(): string {
  const dir = getDataSubDir('data');
  return path.join(dir, CONFIG_FILE_NAME);
}

function getDefaultRepo(): string {
  const envRepo = (process.env.GITHUB_REPO || '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '');
  if (envRepo && VALID_REPO_RE.test(envRepo) && !envRepo.toUpperCase().includes('OWNER/REPO')) {
    return envRepo;
  }

  const manifestRepo = readUmbrelManifestInfo().repo;
  if (manifestRepo && VALID_REPO_RE.test(manifestRepo) && !manifestRepo.toUpperCase().includes('OWNER/REPO')) {
    return manifestRepo;
  }

  const gitRepo = detectGitRemoteRepo();
  if (gitRepo && VALID_REPO_RE.test(gitRepo)) {
    return gitRepo;
  }

  return 'svatowl-tech/Local-VTT';
}

export function getUpdaterConfig(): UpdaterConfig {
  const defaultChannel: UpdateChannel =
    process.env.UPDATE_CHANNEL === 'stable' ? 'stable' : 'all';

  const defaults: UpdaterConfig = {
    githubRepo: getDefaultRepo(),
    channel: defaultChannel,
    dismissedKey: null,
  };

  try {
    const cfgPath = getConfigPath();
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8'));
      const savedRepo =
        typeof parsed.githubRepo === 'string' &&
        VALID_REPO_RE.test(parsed.githubRepo.trim()) &&
        !parsed.githubRepo.toUpperCase().includes('OWNER/REPO')
          ? parsed.githubRepo.trim()
          : defaults.githubRepo;
      const savedChannel: UpdateChannel =
        parsed.channel === 'stable' || parsed.channel === 'all' ? parsed.channel : defaults.channel;
      const dismissedKey = typeof parsed.dismissedKey === 'string' ? parsed.dismissedKey : null;
      return {
        githubRepo: savedRepo,
        channel: savedChannel,
        dismissedKey,
      };
    }
  } catch {
    // fallback to defaults
  }

  return defaults;
}

export function saveUpdaterConfig(partial: Partial<UpdaterConfig>): UpdaterConfig {
  const current = getUpdaterConfig();
  const next: UpdaterConfig = { ...current };

  if (typeof partial.githubRepo === 'string') {
    const normalized = partial.githubRepo
      .trim()
      .replace(/^https?:\/\/github\.com\//i, '')
      .replace(/\.git$/i, '')
      .replace(/\/+$/, '');
    if (!VALID_REPO_RE.test(normalized)) {
      throw new Error('Некорректный формат репозитория GitHub. Используйте вид owner/repo.');
    }
    next.githubRepo = normalized;
  }

  if (partial.channel === 'all' || partial.channel === 'stable') {
    next.channel = partial.channel;
  }

  if (partial.dismissedKey !== undefined) {
    next.dismissedKey = typeof partial.dismissedKey === 'string' ? partial.dismissedKey.slice(0, 120) : null;
  }

  writeJsonAtomic(getConfigPath(), next);
  cachedCheck = null;
  cachedAt = 0;
  return next;
}

export function getCurrentVersionInfo(): {
  version: string;
  commit: string;
  buildTime: string;
  serverBuildId: string;
} {
  const envVer = (process.env.APP_VERSION || '').trim().replace(/^v/i, '');
  const version = envVer && envVer !== '0.0.0' ? envVer : readPackageVersion() || readUmbrelManifestInfo().version || '1.0.0';
  const commit = (process.env.APP_COMMIT || '').trim();
  const buildTime = (process.env.APP_BUILD_TIME || '').trim();
  const shortCommit = commit ? commit.slice(0, 7) : 'local';
  return {
    version,
    commit,
    buildTime,
    serverBuildId: `${version}:${shortCommit}:${BOOT_TIMESTAMP}`,
  };
}

function isRunningInDocker(): boolean {
  if (fs.existsSync('/.dockerenv')) return true;
  if (process.env.NODE_ENV === 'production' && process.env.DATA_DIR === '/app/data') return true;
  return false;
}

function detectRuntime(): {
  runtimeType: UpdaterRuntimeType;
  canAutoApply: boolean;
  autoApplyMethod: 'watchtower' | 'git_rebuild' | 'manual';
} {
  const inDocker = isRunningInDocker();
  const hasWatchtower = Boolean(
    (process.env.WATCHTOWER_API_URL || '').trim() &&
      (process.env.WATCHTOWER_HTTP_API_TOKEN || '').trim()
  );
  const isUmbrel = Boolean(
    process.env.UMBREL_APP_ID ||
      process.env.APP_SEED ||
      (inDocker && getDataRootDir() === '/app/data')
  );

  if (isUmbrel || inDocker) {
    return {
      runtimeType: isUmbrel ? 'umbrel' : 'docker',
      canAutoApply: hasWatchtower,
      autoApplyMethod: hasWatchtower ? 'watchtower' : 'manual',
    };
  }

  const hasGit = fs.existsSync(path.resolve(process.cwd(), '.git'));
  if (hasGit) {
    return {
      runtimeType: 'node_git',
      canAutoApply: true,
      autoApplyMethod: 'git_rebuild',
    };
  }

  return {
    runtimeType: 'node_standalone',
    canAutoApply: false,
    autoApplyMethod: 'manual',
  };
}

export function compareSemver(aRaw: string, bRaw: string): number {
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

function isSafeGithubAssetUrl(url: string): boolean {
  return (
    url.startsWith('https://github.com/') ||
    url.startsWith('https://objects.githubusercontent.com/') ||
    url.startsWith('https://release-assets.githubusercontent.com/')
  );
}

function classifyAssetPlatform(name: string): ReleaseAssetInfo['platform'] {
  const lower = name.toLowerCase();
  if (lower.endsWith('.msi') || lower.endsWith('.exe') || lower.includes('windows') || lower.includes('win64')) {
    return 'windows';
  }
  if (lower.endsWith('.dmg') || lower.endsWith('.app.tar.gz') || lower.includes('darwin') || lower.includes('macos')) {
    return 'macos';
  }
  if (lower.endsWith('.appimage') || lower.endsWith('.deb') || lower.endsWith('.rpm') || lower.includes('linux')) {
    return 'linux';
  }
  if (lower.endsWith('.zip') || lower.endsWith('.tar.gz')) {
    return 'archive';
  }
  return 'other';
}

async function fetchGithubJson(apiPath: string): Promise<any | null> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'AetherMap-Updater/1.0',
  };
  const token = (process.env.GITHUB_TOKEN || '').trim();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`https://api.github.com${apiPath}`, {
      headers,
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    clearTimeout(timer);
    return null;
  }
}

export async function checkForUpdates(force = false): Promise<UpdateCheckResult> {
  const now = Date.now();
  if (!force && cachedCheck && now - cachedAt < 10 * 60 * 1000) {
    return {
      ...cachedCheck,
      isUpdating: isApplying,
      updateStage: currentStage,
      lastError: lastUpdaterError,
    };
  }

  if (isChecking && cachedCheck) {
    return cachedCheck;
  }

  isChecking = true;
  try {
    const config = getUpdaterConfig();
    const current = getCurrentVersionInfo();
    const runtime = detectRuntime();
    const repo = config.githubRepo;
    const repoSlugLower = repo.toLowerCase();

    let latestVersion = current.version;
    let latestTag = `v${current.version}`;
    let latestCommit = current.commit;
    let latestBuildName = '';
    let releaseUrl = `https://github.com/${repo}/releases`;
    let releaseNotes = '';
    let publishedAt: string | null = null;
    let updateAvailable = false;
    let updateKind: UpdateKind = 'none';
    let updateKey = '';
    let assets: ReleaseAssetInfo[] = [];

    // 1. Check latest GitHub Release
    const latestRelease = await fetchGithubJson(`/repos/${repo}/releases/latest`);
    if (latestRelease && typeof latestRelease.tag_name === 'string') {
      const relVer = latestRelease.tag_name.replace(/^v/i, '').trim();
      latestTag = latestRelease.tag_name;
      latestVersion = relVer || current.version;
      releaseUrl =
        typeof latestRelease.html_url === 'string' && isSafeGithubAssetUrl(latestRelease.html_url)
          ? latestRelease.html_url
          : releaseUrl;
      releaseNotes = typeof latestRelease.body === 'string' ? latestRelease.body.slice(0, 4000) : '';
      publishedAt = typeof latestRelease.published_at === 'string' ? latestRelease.published_at : null;

      if (Array.isArray(latestRelease.assets)) {
        assets = latestRelease.assets
          .filter(
            (a: any) =>
              a &&
              typeof a.name === 'string' &&
              typeof a.browser_download_url === 'string' &&
              isSafeGithubAssetUrl(a.browser_download_url)
          )
          .map((a: any) => ({
            name: String(a.name),
            url: String(a.browser_download_url),
            size: Number(a.size) || 0,
            platform: classifyAssetPlatform(String(a.name)),
          }));
      }

      if (compareSemver(latestVersion, current.version) > 0) {
        updateAvailable = true;
        updateKind = 'release';
        updateKey = `release:${latestTag}`;
      }
    }

    // 2. Fallback to GitHub Tags if no release was newer
    if (!updateAvailable) {
      const tags = await fetchGithubJson(`/repos/${repo}/tags?per_page=5`);
      if (Array.isArray(tags) && tags.length > 0) {
        for (const t of tags) {
          if (t && typeof t.name === 'string' && /^v?\d+\.\d+\.\d+/.test(t.name)) {
            const tagVer = t.name.replace(/^v/i, '').trim();
            if (compareSemver(tagVer, current.version) > 0) {
              latestTag = t.name;
              latestVersion = tagVer;
              latestCommit = String(t.commit?.sha || latestCommit);
              releaseUrl = `https://github.com/${repo}/releases/tag/${encodeURIComponent(t.name)}`;
              updateAvailable = true;
              updateKind = 'tag';
              updateKey = `tag:${t.name}`;
              break;
            }
          }
        }
      }
    }

    // 3. Check latest successful CI Docker build / branch commit when channel === 'all'
    if (!updateAvailable && config.channel === 'all') {
      if (runtime.runtimeType === 'umbrel' || runtime.runtimeType === 'docker') {
        const runs = await fetchGithubJson(
          `/repos/${repo}/actions/workflows/docker-umbrel.yml/runs?status=completed&per_page=5`
        );
        const latestSuccess = Array.isArray(runs?.workflow_runs)
          ? runs.workflow_runs.find((r: any) => r && r.conclusion === 'success' && typeof r.head_sha === 'string')
          : null;

        if (latestSuccess && latestSuccess.head_sha) {
          const remoteSha = String(latestSuccess.head_sha);
          latestCommit = remoteSha;
          const runAtMs = latestSuccess.updated_at ? Date.parse(latestSuccess.updated_at) : 0;
          const buildAtMs = current.buildTime ? Date.parse(current.buildTime) : 0;
          const shaChanged = Boolean(current.commit && remoteSha !== current.commit);
          const isNewerTimestamp = !buildAtMs || !runAtMs || runAtMs > buildAtMs + 30_000;

          if (shaChanged && isNewerTimestamp) {
            updateAvailable = true;
            updateKind = 'docker_build';
            updateKey = `docker:${remoteSha.slice(0, 12)}`;
            latestBuildName = `Сборка main (${remoteSha.slice(0, 7)})`;
            publishedAt = latestSuccess.updated_at || publishedAt;
            releaseUrl =
              typeof latestSuccess.html_url === 'string' && isSafeGithubAssetUrl(latestSuccess.html_url)
                ? latestSuccess.html_url
                : releaseUrl;
            if (!releaseNotes) {
              releaseNotes = String(latestSuccess.display_title || 'Доступна новая Docker-сборка из основной ветки.');
            }
          }
        }
      } else if (runtime.runtimeType === 'node_git') {
        try {
          const { stdout: localHead } = await execFileAsync('git', ['rev-parse', 'HEAD'], {
            cwd: process.cwd(),
            timeout: 5000,
          });
          const localSha = localHead.trim();
          const commitInfo = await fetchGithubJson(`/repos/${repo}/commits/HEAD`);
          const remoteSha = typeof commitInfo?.sha === 'string' ? commitInfo.sha.trim() : '';
          if (localSha && remoteSha && localSha !== remoteSha) {
            latestCommit = remoteSha;
            updateAvailable = true;
            updateKind = 'git_commit';
            updateKey = `git:${remoteSha.slice(0, 12)}`;
            latestBuildName = `Коммит ${remoteSha.slice(0, 7)}`;
            publishedAt = commitInfo?.commit?.author?.date || publishedAt;
            if (!releaseNotes && typeof commitInfo?.commit?.message === 'string') {
              releaseNotes = commitInfo.commit.message.slice(0, 1000);
            }
          }
        } catch {
          // ignore git errors
        }
      }
    }

    const manualCommand =
      runtime.runtimeType === 'umbrel' || runtime.runtimeType === 'docker'
        ? `docker pull ghcr.io/${repoSlugLower}:latest && docker compose up -d`
        : runtime.runtimeType === 'node_git'
          ? 'git pull --ff-only && npm install && npm run build'
          : `https://github.com/${repo}/releases/latest`;

    const result: UpdateCheckResult = {
      success: true,
      runtimeType: runtime.runtimeType,
      canAutoApply: runtime.canAutoApply,
      autoApplyMethod: runtime.autoApplyMethod,
      githubRepo: repo,
      channel: config.channel,
      currentVersion: current.version,
      currentCommit: current.commit,
      currentBuildTime: current.buildTime,
      serverBuildId: current.serverBuildId,
      latestVersion,
      latestTag,
      latestCommit,
      latestBuildName,
      releaseUrl,
      releaseNotes,
      publishedAt,
      updateAvailable,
      updateKey,
      updateKind,
      isDismissed: Boolean(updateKey && config.dismissedKey === updateKey),
      isUpdating: isApplying,
      updateStage: currentStage,
      lastError: lastUpdaterError,
      lastCheckedAt: Date.now(),
      assets,
      manualCommand,
    };

    const previousKey = cachedCheck?.updateKey;
    cachedCheck = result;
    cachedAt = Date.now();

    if (result.updateAvailable && !result.isDismissed && result.updateKey !== previousKey) {
      broadcastWsEvent({
        type: 'UPDATER_AVAILABLE',
        update: result,
        timestamp: Date.now(),
      });
    }

    return result;
  } finally {
    isChecking = false;
  }
}

function setStage(stage: string, err: string | null = null): void {
  currentStage = stage;
  lastUpdaterError = err;
  broadcastWsEvent({
    type: 'UPDATER_STATUS',
    isUpdating: isApplying,
    updateStage: currentStage,
    lastError: lastUpdaterError,
    timestamp: Date.now(),
  });
}

export async function applyAutoUpdate(): Promise<{
  success: boolean;
  mode: 'watchtower' | 'git_rebuild' | 'manual';
  message: string;
  restarting: boolean;
}> {
  if (isApplying) {
    return {
      success: true,
      mode: detectRuntime().autoApplyMethod,
      message: currentStage || 'Обновление уже выполняется...',
      restarting: true,
    };
  }

  const runtime = detectRuntime();
  lastUpdaterError = null;

  if (runtime.autoApplyMethod === 'watchtower') {
    const watchtowerUrl = (process.env.WATCHTOWER_API_URL || '').trim();
    const watchtowerToken = (process.env.WATCHTOWER_HTTP_API_TOKEN || '').trim();
    if (!watchtowerUrl || !watchtowerToken) {
      throw new Error('Watchtower updater не настроен в переменных окружения.');
    }

    isApplying = true;
    setStage('Сохранение сессии и базы перед обновлением контейнера...');
    flushPersistenceToDisk();

    try {
      const targetUrl = watchtowerUrl.includes('?')
        ? `${watchtowerUrl}&async=true`
        : `${watchtowerUrl}?async=true`;

      setStage('Запрос загрузки нового образа Docker с GHCR...');
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      const res = await fetch(targetUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${watchtowerToken}`,
        },
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!res.ok && res.status !== 202) {
        const bodyText = await res.text().catch(() => '');
        throw new Error(`Watchtower ответил ошибкой (${res.status}): ${bodyText || 'неизвестная ошибка'}`);
      }

      setStage('Загрузка новой версии и перезапуск контейнера Umbrel/Docker...');
      return {
        success: true,
        mode: 'watchtower',
        message: 'Контейнер обновляется и скоро перезапустится автоматически.',
        restarting: true,
      };
    } catch (err: any) {
      // If Watchtower restarted us synchronously before returning, treat abort/ECONNRESET as restarting
      const msg = String(err?.message || err);
      if (err?.name === 'AbortError' || msg.includes('ECONNRESET') || msg.includes('fetch failed')) {
        setStage('Перезапуск контейнера с новой версией...');
        return {
          success: true,
          mode: 'watchtower',
          message: 'Контейнер перезапускается для применения обновления.',
          restarting: true,
        };
      }
      isApplying = false;
      setStage('', msg);
      throw err;
    }
  }

  if (runtime.autoApplyMethod === 'git_rebuild') {
    isApplying = true;
    setStage('Сохранение данных и получение обновлений из GitHub...');
    flushPersistenceToDisk();

    const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

    // Run async rebuild in background after sending HTTP response
    setImmediate(async () => {
      try {
        await execFileAsync('git', ['fetch', '--tags', 'origin'], { cwd: process.cwd(), timeout: 60000 });
        setStage('Применение новых коммитов (git pull)...');
        await execFileAsync('git', ['pull', '--ff-only'], { cwd: process.cwd(), timeout: 60000 });

        setStage('Обновление зависимостей...');
        await execFileAsync(npmCmd, ['install', '--no-audit', '--no-fund'], {
          cwd: process.cwd(),
          timeout: 180000,
        });

        setStage('Сборка новой версии приложения...');
        await execFileAsync(npmCmd, ['run', 'build'], {
          cwd: process.cwd(),
          timeout: 180000,
          env: { ...process.env, SKIP_TAURI_ICONS: 'true' },
        });

        setStage('Перезапуск сервера...');
        flushPersistenceToDisk();

        setTimeout(() => {
          // Spawn detached replacement if not under external process supervisor
          if (!process.env.PM2_HOME && !process.env.INVOCATION_ID) {
            try {
              const child = spawn(process.execPath, process.argv.slice(1), {
                cwd: process.cwd(),
                env: process.env,
                detached: true,
                stdio: 'ignore',
              });
              child.unref();
            } catch (spawnErr) {
              console.warn('[Updater] Detached respawn skipped:', spawnErr);
            }
          }
          process.exit(0);
        }, 600);
      } catch (err: any) {
        isApplying = false;
        const msg = err?.stderr || err?.message || String(err);
        setStage('', `Ошибка обновления: ${msg}`);
      }
    });

    return {
      success: true,
      mode: 'git_rebuild',
      message: 'Начато скачивание обновлений, пересборка и перезапуск сервера.',
      restarting: true,
    };
  }

  return {
    success: false,
    mode: 'manual',
    message: 'В текущем окружении не подключён контейнер-обновлятор. Используйте обновление через магазин Umbrel или команду Docker.',
    restarting: false,
  };
}

export function startUpdaterBackgroundMonitor(): void {
  if (backgroundTimer) return;
  // Initial check 12 seconds after boot, then every 15 minutes
  setTimeout(() => {
    checkForUpdates(false).catch(() => {});
  }, 12000).unref();

  backgroundTimer = setInterval(() => {
    checkForUpdates(true).catch(() => {});
  }, 15 * 60 * 1000);
  backgroundTimer.unref();
}

export function stopUpdaterBackgroundMonitor(): void {
  if (backgroundTimer) {
    clearInterval(backgroundTimer);
    backgroundTimer = null;
  }
}
