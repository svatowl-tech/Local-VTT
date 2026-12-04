import {
  PolzaEntityContext,
  PolzaArtStylePreset,
  PolzaGenerateRequest,
  PolzaGenerateResponse,
  PolzaModelInfo,
  PolzaImageSize,
  PolzaStatusResponse,
  OpenAiModelItem,
  PolzaTextModelInfo,
} from '../types/polzaTypes';

const STORAGE_KEY_LEGACY_POLZA_KEY = 'aethermap_polza_api_key';
const STORAGE_KEY_LEGACY_POLZA_MODEL = 'aethermap_polza_model';
const STORAGE_KEY_AI_BASE_URL = 'aethermap_ai_base_url';
const STORAGE_KEY_AI_API_KEY = 'aethermap_ai_api_key';
const STORAGE_KEY_AI_TEXT_MODEL = 'aethermap_ai_text_model';
const STORAGE_KEY_AI_IMAGE_MODEL = 'aethermap_ai_image_model';
const STORAGE_KEY_POLZA_STYLE = 'aethermap_polza_style';

export interface AiServerConfigInfo {
  success: boolean;
  baseUrl: string;
  textModel: string;
  imageModel: string;
  hasEnvKey: boolean;
  hasSavedKey: boolean;
}

export interface EndpointModelsResult {
  success: boolean;
  baseUrl: string;
  models: OpenAiModelItem[];
  source: 'openai_models' | 'ollama_tags' | 'error';
  error?: string;
  fallbackTextModels: PolzaTextModelInfo[];
  fallbackImageModels: PolzaModelInfo[];
}

export const DEFAULT_ENDPOINT_PRESETS: { id: string; label: string; url: string; hint: string }[] = [
  { id: 'ollama', label: 'Ollama', url: 'http://localhost:11434/v1', hint: 'Локально без ключа' },
  { id: 'llamacpp', label: 'llama.cpp', url: 'http://localhost:8080/v1', hint: 'Локальный сервер' },
  { id: 'lmstudio', label: 'LM Studio', url: 'http://localhost:1234/v1', hint: 'Локально' },
  { id: 'openai', label: 'OpenAI', url: 'https://api.openai.com/v1', hint: 'Облако (нужен ключ)' },
  { id: 'openrouter', label: 'OpenRouter', url: 'https://openrouter.ai/api/v1', hint: 'Облако (нужен ключ)' },
];

export class PolzaService {
  public getStoredBaseUrl(): string {
    return localStorage.getItem(STORAGE_KEY_AI_BASE_URL) || '';
  }

  public setStoredBaseUrl(baseUrl: string): void {
    const trimmed = (baseUrl || '').trim();
    if (trimmed) {
      localStorage.setItem(STORAGE_KEY_AI_BASE_URL, trimmed);
    } else {
      localStorage.removeItem(STORAGE_KEY_AI_BASE_URL);
    }
  }

  public getStoredApiKey(): string {
    return (
      localStorage.getItem(STORAGE_KEY_AI_API_KEY) ||
      localStorage.getItem(STORAGE_KEY_LEGACY_POLZA_KEY) ||
      ''
    );
  }

  public setStoredApiKey(key: string): void {
    const trimmed = (key || '').trim();
    if (trimmed) {
      localStorage.setItem(STORAGE_KEY_AI_API_KEY, trimmed);
    } else {
      localStorage.removeItem(STORAGE_KEY_AI_API_KEY);
      localStorage.removeItem(STORAGE_KEY_LEGACY_POLZA_KEY);
    }
  }

  public getStoredTextModel(): string {
    return localStorage.getItem(STORAGE_KEY_AI_TEXT_MODEL) || 'gpt-4o-mini';
  }

  public setStoredTextModel(model: string): void {
    const trimmed = (model || '').trim();
    if (trimmed) {
      localStorage.setItem(STORAGE_KEY_AI_TEXT_MODEL, trimmed);
    } else {
      localStorage.removeItem(STORAGE_KEY_AI_TEXT_MODEL);
    }
  }

  public getStoredImageModel(): string {
    const saved =
      localStorage.getItem(STORAGE_KEY_AI_IMAGE_MODEL) ||
      localStorage.getItem(STORAGE_KEY_LEGACY_POLZA_MODEL) ||
      '';
    if (!saved || saved === 'tongyi-mai/z-image') {
      return 'gpt-image-1';
    }
    return saved;
  }

  public setStoredImageModel(model: string): void {
    const trimmed = (model || '').trim();
    if (trimmed) {
      localStorage.setItem(STORAGE_KEY_AI_IMAGE_MODEL, trimmed);
    } else {
      localStorage.removeItem(STORAGE_KEY_AI_IMAGE_MODEL);
    }
  }

  public getStoredModel(): string {
    return this.getStoredImageModel();
  }

  public setStoredModel(model: string): void {
    this.setStoredImageModel(model);
  }

  public getStoredStyle(): PolzaArtStylePreset {
    return (localStorage.getItem(STORAGE_KEY_POLZA_STYLE) as PolzaArtStylePreset) || 'dnd_cinematic';
  }

  public setStoredStyle(style: PolzaArtStylePreset): void {
    localStorage.setItem(STORAGE_KEY_POLZA_STYLE, style);
  }

  /**
   * Read saved AI endpoint defaults from backend (without exposing raw server secrets)
   */
  public async getServerConfig(): Promise<AiServerConfigInfo> {
    try {
      const res = await fetch('/api/ai/config');
      const data = await res.json();
      if (data && data.success) {
        return {
          success: true,
          baseUrl: data.baseUrl || 'https://api.openai.com/v1',
          textModel: data.textModel || 'gpt-4o-mini',
          imageModel: data.imageModel || 'gpt-image-1',
          hasEnvKey: Boolean(data.hasEnvKey),
          hasSavedKey: Boolean(data.hasSavedKey),
        };
      }
    } catch (e) {
      console.warn('[AiService] Failed to read server AI config:', e);
    }
    return {
      success: false,
      baseUrl: 'https://api.openai.com/v1',
      textModel: 'gpt-4o-mini',
      imageModel: 'gpt-image-1',
      hasEnvKey: false,
      hasSavedKey: false,
    };
  }

  /**
   * Persist AI endpoint configuration to server disk (shared across Umbrel clients & mobile remote)
   */
  public async saveServerConfig(config: {
    baseUrl?: string;
    apiKey?: string;
    textModel?: string;
    imageModel?: string;
  }): Promise<AiServerConfigInfo> {
    const res = await fetch('/api/ai/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Не удалось сохранить настройки AI на сервере');
    }
    return {
      success: true,
      baseUrl: data.baseUrl || 'https://api.openai.com/v1',
      textModel: data.textModel || 'gpt-4o-mini',
      imageModel: data.imageModel || 'gpt-image-1',
      hasEnvKey: Boolean(data.hasEnvKey),
      hasSavedKey: Boolean(data.hasSavedKey),
    };
  }

  /**
   * Query /v1/models (or Ollama /api/tags) through backend proxy
   */
  public async fetchEndpointModels(baseUrl?: string, apiKey?: string): Promise<EndpointModelsResult> {
    try {
      const resolvedBaseUrl = baseUrl !== undefined ? baseUrl.trim() : this.getStoredBaseUrl();
      const resolvedKey = apiKey !== undefined ? apiKey.trim() : this.getStoredApiKey();
      const res = await fetch('/api/ai/models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseUrl: resolvedBaseUrl || undefined,
          apiKey: resolvedKey || undefined,
        }),
      });
      const data = await res.json();
      return {
        success: Boolean(data.success),
        baseUrl: data.baseUrl || resolvedBaseUrl || 'https://api.openai.com/v1',
        models: Array.isArray(data.models) ? data.models : [],
        source: data.source || 'error',
        error: data.error,
        fallbackTextModels: Array.isArray(data.fallbackTextModels) ? data.fallbackTextModels : [],
        fallbackImageModels: Array.isArray(data.fallbackImageModels) ? data.fallbackImageModels : [],
      };
    } catch (e: any) {
      console.error('[AiService] Failed to fetch endpoint models:', e);
      return {
        success: false,
        baseUrl: baseUrl || this.getStoredBaseUrl() || 'https://api.openai.com/v1',
        models: [],
        source: 'error',
        error: e?.message || 'Ошибка сети при получении списка моделей',
        fallbackTextModels: [],
        fallbackImageModels: [],
      };
    }
  }

  /**
   * Legacy-compatible model fetcher
   */
  public async getModels(): Promise<{ models: PolzaModelInfo[]; defaultModel: string; hasEnvKey: boolean }> {
    try {
      const [cfg, discovered] = await Promise.all([
        this.getServerConfig(),
        this.fetchEndpointModels(),
      ]);
      const models: PolzaModelInfo[] =
        discovered.models.length > 0
          ? discovered.models.map((m) => ({
              id: m.id,
              name: m.name || m.id,
              provider: m.provider || 'OpenAI Compatible',
              description: m.description || `Модель ${m.id}`,
              recommendedFor: m.recommendedFor || m.provider || 'OpenAI API',
              isDefault: m.id === cfg.imageModel,
            }))
          : discovered.fallbackImageModels;
      return {
        models,
        defaultModel: cfg.imageModel || models[0]?.id || 'gpt-image-1',
        hasEnvKey: cfg.hasEnvKey || cfg.hasSavedKey,
      };
    } catch (e) {
      console.error('[AiService] Failed to load models:', e);
      return { models: [], defaultModel: 'gpt-image-1', hasEnvKey: false };
    }
  }

  /**
   * Generate an optimized prompt from entity details on backend
   */
  public async generatePrompt(
    entity: PolzaEntityContext,
    stylePreset: PolzaArtStylePreset = 'dnd_cinematic',
    customInstructions?: string
  ): Promise<{ prompt: string; optimalSize: PolzaImageSize }> {
    try {
      const res = await fetch('/api/ai/prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entity, stylePreset, customInstructions }),
      });
      const data = await res.json();
      if (data.success) {
        return { prompt: data.prompt, optimalSize: data.optimalSize || '1024x1024' };
      }
      throw new Error(data.error || 'Не удалось сгенерировать промпт');
    } catch (err: any) {
      console.error('[AiService] Prompt generation error:', err);
      throw err;
    }
  }

  /**
   * Generate image via universal OpenAI-compatible backend endpoint
   */
  public async generateImage(
    request: PolzaGenerateRequest,
    onProgress?: (message: string) => void
  ): Promise<PolzaGenerateResponse> {
    const customApiKey = request.customApiKey !== undefined ? request.customApiKey : this.getStoredApiKey();
    const baseUrl = request.baseUrl !== undefined ? request.baseUrl : this.getStoredBaseUrl();
    const payload: PolzaGenerateRequest = {
      ...request,
      baseUrl: baseUrl || undefined,
      customApiKey: customApiKey || undefined,
    };

    onProgress?.('Отправка запроса к AI-провайдеру...');

    const res = await fetch('/api/ai/generate-image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    const data: PolzaGenerateResponse = await res.json();

    if (!data.success) {
      throw new Error(data.error || 'Ошибка при генерации изображения');
    }

    if (data.status === 'completed' && data.data && data.data.length > 0) {
      onProgress?.('Изображение успешно получено!');
      return data;
    }

    if (data.id && (data.status === 'pending' || data.status === 'processing')) {
      onProgress?.(`Задача в обработке (${data.id.slice(0, 8)}...). Ожидание готовности...`);
      return await this.pollTaskStatus(data.id, customApiKey, onProgress);
    }

    return data;
  }

  private async pollTaskStatus(
    taskId: string,
    customApiKey?: string,
    onProgress?: (message: string) => void,
    maxAttempts = 40
  ): Promise<PolzaGenerateResponse> {
    let attempt = 0;

    while (attempt < maxAttempts) {
      attempt++;
      await new Promise((resolve) => setTimeout(resolve, 3500));

      onProgress?.(`Генерация в процессе (попытка ${attempt}/${maxAttempts})...`);

      try {
        const query = customApiKey ? `?customApiKey=${encodeURIComponent(customApiKey)}` : '';
        const res = await fetch(`/api/polza/status/${taskId}${query}`);
        const statusData: PolzaStatusResponse = await res.json();

        if (statusData.status === 'completed' && statusData.data && statusData.data.length > 0) {
          onProgress?.('Генерация завершена!');
          return {
            success: true,
            status: 'completed',
            id: taskId,
            data: statusData.data,
          };
        }

        if (statusData.status === 'failed') {
          throw new Error(statusData.error || 'Генерация завершилась с ошибкой на стороне провайдера');
        }
      } catch (err: any) {
        if (err.message && err.message.includes('ошибкой')) throw err;
        console.warn('[AiService] Polling retry error:', err);
      }
    }

    throw new Error('Превышено время ожидания генерации изображения');
  }

  /**
   * Save remote image URL or base64 to local backend disk storage
   */
  public async saveImageToAssets(imageUrl?: string, b64?: string, name?: string): Promise<{ localAssetUrl: string; filePath: string }> {
    const res = await fetch('/api/ai/save-image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageUrl, b64, name }),
    });

    const data = await res.json();
    if (data.success) {
      return { localAssetUrl: data.localAssetUrl, filePath: data.filePath };
    }
    throw new Error(data.error || 'Не удалось сохранить изображение');
  }

  /**
   * Broadcast image to the Player Blackout / Curtain screen
   */
  public async broadcastToPlayers(imageUrl: string, title?: string, subtitle?: string): Promise<boolean> {
    try {
      const res = await fetch('/api/blackout/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          active: true,
          mode: 'image',
          mediaUrl: imageUrl,
          title: title || 'Иллюстрация',
          subtitle: subtitle || 'Демонстрация Мастера',
          presetTheme: 'fantasy_dnd',
          soundEnabled: false,
        }),
      });
      const data = await res.json();
      return Boolean(data.success);
    } catch (e) {
      console.error('[AiService] Broadcast error:', e);
      return false;
    }
  }
}

export const polzaService = new PolzaService();
