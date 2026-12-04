import fs from 'fs';
import path from 'path';
import { getDataSubDir } from './dataDirConfig';
import { OpenAiModelItem } from '../src/types/polzaTypes';

export interface StoredAiEndpointConfig {
  baseUrl: string;
  apiKey?: string;
  textModel?: string;
  imageModel?: string;
  updatedAt?: number;
}

const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';

function getConfigFilePath(): string {
  const dir = getDataSubDir('data');
  return path.join(dir, 'ai-endpoint-config.json');
}

export function readStoredAiConfig(): StoredAiEndpointConfig {
  try {
    const filePath = getConfigFilePath();
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return {
          baseUrl: typeof parsed.baseUrl === 'string' ? parsed.baseUrl.trim() : '',
          apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '',
          textModel: typeof parsed.textModel === 'string' ? parsed.textModel.trim() : '',
          imageModel: typeof parsed.imageModel === 'string' ? parsed.imageModel.trim() : '',
          updatedAt: parsed.updatedAt || Date.now(),
        };
      }
    }
  } catch (err) {
    console.warn('[OpenAiConfig] Failed to read stored config:', err);
  }
  return { baseUrl: '' };
}

export function writeStoredAiConfig(update: Partial<StoredAiEndpointConfig>): StoredAiEndpointConfig {
  const current = readStoredAiConfig();
  const next: StoredAiEndpointConfig = {
    baseUrl: update.baseUrl !== undefined ? update.baseUrl.trim() : current.baseUrl,
    apiKey: update.apiKey !== undefined ? update.apiKey.trim() : current.apiKey,
    textModel: update.textModel !== undefined ? update.textModel.trim() : current.textModel,
    imageModel: update.imageModel !== undefined ? update.imageModel.trim() : current.imageModel,
    updatedAt: Date.now(),
  };

  try {
    const filePath = getConfigFilePath();
    fs.writeFileSync(filePath, JSON.stringify(next, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[OpenAiConfig] Failed to write stored config:', err);
  }
  return next;
}

/**
 * Normalizes any OpenAI-compatible base URL:
 * - http://localhost:11434 -> http://localhost:11434/v1
 * - http://localhost:8080 -> http://localhost:8080/v1
 * - https://api.openai.com/v1/chat/completions -> https://api.openai.com/v1
 * - https://openrouter.ai/api/v1 -> https://openrouter.ai/api/v1
 */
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
    const pathname = parsed.pathname.replace(/\/+$/, '');
    if (!pathname || pathname === '') {
      return `${parsed.origin}/v1`;
    }
    return `${parsed.origin}${pathname}`;
  } catch {
    return cleaned;
  }
}

export function resolveBaseUrl(customBaseUrl?: string): string {
  const stored = readStoredAiConfig();
  const raw =
    customBaseUrl ||
    stored.baseUrl ||
    process.env.OPENAI_BASE_URL ||
    process.env.AI_BASE_URL ||
    DEFAULT_OPENAI_BASE_URL;
  return normalizeOpenAiBaseUrl(raw) || DEFAULT_OPENAI_BASE_URL;
}

export function resolveApiKey(customApiKey?: string): string {
  const stored = readStoredAiConfig();
  return (
    customApiKey ||
    stored.apiKey ||
    process.env.OPENAI_API_KEY ||
    process.env.AI_API_KEY ||
    process.env.POLZA_AI_API_KEY ||
    ''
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
  customApiKey?: string
): Promise<{
  success: boolean;
  baseUrl: string;
  models: OpenAiModelItem[];
  source: 'openai_models' | 'ollama_tags' | 'error';
  error?: string;
}> {
  const baseUrl = resolveBaseUrl(customBaseUrl);
  const apiKey = resolveApiKey(customApiKey);
  const headers: Record<string, string> = {};
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  // 1. Try standard OpenAI /v1/models (supported by OpenAI, OpenRouter, Ollama >=0.1.24, llama.cpp, LM Studio, vLLM)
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
            provider: String(m?.owned_by || m?.provider || 'OpenAI Compatible'),
            description: m?.description ? String(m.description) : undefined,
          };
        })
        .filter(Boolean) as OpenAiModelItem[];

      if (models.length > 0) {
        models.sort((a, b) => a.id.localeCompare(b.id));
        return { success: true, baseUrl, models, source: 'openai_models' };
      }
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
      error: `Не удалось загрузить список моделей с ${baseUrl}: ${err?.message || 'ошибка сети'}`,
    };
  }

  return {
    success: false,
    baseUrl,
    models: [],
    source: 'error',
    error: `Эндпоинт ${baseUrl} не вернул список моделей (проверьте URL, ключ или запущен ли сервер).`,
  };
}
