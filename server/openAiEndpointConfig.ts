import fs from 'fs';
import path from 'path';
import { getDataSubDir } from './dataDirConfig';
import { OpenAiModelItem } from '../src/types/polzaTypes';

export interface StoredAiEndpointProfile {
  baseUrl: string;
  apiKey?: string;
  model?: string;
}

export interface StoredAiEndpointConfig {
  enabled: boolean;
  text: StoredAiEndpointProfile;
  image: StoredAiEndpointProfile & { separateEndpoint: boolean };
  updatedAt?: number;
}

export interface PublicAiEndpointConfig {
  enabled: boolean;
  textBaseUrl: string;
  textModel: string;
  hasTextEnvKey: boolean;
  hasTextSavedKey: boolean;
  separateImageEndpoint: boolean;
  imageBaseUrl: string;
  imageModel: string;
  hasImageEnvKey: boolean;
  hasImageSavedKey: boolean;
  // Compatibility mirrors for older callers
  baseUrl: string;
  hasEnvKey: boolean;
  hasSavedKey: boolean;
  updatedAt?: number;
}

export interface ResolvedAiEndpoint {
  baseUrl: string;
  apiKey: string;
  model: string;
  isLocal: boolean;
}

const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';
const DEFAULT_TEXT_MODEL = 'gpt-4o-mini';
const DEFAULT_IMAGE_MODEL = 'gpt-image-1';

function getConfigFilePath(): string {
  const dir = getDataSubDir('data');
  return path.join(dir, 'ai-endpoint-config.json');
}

export function isValidHttpUrl(rawUrl?: string): boolean {
  const input = (rawUrl || '').trim();
  if (!input) return false;
  try {
    const parsed = new URL(input);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function normalizeOpenAiBaseUrl(rawUrl?: string): string {
  const input = (rawUrl || '').trim();
  if (!input) return '';

  let cleaned = input.replace(/\/+$/, '');
  cleaned = cleaned
    .replace(/\/chat\/completions$/i, '')
    .replace(/\/images\/generations$/i, '')
    .replace(/\/completions$/i, '')
    .replace(/\/models$/i, '')
    .replace(/\/api\/tags$/i, '')
    .replace(/\/+$/, '');

  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    const pathname = parsed.pathname.replace(/\/+$/, '');
    if (!pathname || pathname === '') {
      return `${parsed.origin}/v1`;
    }
    return `${parsed.origin}${pathname}`;
  } catch {
    return '';
  }
}

export function readStoredAiConfig(): StoredAiEndpointConfig {
  const fallback: StoredAiEndpointConfig = {
    enabled: false,
    text: { baseUrl: '', apiKey: '', model: DEFAULT_TEXT_MODEL },
    image: { separateEndpoint: false, baseUrl: '', apiKey: '', model: DEFAULT_IMAGE_MODEL },
  };

  try {
    const filePath = getConfigFilePath();
    if (!fs.existsSync(filePath)) return fallback;

    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return fallback;

    // New structured format
    if (parsed.text && typeof parsed.text === 'object') {
      return {
        enabled: Boolean(parsed.enabled),
        text: {
          baseUrl: typeof parsed.text.baseUrl === 'string' ? parsed.text.baseUrl.trim() : '',
          apiKey: typeof parsed.text.apiKey === 'string' ? parsed.text.apiKey.trim() : '',
          model: typeof parsed.text.model === 'string' ? parsed.text.model.trim() || DEFAULT_TEXT_MODEL : DEFAULT_TEXT_MODEL,
        },
        image: {
          separateEndpoint: Boolean(parsed.image?.separateEndpoint),
          baseUrl: typeof parsed.image?.baseUrl === 'string' ? parsed.image.baseUrl.trim() : '',
          apiKey: typeof parsed.image?.apiKey === 'string' ? parsed.image.apiKey.trim() : '',
          model: typeof parsed.image?.model === 'string' ? parsed.image.model.trim() || DEFAULT_IMAGE_MODEL : DEFAULT_IMAGE_MODEL,
        },
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
      };
    }

    // Legacy flat format migration (read-only migration, keeps enabled false unless configured)
    const legacyBaseUrl = typeof parsed.baseUrl === 'string' ? parsed.baseUrl.trim() : '';
    const legacyApiKey = typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '';
    const legacyTextModel = typeof parsed.textModel === 'string' ? parsed.textModel.trim() : '';
    const legacyImageModel = typeof parsed.imageModel === 'string' ? parsed.imageModel.trim() : '';

    return {
      enabled: Boolean(parsed.enabled ?? (legacyBaseUrl || legacyApiKey ? true : false)),
      text: {
        baseUrl: legacyBaseUrl,
        apiKey: legacyApiKey,
        model: legacyTextModel || DEFAULT_TEXT_MODEL,
      },
      image: {
        separateEndpoint: false,
        baseUrl: '',
        apiKey: '',
        model: legacyImageModel || DEFAULT_IMAGE_MODEL,
      },
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch (err) {
    console.warn('[AiEndpointConfig] Failed to read stored config:', err);
    return fallback;
  }
}

export interface StoredAiConfigUpdateInput {
  enabled?: boolean;
  textBaseUrl?: string;
  textApiKey?: string;
  clearTextApiKey?: boolean;
  textModel?: string;
  separateImageEndpoint?: boolean;
  imageBaseUrl?: string;
  imageApiKey?: string;
  clearImageApiKey?: boolean;
  imageModel?: string;
  // Legacy flat fields
  baseUrl?: string;
  apiKey?: string;
}

export function writeStoredAiConfig(update: StoredAiConfigUpdateInput): StoredAiEndpointConfig {
  const current = readStoredAiConfig();

  const rawTextBase =
    update.textBaseUrl !== undefined
      ? update.textBaseUrl.trim()
      : update.baseUrl !== undefined
      ? update.baseUrl.trim()
      : current.text.baseUrl;

  if (rawTextBase && !normalizeOpenAiBaseUrl(rawTextBase)) {
    throw new Error('Некорректный URL для текстового API. Используйте адрес, начинающийся с http:// или https://');
  }

  const rawImageBase =
    update.imageBaseUrl !== undefined ? update.imageBaseUrl.trim() : current.image.baseUrl;

  if (rawImageBase && !normalizeOpenAiBaseUrl(rawImageBase)) {
    throw new Error('Некорректный URL для API изображений. Используйте адрес, начинающийся с http:// или https://');
  }

  let nextTextKey = current.text.apiKey || '';
  if (update.clearTextApiKey) {
    nextTextKey = '';
  } else if (typeof update.textApiKey === 'string' && update.textApiKey.trim() !== '') {
    nextTextKey = update.textApiKey.trim();
  } else if (typeof update.apiKey === 'string' && update.apiKey.trim() !== '') {
    nextTextKey = update.apiKey.trim();
  }

  let nextImageKey = current.image.apiKey || '';
  if (update.clearImageApiKey) {
    nextImageKey = '';
  } else if (typeof update.imageApiKey === 'string' && update.imageApiKey.trim() !== '') {
    nextImageKey = update.imageApiKey.trim();
  }

  const next: StoredAiEndpointConfig = {
    enabled: update.enabled !== undefined ? Boolean(update.enabled) : current.enabled,
    text: {
      baseUrl: rawTextBase ? normalizeOpenAiBaseUrl(rawTextBase) : '',
      apiKey: nextTextKey,
      model:
        update.textModel !== undefined
          ? update.textModel.trim() || DEFAULT_TEXT_MODEL
          : current.text.model || DEFAULT_TEXT_MODEL,
    },
    image: {
      separateEndpoint:
        update.separateImageEndpoint !== undefined
          ? Boolean(update.separateImageEndpoint)
          : current.image.separateEndpoint,
      baseUrl: rawImageBase ? normalizeOpenAiBaseUrl(rawImageBase) : '',
      apiKey: nextImageKey,
      model:
        update.imageModel !== undefined
          ? update.imageModel.trim() || DEFAULT_IMAGE_MODEL
          : current.image.model || DEFAULT_IMAGE_MODEL,
    },
    updatedAt: Date.now(),
  };

  try {
    const filePath = getConfigFilePath();
    fs.writeFileSync(filePath, JSON.stringify(next, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[AiEndpointConfig] Failed to write stored config:', err);
    throw new Error('Не удалось сохранить настройки ИИ на диск');
  }
  return next;
}

function getEnvTextApiKey(): string {
  return (process.env.OPENAI_API_KEY || process.env.AI_API_KEY || '').trim();
}

function getEnvImageApiKey(): string {
  return (
    process.env.OPENAI_IMAGE_API_KEY ||
    process.env.AI_IMAGE_API_KEY ||
    getEnvTextApiKey()
  ).trim();
}

export function isLikelyLocalEndpoint(baseUrl: string): boolean {
  const lower = baseUrl.toLowerCase();
  return (
    lower.includes('localhost') ||
    lower.includes('127.0.0.1') ||
    lower.includes('0.0.0.0') ||
    lower.includes('host.docker.internal') ||
    lower.includes('192.168.') ||
    lower.includes('10.') ||
    lower.includes(':11434') ||
    lower.includes(':8080') ||
    lower.includes(':1234') ||
    lower.includes('ollama') ||
    lower.includes('llamacpp')
  );
}

export function resolveBaseUrl(customBaseUrl?: string): string {
  const stored = readStoredAiConfig();
  const raw =
    customBaseUrl ||
    stored.text.baseUrl ||
    process.env.OPENAI_BASE_URL ||
    process.env.AI_BASE_URL ||
    DEFAULT_OPENAI_BASE_URL;
  return normalizeOpenAiBaseUrl(raw) || DEFAULT_OPENAI_BASE_URL;
}

export function resolveApiKey(customApiKey?: string): string {
  const stored = readStoredAiConfig();
  return (customApiKey || stored.text.apiKey || getEnvTextApiKey()).trim();
}

export function resolveTextEndpoint(override?: {
  baseUrl?: string;
  apiKey?: string;
  model?: string;
}): ResolvedAiEndpoint {
  const stored = readStoredAiConfig();
  const baseUrl =
    normalizeOpenAiBaseUrl(
      override?.baseUrl ||
        stored.text.baseUrl ||
        process.env.OPENAI_BASE_URL ||
        process.env.AI_BASE_URL ||
        DEFAULT_OPENAI_BASE_URL
    ) || DEFAULT_OPENAI_BASE_URL;
  const apiKey = (override?.apiKey || stored.text.apiKey || getEnvTextApiKey()).trim();
  const model = (override?.model || stored.text.model || DEFAULT_TEXT_MODEL).trim();
  return {
    baseUrl,
    apiKey,
    model,
    isLocal: isLikelyLocalEndpoint(baseUrl),
  };
}

export function resolveImageEndpoint(override?: {
  baseUrl?: string;
  apiKey?: string;
  model?: string;
}): ResolvedAiEndpoint {
  const stored = readStoredAiConfig();
  const useSeparate = stored.image.separateEndpoint;
  const rawBase =
    override?.baseUrl ||
    (useSeparate ? stored.image.baseUrl : '') ||
    stored.text.baseUrl ||
    process.env.OPENAI_IMAGE_BASE_URL ||
    process.env.OPENAI_BASE_URL ||
    process.env.AI_BASE_URL ||
    DEFAULT_OPENAI_BASE_URL;
  const baseUrl = normalizeOpenAiBaseUrl(rawBase) || DEFAULT_OPENAI_BASE_URL;

  const apiKey = (
    override?.apiKey ||
    (useSeparate && stored.image.apiKey ? stored.image.apiKey : stored.text.apiKey) ||
    getEnvImageApiKey()
  ).trim();

  const model = (override?.model || stored.image.model || DEFAULT_IMAGE_MODEL).trim();
  return {
    baseUrl,
    apiKey,
    model,
    isLocal: isLikelyLocalEndpoint(baseUrl),
  };
}

export function getPublicAiConfig(config?: StoredAiEndpointConfig): PublicAiEndpointConfig {
  const stored = config || readStoredAiConfig();
  const textResolved = resolveTextEndpoint();
  const imageResolved = resolveImageEndpoint();

  const hasTextEnvKey = Boolean(getEnvTextApiKey());
  const hasTextSavedKey = Boolean(stored.text.apiKey && stored.text.apiKey.trim());
  const hasImageEnvKey = Boolean(getEnvImageApiKey());
  const hasImageSavedKey = stored.image.separateEndpoint
    ? Boolean(stored.image.apiKey && stored.image.apiKey.trim())
    : hasTextSavedKey;

  return {
    enabled: Boolean(stored.enabled),
    textBaseUrl: textResolved.baseUrl,
    textModel: stored.text.model || DEFAULT_TEXT_MODEL,
    hasTextEnvKey,
    hasTextSavedKey,
    separateImageEndpoint: Boolean(stored.image.separateEndpoint),
    imageBaseUrl: stored.image.separateEndpoint
      ? stored.image.baseUrl || imageResolved.baseUrl
      : textResolved.baseUrl,
    imageModel: stored.image.model || DEFAULT_IMAGE_MODEL,
    hasImageEnvKey,
    hasImageSavedKey,
    baseUrl: textResolved.baseUrl,
    hasEnvKey: hasTextEnvKey,
    hasSavedKey: hasTextSavedKey,
    updatedAt: stored.updatedAt,
  };
}

export function buildAuthHeaders(apiKey?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey && apiKey.trim()) {
    headers.Authorization = `Bearer ${apiKey.trim()}`;
  }
  return headers;
}

function getOrigin(baseUrl: string): string {
  try {
    return new URL(baseUrl).origin;
  } catch {
    return baseUrl.replace(/\/v1$/i, '');
  }
}

export async function fetchOpenAiModels(
  customBaseUrl?: string,
  customApiKey?: string,
  target: 'text' | 'image' = 'text'
): Promise<{
  success: boolean;
  baseUrl: string;
  models: OpenAiModelItem[];
  source: 'openai_models' | 'ollama_tags' | 'error';
  error?: string;
}> {
  const resolved =
    target === 'image'
      ? resolveImageEndpoint({ baseUrl: customBaseUrl, apiKey: customApiKey })
      : resolveTextEndpoint({ baseUrl: customBaseUrl, apiKey: customApiKey });

  const { baseUrl, apiKey } = resolved;
  if (!isValidHttpUrl(baseUrl)) {
    return {
      success: false,
      baseUrl,
      models: [],
      source: 'error',
      error: 'Укажите корректный HTTP/HTTPS адрес сервера.',
    };
  }

  const headers: Record<string, string> = {};
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  // 1. Try standard OpenAI /v1/models
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const res = await fetch(`${baseUrl}/models`, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const payload: any = await res.json();
      const rawList: any[] = Array.isArray(payload?.data)
        ? payload.data
        : Array.isArray(payload?.models)
        ? payload.models
        : Array.isArray(payload)
        ? payload
        : [];

      const models: OpenAiModelItem[] = rawList
        .map((m: any) => {
          const id = String(m?.id || m?.name || m?.model || '').trim();
          if (!id) return null;
          return {
            id,
            name: String(m?.name || id),
            provider: String(m?.owned_by || m?.provider || 'Custom API'),
            description: m?.description ? String(m.description) : undefined,
          };
        })
        .filter(Boolean) as OpenAiModelItem[];

      if (models.length > 0) {
        models.sort((a, b) => a.id.localeCompare(b.id));
        return { success: true, baseUrl, models, source: 'openai_models' };
      }
    } else if (res.status === 401 || res.status === 403) {
      return {
        success: false,
        baseUrl,
        models: [],
        source: 'error',
        error: `Доступ отклонен (HTTP ${res.status}). Проверьте API-ключ.`,
      };
    }
  } catch {
    // Fall through to Ollama native /api/tags attempt
  }

  // 2. Fallback to native Ollama /api/tags endpoint
  try {
    const origin = getOrigin(baseUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(`${origin}/api/tags`, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const payload: any = await res.json();
      const rawModels: any[] = Array.isArray(payload?.models) ? payload.models : [];
      const models: OpenAiModelItem[] = rawModels
        .map((m: any) => {
          const id = String(m?.name || m?.model || '').trim();
          if (!id) return null;
          const sizeGb =
            typeof m?.size === 'number' ? `${(m.size / (1024 * 1024 * 1024)).toFixed(1)} GB` : '';
          const family = m?.details?.family || 'Ollama';
          return {
            id,
            name: id,
            provider: String(family),
            description: sizeGb ? `Локальная модель Ollama (${sizeGb})` : 'Локальная модель Ollama',
          };
        })
        .filter(Boolean) as OpenAiModelItem[];

      if (models.length > 0) {
        return { success: true, baseUrl, models, source: 'ollama_tags' };
      }
    }
  } catch (err: any) {
    return {
      success: false,
      baseUrl,
      models: [],
      source: 'error',
      error: `Не удалось подключиться к ${baseUrl}: ${err?.name === 'AbortError' ? 'таймаут ожидания' : err?.message || 'ошибка сети'}`,
    };
  }

  return {
    success: false,
    baseUrl,
    models: [],
    source: 'error',
    error: `Сервер ${baseUrl} не вернул список моделей (проверьте адрес, ключ или доступность).`,
  };
}

export async function testAiEndpointConnection(
  target: 'text' | 'image',
  override?: { baseUrl?: string; apiKey?: string; model?: string }
): Promise<{
  success: boolean;
  target: 'text' | 'image';
  baseUrl: string;
  latencyMs: number;
  modelsCount: number;
  source?: string;
  error?: string;
}> {
  const startedAt = Date.now();
  const result = await fetchOpenAiModels(override?.baseUrl, override?.apiKey, target);
  const latencyMs = Date.now() - startedAt;
  return {
    success: result.success,
    target,
    baseUrl: result.baseUrl,
    latencyMs,
    modelsCount: result.models.length,
    source: result.source,
    error: result.error,
  };
}
