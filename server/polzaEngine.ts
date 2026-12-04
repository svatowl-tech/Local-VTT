import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import {
  PolzaEntityContext,
  PolzaEntityType,
  PolzaArtStylePreset,
  PolzaGenerateRequest,
  PolzaGenerateResponse,
  PolzaModelInfo,
  PolzaImageSize,
} from '../src/types/polzaTypes';
import { getDataSubDir } from './dataDirConfig';
import {
  buildAuthHeaders,
  isLikelyLocalEndpoint,
  resolveApiKey,
  resolveBaseUrl,
} from './openAiEndpointConfig';

export const POLZA_AVAILABLE_MODELS: PolzaModelInfo[] = [
  {
    id: 'gpt-image-1',
    name: 'GPT Image 1',
    provider: 'OpenAI Compatible',
    description: 'Универсальная модель генерации изображений по OpenAI-совместимому API.',
    isDefault: true,
    recommendedFor: 'Токены, портреты, предметы, сцены',
    supportsTransparentBg: true,
  },
  {
    id: 'dall-e-3',
    name: 'DALL-E 3',
    provider: 'OpenAI',
    description: 'Модель высокой детализации для фэнтези иллюстраций и карт.',
    recommendedFor: 'Сложные сцены и иллюстрации',
  },
  {
    id: 'flux-1-schnell',
    name: 'FLUX.1 Schnell (LocalAI / Comfy / Bridge)',
    provider: 'Local OpenAI Compatible',
    description: 'Быстрая локальная модель через OpenAI-совместимый мост.',
    recommendedFor: 'Локальная генерация без облачных лимитов',
  },
];

export class PolzaEngine {
  private getStorageDir(): string {
    return getDataSubDir('data', 'ai-generated');
  }

  /**
   * Resolve active API Key: from request body > stored config > env
   */
  public getApiKey(customKey?: string): string {
    return resolveApiKey(customKey);
  }

  /**
   * Determine optimal image dimensions based on entity type
   */
  public getOptimalSizeForEntity(entityType?: PolzaEntityType): PolzaImageSize {
    switch (entityType) {
      case 'npc':
      case 'monster':
        return '1024x1536'; // Vertical portrait
      case 'location':
      case 'scene':
      case 'quest':
        return '1536x1024'; // Horizontal landscape
      case 'item':
      case 'spell':
      case 'table':
      case 'rule':
      default:
        return '1024x1024'; // Square
    }
  }

  /**
   * Generate an optimized, high-fidelity English prompt based on entity context & style preset
   */
  public buildPrompt(
    entity: PolzaEntityContext,
    stylePreset: PolzaArtStylePreset = 'dnd_cinematic',
    customInstructions?: string
  ): string {
    const styleModifiers = this.getStyleModifiers(stylePreset);
    let subjectDescription = '';

    switch (entity.type) {
      case 'npc': {
        const parts = [];
        if (entity.name) parts.push(`named "${entity.name}"`);
        if (entity.race) parts.push(`${entity.race}`);
        if (entity.classType) parts.push(`${entity.classType}`);
        if (entity.appearance) parts.push(entity.appearance);
        if (entity.equipment) parts.push(`equipped with ${entity.equipment}`);
        if (entity.personality) parts.push(`expression: ${entity.personality}`);
        if (entity.description) parts.push(this.cleanDescription(entity.description));

        subjectDescription = `Masterpiece fantasy character portrait of ${parts.join(', ')}. Expressive facial features, intricate clothing textures, dynamic lighting, high tabletop RPG fantasy art`;
        break;
      }

      case 'monster': {
        const parts = [];
        parts.push(entity.name);
        if (entity.category) parts.push(`type: ${entity.category}`);
        if (entity.cr) parts.push(`Challenge Rating ${entity.cr}`);
        if (entity.appearance) parts.push(entity.appearance);
        if (entity.environment) parts.push(`lurking in ${entity.environment}`);
        if (entity.description) parts.push(this.cleanDescription(entity.description));

        subjectDescription = `Menacing bestiary fantasy creature illustration of ${parts.join(', ')}. Dramatic action pose, detailed anatomy, glistening scales or fur, atmospheric dust and fog, epic creature design`;
        break;
      }

      case 'item': {
        const parts = [];
        parts.push(entity.name);
        if (entity.category) parts.push(entity.category);
        if (entity.rarity) parts.push(`${entity.rarity} tier`);
        if (entity.description) parts.push(this.cleanDescription(entity.description));

        subjectDescription = `Intricately crafted magical RPG item art of ${parts.join(', ')}. Glowing magical runes, metallic reflections, ethereal energy aura, centered composition on dark vignette background, legendary relic illustration`;
        break;
      }

      case 'spell': {
        const parts = [];
        parts.push(entity.name);
        if (entity.school) parts.push(`${entity.school} magic school`);
        if (entity.description) parts.push(this.cleanDescription(entity.description));

        subjectDescription = `Dynamic spellcasting visualization of "${parts.join(', ')}". Arcane energy swirling, glowing runic circles, vibrant elemental sparks and radiant particles, cinematic arcane surge, magical codex art`;
        break;
      }

      case 'location':
      case 'scene': {
        const parts = [];
        parts.push(entity.name);
        if (entity.category) parts.push(entity.category);
        if (entity.environment) parts.push(entity.environment);
        if (entity.description) parts.push(this.cleanDescription(entity.description));

        subjectDescription = `Breathtaking wide fantasy environment concept art of ${parts.join(', ')}. Vast panoramic perspective, cinematic volumetric lighting, atmospheric depth, rich worldbuilding details, architectural marvel`;
        break;
      }

      case 'quest':
      case 'lore':
      default: {
        const parts = [];
        if (entity.name) parts.push(entity.name);
        if (entity.category) parts.push(entity.category);
        if (entity.description) parts.push(this.cleanDescription(entity.description));

        subjectDescription = `Epic fantasy storytelling scene depicting ${parts.join(', ')}. Dramatic narrative composition, evocative mood and shadows, high quality TTRPG world lore illustration`;
        break;
      }
    }

    let fullPrompt = `${subjectDescription}, ${styleModifiers}`;
    if (customInstructions && customInstructions.trim()) {
      fullPrompt += `, ${customInstructions.trim()}`;
    }

    return fullPrompt;
  }

  private cleanDescription(desc: string): string {
    return desc
      .replace(/<[^>]*>?/gm, '') // strip html
      .replace(/[\r\n]+/g, ' ')
      .slice(0, 300)
      .trim();
  }

  private getStyleModifiers(preset: PolzaArtStylePreset): string {
    switch (preset) {
      case 'dnd_cinematic':
        return 'official D&D 5e rulebook art style, dramatic rim lighting, intricate rendering, ArtStation trending, 8k resolution, crisp focus';
      case 'grimdark':
        return 'dark fantasy grimdark style, moody desaturated colors, harsh deep shadows, ominous atmosphere, Warhammer fantasy aesthetic, gritty detail';
      case 'watercolor_rpg':
        return 'classic tabletop RPG watercolor illustration, hand-drawn ink linework, painterly wash, parchment texture background, vintage fantasy book art';
      case 'concept_art':
        return 'AAA video game concept art, cinematic keyframe, volumetric god rays, hyper-detailed environment, Unreal Engine 5 render feel';
      case 'oil_painting':
        return 'classical oil painting on canvas, visible brush strokes, Rembrandt dramatic chiaroscuro lighting, rich deep pigments, museum masterpiece';
      case 'realistic_photo':
        return 'photorealistic cinematic capture, 35mm lens photography, depth of field, natural lighting, realistic textures, ultra-detailed';
      case 'anime_fantasy':
        return 'high-end anime fantasy key visual, vivid lighting, sharp stylized cel shading, Makoto Shinkai aesthetic, luminous magical effects';
      case 'isometric_token':
        return 'isolated top-down isometric tabletop token, circular border rim, clear silhouette, clean backdrop, digital miniature figurine art';
      case 'retro_pixel':
        return '16-bit retro RPG pixel art, nostalgic SNES fantasy sprite aesthetic, vibrant color palette, distinct pixel shading';
      default:
        return 'high quality fantasy digital painting, crisp details, dramatic lighting, 8k';
    }
  }

  /**
   * Execute universal OpenAI-compatible image generation API request (/v1/images/generations)
   */
  public async generateImage(req: PolzaGenerateRequest): Promise<PolzaGenerateResponse> {
    const baseUrl = resolveBaseUrl(req.baseUrl);
    const apiKey = resolveApiKey(req.customApiKey);
    const isLocal = isLikelyLocalEndpoint(baseUrl);

    if (!apiKey && !isLocal && baseUrl.includes('api.openai.com')) {
      return {
        success: false,
        error: 'Укажите API ключ для выбранного облачного провайдера или выберите локальный URL (например, LocalAI / Ollama / llama.cpp).',
      };
    }

    const model = (req.model || 'gpt-image-1').trim();
    const prompt = req.prompt.trim();
    if (!prompt) {
      return {
        success: false,
        error: 'Промпт не может быть пустым',
      };
    }

    const buildImagePayload = (minimal: boolean): Record<string, any> => {
      const payload: Record<string, any> = {
        model,
        prompt,
      };
      if (req.size && req.size !== 'auto') {
        payload.size = req.size;
      }
      if (!minimal) {
        if (req.response_format) {
          payload.response_format = req.response_format;
        }
        if (req.quality && req.quality !== 'auto') {
          payload.quality = req.quality;
        }
        if (req.style && model === 'dall-e-3') {
          payload.style = req.style;
        }
        if (req.background && model === 'gpt-image-1') {
          payload.background = req.background;
        }
      }
      return payload;
    };

    try {
      const endpointUrl = `${baseUrl}/images/generations`;
      const headers = buildAuthHeaders(apiKey);

      let response = await fetch(endpointUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(buildImagePayload(false)),
      });

      // Some OpenAI-compatible local bridges reject quality/response_format params — retry with minimal OpenAI payload
      if (!response.ok && (response.status === 400 || response.status === 422)) {
        response = await fetch(endpointUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify(buildImagePayload(true)),
        });
      }

      const responseText = await response.text();
      let data: any;
      try {
        data = JSON.parse(responseText);
      } catch {
        return {
          success: false,
          error: `Ошибка ответа от ${endpointUrl} (HTTP ${response.status}): ${responseText.slice(0, 200)}`,
        };
      }

      if (!response.ok) {
        const errorMsg = data?.error?.message || data?.message || data?.detail || `HTTP ${response.status}`;
        return {
          success: false,
          error: `Ошибка AI-провайдера (${response.status}): ${errorMsg}`,
          raw: data,
        };
      }

      if (Array.isArray(data?.data) && data.data.length > 0) {
        const processedData = [];

        for (const item of data.data) {
          const itemResult: any = { ...item };

          if (item.url && req.saveToDisk !== false) {
            const saved = await this.saveRemoteImageToDisk(item.url, req.entityContext?.name || 'art');
            if (saved) {
              itemResult.localAssetUrl = saved.localAssetUrl;
              itemResult.localFilePath = saved.filePath;
            }
          }

          if (item.b64_json && req.saveToDisk !== false) {
            const saved = await this.saveBase64ImageToDisk(item.b64_json, req.entityContext?.name || 'art');
            if (saved) {
              itemResult.localAssetUrl = saved.localAssetUrl;
              itemResult.localFilePath = saved.filePath;
            }
          }

          processedData.push(itemResult);
        }

        return {
          success: true,
          created: data.created || Math.floor(Date.now() / 1000),
          data: processedData,
          usage: data.usage,
          status: 'completed',
          raw: data,
        };
      }

      if (data?.id && (data?.status === 'pending' || data?.status === 'processing')) {
        return {
          success: true,
          id: data.id,
          status: data.status,
          created: data.created,
          raw: data,
        };
      }

      return {
        success: false,
        error: `Неожиданный формат ответа от ${endpointUrl}`,
        raw: data,
      };
    } catch (err: any) {
      console.error('[OpenAiImageEngine] Network or execution error:', err);
      const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
      if (geminiKey && !req.baseUrl) {
        return await this.generateWithGeminiImagenFallback(req, geminiKey);
      }
      return {
        success: false,
        error: err?.message || `Ошибка сети при обращении к ${baseUrl}`,
      };
    }
  }

  /**
   * Optional legacy fallback when GEMINI_API_KEY is configured and no custom endpoint was specified
   */
  private async generateWithGeminiImagenFallback(req: PolzaGenerateRequest, geminiKey: string): Promise<PolzaGenerateResponse> {
    try {
      const ai = new GoogleGenAI({ apiKey: geminiKey });
      const imageResult = await ai.models.generateImages({
        model: 'imagen-3.0-generate-002',
        prompt: req.prompt,
        config: {
          numberOfImages: 1,
          outputMimeType: 'image/jpeg',
          aspectRatio: req.size?.includes('1536') || req.size?.includes('1280') ? '3:4' : '1:1',
        },
      });

      const base64Bytes = imageResult.generatedImages?.[0]?.image?.imageBytes;
      if (base64Bytes) {
        const buffer = Buffer.from(base64Bytes, 'base64');
        const fileName = `ai_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.jpg`;
        const localPath = path.join(this.getStorageDir(), fileName);
        fs.writeFileSync(localPath, buffer);
        const relativeUrl = `/api/assets/file/data/ai-generated/${fileName}`;

        return {
          success: true,
          data: [{
            url: relativeUrl,
            b64_json: `data:image/jpeg;base64,${base64Bytes}`,
            localAssetUrl: relativeUrl,
            localFilePath: localPath,
          }],
        };
      }
      throw new Error('No image bytes returned');
    } catch (err: any) {
      return {
        success: false,
        error: `Ошибка генерации изображения: ${err.message || String(err)}`,
      };
    }
  }

  public async checkMediaStatus(_taskId: string, _customApiKey?: string): Promise<any> {
    return {
      success: false,
      error: 'Асинхронный поллинг задач не требуется для стандартного OpenAI API.',
    };
  }

  /**
   * Save remote image from Polza CDN to local disk storage
   */
  public async saveRemoteImageToDisk(
    imageUrl: string,
    prefixName: string = 'art'
  ): Promise<{ filePath: string; localAssetUrl: string } | null> {
    try {
      const res = await fetch(imageUrl);
      if (!res.ok) return null;

      const buffer = Buffer.from(await res.arrayBuffer());
      const safePrefix = prefixName
        .toLowerCase()
        .replace(/[^a-z0-9а-яё\-]/gi, '_')
        .slice(0, 30) || 'polza';

      const fileName = `${Date.now()}_${safePrefix}_${Math.random().toString(36).slice(2, 7)}.png`;
      const dir = this.getStorageDir();
      const filePath = path.join(dir, fileName);

      fs.writeFileSync(filePath, buffer);

      // Return local streaming route URL
      const localAssetUrl = `/api/assets/file/data/ai-generated/${fileName}`;
      return { filePath, localAssetUrl };
    } catch (err) {
      console.warn('[PolzaEngine] Failed to cache remote image locally:', err);
      return null;
    }
  }

  /**
   * Save base64 image data to local disk
   */
  public async saveBase64ImageToDisk(
    b64: string,
    prefixName: string = 'art'
  ): Promise<{ filePath: string; localAssetUrl: string } | null> {
    try {
      const buffer = Buffer.from(b64.replace(/^data:image\/\w+;base64,/, ''), 'base64');
      const safePrefix = prefixName
        .toLowerCase()
        .replace(/[^a-z0-9а-яё\-]/gi, '_')
        .slice(0, 30) || 'polza';

      const fileName = `${Date.now()}_${safePrefix}_${Math.random().toString(36).slice(2, 7)}.png`;
      const dir = this.getStorageDir();
      const filePath = path.join(dir, fileName);

      fs.writeFileSync(filePath, buffer);
      const localAssetUrl = `/api/assets/file/data/ai-generated/${fileName}`;
      return { filePath, localAssetUrl };
    } catch (err) {
      console.warn('[PolzaEngine] Failed to save base64 image locally:', err);
      return null;
    }
  }
}

export const polzaEngine = new PolzaEngine();
