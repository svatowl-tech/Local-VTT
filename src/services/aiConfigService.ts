import { useEffect, useState } from 'react';
import type { OpenAiModelItem } from '../types/polzaTypes';

export type AiAssistTask =
  | 'scene_title'
  | 'scene_description'
  | 'map_metadata'
  | 'session_summary'
  | 'master_notes'
  | 'quest_hooks'
  | 'npc_dialogue'
  | 'combat_description'
  | 'atmosphere'
  | 'lore_translate'
  | 'lore_summarize'
  | 'art_prompt';

export interface PublicAiConfig {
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
  updatedAt?: number;
}

export interface AiConfigSavePayload {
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
}

export interface AiTestConnectionResult {
  success: boolean;
  target: 'text' | 'image';
  baseUrl: string;
  latencyMs: number;
  modelsCount: number;
  source?: string;
  error?: string;
}

export interface AiAssistResult<T = any> {
  success: boolean;
  task: AiAssistTask;
  text?: string;
  data?: T;
  error?: string;
}

const DEFAULT_CONFIG: PublicAiConfig = {
  enabled: false,
  textBaseUrl: 'https://api.openai.com/v1',
  textModel: 'gpt-4o-mini',
  hasTextEnvKey: false,
  hasTextSavedKey: false,
  separateImageEndpoint: false,
  imageBaseUrl: 'https://api.openai.com/v1',
  imageModel: 'gpt-image-1',
  hasImageEnvKey: false,
  hasImageSavedKey: false,
};

let cachedConfig: PublicAiConfig = { ...DEFAULT_CONFIG };
let isLoaded = false;
let inflightLoad: Promise<PublicAiConfig> | null = null;
const listeners = new Set<(cfg: PublicAiConfig) => void>();
const openSettingsListeners = new Set<() => void>();

function notifyListeners() {
  for (const fn of listeners) {
    try {
      fn(cachedConfig);
    } catch {
      // ignore subscriber errors
    }
  }
}

export function getCachedAiConfig(): PublicAiConfig {
  return cachedConfig;
}

export function isAiEnabledNow(): boolean {
  return Boolean(cachedConfig.enabled);
}

export async function refreshAiConfig(): Promise<PublicAiConfig> {
  if (inflightLoad) return inflightLoad;
  inflightLoad = (async () => {
    try {
      const res = await fetch('/api/ai/config');
      const data = await res.json();
      if (res.ok && data && data.success) {
        cachedConfig = {
          enabled: Boolean(data.enabled),
          textBaseUrl: data.textBaseUrl || data.baseUrl || DEFAULT_CONFIG.textBaseUrl,
          textModel: data.textModel || DEFAULT_CONFIG.textModel,
          hasTextEnvKey: Boolean(data.hasTextEnvKey ?? data.hasEnvKey),
          hasTextSavedKey: Boolean(data.hasTextSavedKey ?? data.hasSavedKey),
          separateImageEndpoint: Boolean(data.separateImageEndpoint),
          imageBaseUrl: data.imageBaseUrl || data.textBaseUrl || DEFAULT_CONFIG.imageBaseUrl,
          imageModel: data.imageModel || DEFAULT_CONFIG.imageModel,
          hasImageEnvKey: Boolean(data.hasImageEnvKey ?? data.hasEnvKey),
          hasImageSavedKey: Boolean(data.hasImageSavedKey ?? data.hasSavedKey),
          updatedAt: data.updatedAt,
        };
        isLoaded = true;
        notifyListeners();
      }
    } catch (err) {
      console.warn('[aiConfigService] Failed to load AI config:', err);
    } finally {
      inflightLoad = null;
    }
    return cachedConfig;
  })();
  return inflightLoad;
}

export async function saveAiConfig(payload: AiConfigSavePayload): Promise<PublicAiConfig> {
  const res = await fetch('/api/ai/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'Не удалось сохранить настройки ИИ');
  }
  cachedConfig = {
    enabled: Boolean(data.enabled),
    textBaseUrl: data.textBaseUrl || data.baseUrl || DEFAULT_CONFIG.textBaseUrl,
    textModel: data.textModel || DEFAULT_CONFIG.textModel,
    hasTextEnvKey: Boolean(data.hasTextEnvKey),
    hasTextSavedKey: Boolean(data.hasTextSavedKey),
    separateImageEndpoint: Boolean(data.separateImageEndpoint),
    imageBaseUrl: data.imageBaseUrl || data.textBaseUrl || DEFAULT_CONFIG.imageBaseUrl,
    imageModel: data.imageModel || DEFAULT_CONFIG.imageModel,
    hasImageEnvKey: Boolean(data.hasImageEnvKey),
    hasImageSavedKey: Boolean(data.hasImageSavedKey),
    updatedAt: data.updatedAt,
  };
  isLoaded = true;
  notifyListeners();
  return cachedConfig;
}

export async function testAiConnection(
  target: 'text' | 'image',
  override?: { baseUrl?: string; apiKey?: string; model?: string }
): Promise<AiTestConnectionResult> {
  const res = await fetch('/api/ai/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ target, ...override }),
  });
  const data = await res.json();
  return {
    success: Boolean(data?.success),
    target,
    baseUrl: data?.baseUrl || override?.baseUrl || '',
    latencyMs: Number(data?.latencyMs || 0),
    modelsCount: Number(data?.modelsCount || 0),
    source: data?.source,
    error: data?.error,
  };
}

export async function fetchModelsForTarget(
  target: 'text' | 'image',
  override?: { baseUrl?: string; apiKey?: string }
): Promise<{ success: boolean; models: OpenAiModelItem[]; source?: string; error?: string }> {
  const res = await fetch('/api/ai/models', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ target, ...override }),
  });
  const data = await res.json();
  return {
    success: Boolean(data?.success),
    models: Array.isArray(data?.models) ? data.models : [],
    source: data?.source,
    error: data?.error,
  };
}

export async function runAiAssist<T = any>(
  task: AiAssistTask,
  context: Record<string, any>,
  options?: { targetLanguage?: string; signal?: AbortSignal } | AbortSignal
): Promise<AiAssistResult<T>> {
  const signal = options instanceof AbortSignal ? options : options?.signal;
  const targetLanguage = options instanceof AbortSignal ? undefined : options?.targetLanguage;

  if (!cachedConfig.enabled) {
    return {
      success: false,
      task,
      error: 'ИИ-функции выключены. Включите их в настройках «ИИ-провайдер (Custom API)».',
    };
  }
  const res = await fetch('/api/ai/assist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      task,
      context,
      targetLanguage,
    }),
    signal,
  });
  const data = await res.json();
  if (!res.ok) {
    return {
      success: false,
      task,
      error: data?.error || `Ошибка сервера (${res.status})`,
    };
  }
  return data as AiAssistResult<T>;
}

export function requestOpenAiSettings(): void {
  for (const fn of openSettingsListeners) {
    try {
      fn();
    } catch {
      // ignore
    }
  }
}

export function subscribeOpenAiSettings(handler: () => void): () => void {
  openSettingsListeners.add(handler);
  return () => {
    openSettingsListeners.delete(handler);
  };
}

export function useAiConfig(): {
  config: PublicAiConfig;
  isAiEnabled: boolean;
  isLoaded: boolean;
  refresh: () => Promise<PublicAiConfig>;
  openSettings: () => void;
} {
  const [cfg, setCfg] = useState<PublicAiConfig>(cachedConfig);
  const [loaded, setLoaded] = useState<boolean>(isLoaded);

  useEffect(() => {
    const onUpdate = (next: PublicAiConfig) => {
      setCfg(next);
      setLoaded(true);
    };
    listeners.add(onUpdate);
    if (!isLoaded) {
      void refreshAiConfig().then(() => {
        setLoaded(true);
      });
    }
    return () => {
      listeners.delete(onUpdate);
    };
  }, []);

  return {
    config: cfg,
    isAiEnabled: Boolean(cfg.enabled),
    isLoaded: loaded,
    refresh: refreshAiConfig,
    openSettings: requestOpenAiSettings,
  };
}
