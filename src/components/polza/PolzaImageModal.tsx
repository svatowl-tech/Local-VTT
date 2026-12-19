import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Sparkles,
  X,
  RefreshCw,
  Eye,
  Check,
  Download,
  Tv,
  Layers,
  Wand2,
  Info,
  Maximize2,
  Compass,
  Palette,
  Sliders,
} from 'lucide-react';
import {
  PolzaEntityContext,
  PolzaModelId,
  PolzaImageSize,
  PolzaArtStylePreset,
  PolzaModelInfo,
  PolzaImageData,
} from '../../types/polzaTypes';
import { polzaService } from '../../services/polzaService';
import { copyToClipboard } from '../../utils/clipboardUtils';
import { AiEndpointConfigBar } from './AiEndpointConfigBar';
import { diskAssetAutoSync } from '../../services/diskAssetAutoSync';
import { runAiAssist } from '../../services/aiConfigService';

interface PolzaImageModalProps {
  isOpen: boolean;
  onClose: () => void;
  entity: PolzaEntityContext;
  onApplyImage?: (imageUrl: string, localAssetUrl?: string) => void;
  onPlaceOnTable?: (imageUrl: string, entity: PolzaEntityContext) => void;
}

const DEFAULT_IMAGE_MODELS: PolzaModelInfo[] = [
  {
    id: 'gpt-image-1',
    name: 'GPT Image 1',
    provider: 'OpenAI API',
    description: 'Стандартная OpenAI-совместимая модель генерации изображений.',
    isDefault: true,
    recommendedFor: 'Иллюстрации, портреты, предметы, локации',
  },
  {
    id: 'dall-e-3',
    name: 'DALL·E 3',
    provider: 'OpenAI API',
    description: 'Высокая детализация и следование сложному описанию.',
    recommendedFor: 'Кинематографичные сцены и портреты',
  },
  {
    id: 'flux-1-schnell',
    name: 'FLUX.1 Schnell',
    provider: 'OpenAI Compatible',
    description: 'Быстрая модель для локальных серверов и совместимых шлюзов.',
    recommendedFor: 'Локальная генерация (LocalAI / SD / Flux)',
  },
];

const STYLE_PRESETS: { id: PolzaArtStylePreset; label: string; icon: string; desc: string }[] = [
  { id: 'dnd_cinematic', label: 'D&D 5e Арт', icon: '⚔️', desc: 'Кинематографичный стиль официальных книг правил D&D 5e' },
  { id: 'grimdark', label: 'Grimdark Фэнтези', icon: '💀', desc: 'Мрачная атмосфера, глубокие тени, тёмное фэнтези' },
  { id: 'watercolor_rpg', label: 'Акварель RPG', icon: '🎨', desc: 'Художественная акварель с чернильной обводкой' },
  { id: 'concept_art', label: 'Концепт-арт', icon: '🌌', desc: 'Масштабный цифровой концепт-арт для видеоигр' },
  { id: 'oil_painting', label: 'Масляная живопись', icon: '🖌️', desc: 'Классическое масло, свет Рембрандта' },
  { id: 'realistic_photo', label: 'Фотореализм', icon: '📷', desc: 'Реалистичные текстуры, естественный свет 8K' },
  { id: 'anime_fantasy', label: 'Аниме фэнтези', icon: '✨', desc: 'Стилизованное светящееся аниме-фэнтези' },
  { id: 'isometric_token', label: 'Токен для стола', icon: '🪙', desc: 'Изолированный круглый жетон с рамкой' },
  { id: 'retro_pixel', label: 'Ретро Pixel Art', icon: '👾', desc: '16-битный пиксель-арт классических JRPG' },
];

const SIZE_OPTIONS: { id: PolzaImageSize; label: string; ratio: string; iconDesc: string }[] = [
  { id: '1024x1024', label: '1024×1024', ratio: '1:1 Квадрат', iconDesc: 'Предметы, жетоны, заклинания' },
  { id: '1024x1536', label: '1024×1536', ratio: '2:3 Портрет', iconDesc: 'Портреты NPC, монстры' },
  { id: '1536x1024', label: '1536×1024', ratio: '3:2 Пейзаж', iconDesc: 'Локации, панорамы, сцены' },
  { id: '1792x1024', label: '1792×1024', ratio: '16:9 Широкий', iconDesc: 'Кинематографичные фоны' },
  { id: 'auto', label: 'Auto', ratio: 'Автовыбор', iconDesc: 'Размер определяет модель' },
];

export const PolzaImageModal: React.FC<PolzaImageModalProps> = ({
  isOpen,
  onClose,
  entity,
  onApplyImage,
  onPlaceOnTable,
}) => {
  const [models, setModels] = useState<PolzaModelInfo[]>(DEFAULT_IMAGE_MODELS);
  const [selectedModel, setSelectedModel] = useState<PolzaModelId>(
    () => polzaService.getStoredImageModel() || 'gpt-image-1'
  );
  const [customModelInput, setCustomModelInput] = useState<string>('');
  const [selectedStyle, setSelectedStyle] = useState<PolzaArtStylePreset>(polzaService.getStoredStyle());
  const [selectedSize, setSelectedSize] = useState<PolzaImageSize>('1024x1024');
  const [prompt, setPrompt] = useState<string>('');
  const [customInstructions, setCustomInstructions] = useState<string>('');
  const [isGeneratingPrompt, setIsGeneratingPrompt] = useState(false);
  const [isGeneratingImage, setIsGeneratingImage] = useState(false);
  const [progressMsg, setProgressMsg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Result state
  const [generatedImages, setGeneratedImages] = useState<PolzaImageData[]>([]);
  const [activeImageIndex, setActiveImageIndex] = useState<number>(0);
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);
  const [appliedSuccess, setAppliedSuccess] = useState(false);
  const [broadcastSuccess, setBroadcastSuccess] = useState(false);
  const [tablePlacedSuccess, setTablePlacedSuccess] = useState(false);
  const [savedToMapLib, setSavedToMapLib] = useState(false);

  // Universal OpenAI endpoint state
  const [baseUrl, setBaseUrl] = useState<string>(() => polzaService.getStoredBaseUrl());
  const [customApiKey, setCustomApiKey] = useState<string>(() => polzaService.getStoredApiKey());
  const [hasEnvKey, setHasEnvKey] = useState(false);
  const [hasSavedKey, setHasSavedKey] = useState(false);
  const [isLoadingModels, setIsLoadingModels] = useState(false);
  const [modelsSource, setModelsSource] = useState<'openai_models' | 'ollama_tags' | 'error' | null>(null);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [timerSeconds, setTimerSeconds] = useState(0);

  const timerRef = useRef<any>(null);

  const refreshEndpointModels = async (overrideUrl?: string, overrideKey?: string) => {
    setIsLoadingModels(true);
    setModelsError(null);
    const targetUrl = overrideUrl !== undefined ? overrideUrl : baseUrl;
    const targetKey = overrideKey !== undefined ? overrideKey : customApiKey;

    try {
      const discovered = await polzaService.fetchEndpointModels(targetUrl, targetKey);
      setModelsSource(discovered.source);

      if (discovered.models.length > 0) {
        const mapped: PolzaModelInfo[] = discovered.models.map((m) => ({
          id: m.id,
          name: m.name || m.id,
          provider: m.provider || 'OpenAI API',
          description: m.description || `Модель ${m.id}`,
          recommendedFor: m.provider || 'OpenAI API',
        }));
        setModels(mapped);
        setModelsError(null);
      } else {
        setModels(
          discovered.fallbackImageModels.length > 0 ? discovered.fallbackImageModels : DEFAULT_IMAGE_MODELS
        );
        setModelsError(discovered.error || null);
      }
    } catch (e: any) {
      setModelsError(e?.message || 'Ошибка при загрузке списка моделей');
    } finally {
      setIsLoadingModels(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;
    const init = async () => {
      const cfg = await polzaService.getServerConfig();
      if (cancelled) return;
      setHasEnvKey(cfg.hasEnvKey);
      setHasSavedKey(cfg.hasSavedKey);
      const effectiveUrl = polzaService.getStoredBaseUrl() || cfg.baseUrl;
      if (!polzaService.getStoredBaseUrl() && cfg.baseUrl) {
        setBaseUrl(cfg.baseUrl);
      }
      await refreshEndpointModels(effectiveUrl, polzaService.getStoredApiKey());
    };
    void init();

    if (entity.type === 'npc' || entity.type === 'monster') {
      setSelectedSize('1024x1536');
    } else if (entity.type === 'location' || entity.type === 'scene' || entity.type === 'quest') {
      setSelectedSize('1536x1024');
    } else {
      setSelectedSize('1024x1024');
    }

    generateSmartPrompt(selectedStyle);
    setErrorMsg(null);
    setAppliedSuccess(false);
    setBroadcastSuccess(false);
    setTablePlacedSuccess(false);

    return () => {
      cancelled = true;
    };
  }, [isOpen, entity]);

  useEffect(() => {
    if (isGeneratingImage) {
      setTimerSeconds(0);
      timerRef.current = setInterval(() => {
        setTimerSeconds((prev) => prev + 1);
      }, 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isGeneratingImage]);

  const generateSmartPrompt = async (style: PolzaArtStylePreset) => {
    setIsGeneratingPrompt(true);
    try {
      const res = await polzaService.generatePrompt(entity, style, customInstructions);
      setPrompt(res.prompt);
      if (res.optimalSize) {
        setSelectedSize(res.optimalSize);
      }
    } catch (e: any) {
      console.warn('Smart prompt generation fallback:', e);
      setPrompt(
        `Masterpiece fantasy art of ${entity.name}, ${entity.description || ''}, high quality D&D 5e illustration`
      );
    } finally {
      setIsGeneratingPrompt(false);
    }
  };

  const handleGeneratePromptFromScene = async () => {
    setIsGeneratingPrompt(true);
    setErrorMsg(null);
    try {
      const res = await runAiAssist('art_prompt', {
        name: entity.name,
        category: entity.category || entity.type,
        description: entity.description || entity.appearance || entity.subtitle || '',
        tags: entity.tags || [],
        extra: [entity.race, entity.classType, entity.environment, customInstructions]
          .filter(Boolean)
          .join(', '),
      });
      if (res.success && res.text) {
        setPrompt(res.text);
      } else {
        setErrorMsg(res.error || 'Не удалось составить промпт через текстовый ИИ');
      }
    } catch (e: any) {
      setErrorMsg(e?.message || 'Ошибка при составлении промпта');
    } finally {
      setIsGeneratingPrompt(false);
    }
  };

  const handleStyleChange = (style: PolzaArtStylePreset) => {
    setSelectedStyle(style);
    polzaService.setStoredStyle(style);
    generateSmartPrompt(style);
  };

  const handleModelChange = (modelId: PolzaModelId) => {
    setSelectedModel(modelId);
    setCustomModelInput('');
    polzaService.setStoredImageModel(modelId);
  };

  const effectiveModelId = customModelInput.trim() || selectedModel;

  const currentActiveImage = useMemo(() => {
    if (generatedImages.length > 0 && generatedImages[activeImageIndex]) {
      return generatedImages[activeImageIndex];
    }
    return null;
  }, [generatedImages, activeImageIndex]);

  const resolvedImageUrl = useMemo(() => {
    if (!currentActiveImage) return '';
    return (
      currentActiveImage.localAssetUrl ||
      currentActiveImage.url ||
      (currentActiveImage.b64_json ? `data:image/png;base64,${currentActiveImage.b64_json}` : '')
    );
  }, [currentActiveImage]);

  const handleGenerate = async () => {
    if (!prompt.trim()) {
      setErrorMsg('Пожалуйста, введите или сгенерируйте промпт');
      return;
    }

    setErrorMsg(null);
    setIsGeneratingImage(true);
    setProgressMsg('Подготовка запроса...');
    setAppliedSuccess(false);
    setBroadcastSuccess(false);
    setTablePlacedSuccess(false);

    try {
      const response = await polzaService.generateImage(
        {
          model: effectiveModelId,
          prompt: prompt.trim(),
          size: selectedSize,
          quality: 'high',
          baseUrl: baseUrl.trim() || undefined,
          customApiKey: customApiKey.trim() || undefined,
          entityContext: entity,
          saveToDisk: true,
        },
        (msg) => setProgressMsg(msg)
      );

      if (response.data && response.data.length > 0) {
        setGeneratedImages(response.data);
        setActiveImageIndex(0);
        setSavedToMapLib(false);

        const first = response.data[0];
        if ((entity.type === 'location' || entity.type === 'scene') && (first?.b64_json || first?.url || first?.localAssetUrl)) {
          handleSaveToMapLibrary(first, true).catch(() => {});
        }
      } else {
        throw new Error('Изображение не было получено в ответе');
      }
    } catch (err: any) {
      console.error('[CustomAiImageModal] Generation error:', err);
      setErrorMsg(err.message || 'Ошибка генерации изображения (Custom API)');
    } finally {
      setIsGeneratingImage(false);
    }
  };

  const handleSaveToMapLibrary = async (imgObj?: PolzaImageData | null, silent = false) => {
    const target = imgObj || currentActiveImage;
    if (!target) return;
    try {
      const res = await fetch('/api/ai/save-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageUrl: target.url || target.localAssetUrl,
          b64: target.b64_json,
          name: entity.name || 'ai_location',
          saveToMaps: true,
          category: 'Generated',
        }),
      });
      const data = await res.json();
      if (data?.success) {
        setSavedToMapLib(true);
        await diskAssetAutoSync.manualSync();
        if (!silent) {
          setTimeout(() => setSavedToMapLib(false), 4000);
        }
      }
    } catch {
      // ignore offline error
    }
  };

  const handleApplyToCard = () => {
    if (!resolvedImageUrl) return;
    if (onApplyImage) {
      onApplyImage(resolvedImageUrl, currentActiveImage?.localAssetUrl);
      setAppliedSuccess(true);
      setTimeout(() => setAppliedSuccess(false), 3000);
    }
  };

  const handleBroadcastToPlayers = async () => {
    if (!resolvedImageUrl) return;
    const title = entity.name || 'Иллюстрация сцены';
    const subtitle = entity.category || entity.race || entity.school || 'Демонстрация Мастера';
    const ok = await polzaService.broadcastToPlayers(resolvedImageUrl, title, subtitle);
    if (ok) {
      setBroadcastSuccess(true);
      setTimeout(() => setBroadcastSuccess(false), 3000);
    }
  };

  const handlePlaceOnCanvas = () => {
    if (!resolvedImageUrl) return;
    if (onPlaceOnTable) {
      onPlaceOnTable(resolvedImageUrl, entity);
    } else {
      copyToClipboard(resolvedImageUrl);
    }
    setTablePlacedSuccess(true);
    setTimeout(() => setTablePlacedSuccess(false), 3000);
  };

  const handleDownload = () => {
    if (!resolvedImageUrl) return;
    const a = document.createElement('a');
    a.href = resolvedImageUrl;
    a.download = `${entity.name || 'ai_art'}_${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  if (!isOpen) return null;

  const modelListHasSelected = models.some((m) => m.id === selectedModel);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-3 md:p-6 overflow-y-auto animate-in fade-in duration-200">
      {isLightboxOpen && resolvedImageUrl && (
        <div
          className="fixed inset-0 z-60 bg-black/95 flex items-center justify-center p-4 cursor-zoom-out"
          onClick={() => setIsLightboxOpen(false)}
        >
          <img
            src={resolvedImageUrl}
            alt={entity.name}
            className="max-w-full max-h-[90vh] object-contain rounded-xl shadow-2xl border border-zinc-800"
          />
        </div>
      )}

      <div
        id="polza-image-generator-modal"
        className="relative w-full max-w-5xl bg-zinc-950 border border-zinc-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800 bg-zinc-900/60 shrink-0">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-500/20 to-orange-600/30 border border-amber-500/40 flex items-center justify-center text-amber-400 shrink-0 shadow-inner">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h2 className="text-base font-semibold text-zinc-100">Генератор изображений (Custom API)</h2>
              </div>
              <p className="text-xs text-zinc-400">
                Создание иллюстрации для: <span className="text-amber-300 font-medium">{entity.name}</span>{' '}
                {entity.category && `(${entity.category})`}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/80 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body: 2 Columns (Controls / Preview) */}
        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Column: Generation Settings & Prompt Builder (7 cols) */}
          <div className="lg:col-span-7 space-y-4">
            {/* 0. Universal OpenAI Endpoint Configurator */}
            <AiEndpointConfigBar
              baseUrl={baseUrl}
              apiKey={customApiKey}
              hasEnvKey={hasEnvKey}
              hasSavedKey={hasSavedKey}
              isLoadingModels={isLoadingModels}
              modelsCount={models.length}
              modelsSource={modelsSource}
              modelsError={modelsError}
              imageModel={effectiveModelId}
              onBaseUrlChange={setBaseUrl}
              onApiKeyChange={setCustomApiKey}
              onRefreshModels={refreshEndpointModels}
            />

            {/* 1. Model Selector (Dropdown + optional manual model ID) */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-zinc-300 flex items-center justify-between">
                <span className="flex items-center space-x-1.5">
                  <Sliders className="w-3.5 h-3.5 text-amber-400" />
                  <span>Модель генерации изображений</span>
                </span>
                <span className="text-[11px] text-zinc-500 font-mono">/images/generations</span>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <select
                  value={modelListHasSelected ? selectedModel : '__custom__'}
                  onChange={(e) => {
                    if (e.target.value !== '__custom__') {
                      handleModelChange(e.target.value);
                    }
                  }}
                  className="sm:col-span-7 px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-zinc-100 focus:outline-none focus:border-amber-500"
                >
                  {!modelListHasSelected && (
                    <option value="__custom__">{selectedModel} (выбранная модель)</option>
                  )}
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name || m.id}
                      {m.provider ? ` — ${m.provider}` : ''}
                    </option>
                  ))}
                </select>

                <input
                  type="text"
                  value={customModelInput}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCustomModelInput(val);
                    if (val.trim()) {
                      polzaService.setStoredImageModel(val.trim());
                    }
                  }}
                  placeholder="Или свой ID модели..."
                  className="sm:col-span-5 px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs font-mono text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>

            {/* 2. Art Style Preset */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-zinc-300 flex items-center space-x-1.5">
                <Palette className="w-3.5 h-3.5 text-amber-400" />
                <span>Художественный стиль</span>
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {STYLE_PRESETS.map((preset) => {
                  const isSelected = selectedStyle === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleStyleChange(preset.id)}
                      className={`p-2 rounded-xl border text-left transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-amber-500/10 border-amber-500/60 text-amber-300 shadow-xs'
                          : 'bg-zinc-900/40 border-zinc-800 hover:border-zinc-700 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <div className="flex items-center space-x-1.5">
                        <span className="text-sm">{preset.icon}</span>
                        <span className="text-xs font-medium truncate">{preset.label}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3. Resolution / Aspect Ratio */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-zinc-300 flex items-center space-x-1.5">
                <Compass className="w-3.5 h-3.5 text-amber-400" />
                <span>Формат и разрешение</span>
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                {SIZE_OPTIONS.map((size) => {
                  const isSelected = selectedSize === size.id;
                  return (
                    <button
                      key={size.id}
                      type="button"
                      onClick={() => setSelectedSize(size.id)}
                      className={`p-2 rounded-xl border text-center transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-amber-500/10 border-amber-500/60 text-amber-300'
                          : 'bg-zinc-900/40 border-zinc-800 hover:border-zinc-700 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <div className="text-xs font-semibold">{size.label}</div>
                      <div className="text-[10px] text-zinc-500">{size.ratio}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 4. Prompt Textarea & Smart Generator */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label className="text-xs font-semibold text-zinc-300 flex items-center space-x-1.5">
                  <Wand2 className="w-3.5 h-3.5 text-amber-400" />
                  <span>Промпт для модели</span>
                </label>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleGeneratePromptFromScene}
                    disabled={isGeneratingPrompt || isGeneratingImage}
                    title="Составить подробный промпт через текстовую модель из контекста сцены"
                    className="text-xs text-amber-400 hover:text-amber-300 flex items-center space-x-1 disabled:opacity-50 font-medium cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Промпт по сцене</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => generateSmartPrompt(selectedStyle)}
                    disabled={isGeneratingPrompt || isGeneratingImage}
                    className="text-xs text-zinc-400 hover:text-zinc-200 flex items-center space-x-1 disabled:opacity-50 font-medium cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 ${isGeneratingPrompt ? 'animate-spin' : ''}`} />
                    <span>По шаблону</span>
                  </button>
                </div>
              </div>

              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Подробное описание визуализации..."
                rows={4}
                className="w-full px-3.5 py-2.5 bg-zinc-950 border border-zinc-800 rounded-xl text-xs text-zinc-100 focus:outline-none focus:border-amber-500 placeholder-zinc-600 resize-none font-mono leading-relaxed"
              />
            </div>

            {/* 5. Custom extra instructions */}
            <div className="space-y-1">
              <label className="text-[11px] text-zinc-400">
                Дополнительные пожелания к арту (освещение, фон, эмоции):
              </label>
              <input
                type="text"
                value={customInstructions}
                onChange={(e) => setCustomInstructions(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') generateSmartPrompt(selectedStyle);
                }}
                placeholder="Например: лунный свет, шрам на щеке, светящийся клинок..."
                className="w-full px-3 py-2 bg-zinc-950 border border-zinc-800 rounded-xl text-xs text-zinc-200 focus:outline-none focus:border-amber-500 placeholder-zinc-600"
              />
            </div>

            {/* Error Message */}
            {errorMsg && (
              <div className="p-3 bg-red-950/40 border border-red-800/60 rounded-xl text-xs text-red-300 flex items-start space-x-2">
                <Info className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <div className="flex-1">{errorMsg}</div>
              </div>
            )}

            {/* Generate Action Button */}
            <button
              type="button"
              onClick={handleGenerate}
              disabled={isGeneratingImage || isGeneratingPrompt}
              className={`w-full py-3.5 px-4 rounded-xl font-semibold text-sm flex items-center justify-center space-x-2 transition-all shadow-lg cursor-pointer ${
                isGeneratingImage
                  ? 'bg-zinc-800 text-zinc-400 cursor-not-allowed'
                  : 'bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 text-zinc-950 font-bold shadow-amber-500/20 active:scale-[0.99]'
              }`}
            >
              {isGeneratingImage ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin text-amber-400" />
                  <span>
                    {progressMsg || 'Генерация изображения...'} ({timerSeconds}с)
                  </span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>Сгенерировать арт</span>
                </>
              )}
            </button>
          </div>

          {/* Right Column: Preview & Action Dock (5 cols) */}
          <div className="lg:col-span-5 flex flex-col space-y-3 bg-zinc-900/30 border border-zinc-800/80 rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-300 flex items-center space-x-1.5">
                <Eye className="w-3.5 h-3.5 text-amber-400" />
                <span>Результат генерации</span>
              </span>
              {resolvedImageUrl && (
                <button
                  type="button"
                  onClick={() => setIsLightboxOpen(true)}
                  className="text-xs text-zinc-400 hover:text-zinc-200 flex items-center space-x-1 cursor-pointer"
                >
                  <Maximize2 className="w-3 h-3" />
                  <span>Увеличить</span>
                </button>
              )}
            </div>

            {/* Main Preview Box */}
            <div className="relative flex-1 min-h-[280px] bg-zinc-950 rounded-xl border border-zinc-800 flex items-center justify-center overflow-hidden group shadow-inner">
              {resolvedImageUrl ? (
                <>
                  <img
                    src={resolvedImageUrl}
                    alt={entity.name}
                    className="w-full h-full object-contain cursor-zoom-in group-hover:scale-102 transition-transform duration-300"
                    onClick={() => setIsLightboxOpen(true)}
                  />
                  <div className="absolute bottom-2 left-2 px-2 py-1 bg-black/70 backdrop-blur-xs border border-zinc-700/60 rounded-md text-[10px] text-zinc-300">
                    {effectiveModelId.split('/')[1] || effectiveModelId} • {selectedSize}
                  </div>
                </>
              ) : isGeneratingImage ? (
                <div className="flex flex-col items-center justify-center space-y-3 p-6 text-center">
                  <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 animate-spin">
                    <RefreshCw className="w-6 h-6" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-zinc-200">{progressMsg}</p>
                    <p className="text-[11px] text-zinc-500">Прошло времени: {timerSeconds} сек</p>
                  </div>
                </div>
              ) : entity.currentImageUrl && entity.currentImageUrl.trim() ? (
                <div className="relative w-full h-full flex flex-col items-center justify-center p-2">
                  <img
                    src={entity.currentImageUrl}
                    alt="Текущее изображение"
                    className="max-w-full max-h-56 object-contain opacity-50 rounded-lg"
                  />
                  <span className="absolute bottom-3 text-[11px] text-zinc-400 bg-black/60 px-2 py-1 rounded">
                    Текущая иллюстрация карточки
                  </span>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center space-y-2 p-6 text-center text-zinc-600">
                  <Palette className="w-10 h-10 stroke-1" />
                  <p className="text-xs text-zinc-400">Нажмите «Сгенерировать арт»</p>
                  <p className="text-[11px] text-zinc-600 max-w-xs">
                    Укажите адрес Custom API сервера изображений в настройках, выберите модель и сгенерируйте иллюстрацию.
                  </p>
                </div>
              )}
            </div>

            {resolvedImageUrl && (
              <div className="space-y-2 pt-1">
                {onApplyImage && (
                  <button
                    type="button"
                    onClick={handleApplyToCard}
                    className={`w-full py-2.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center space-x-2 transition-all cursor-pointer ${
                      appliedSuccess
                        ? 'bg-emerald-600 text-white'
                        : 'bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/50 text-amber-300'
                    }`}
                  >
                    {appliedSuccess ? (
                      <>
                        <Check className="w-4 h-4 text-white" />
                        <span>Иллюстрация применена к карточке!</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-4 h-4" />
                        <span>Применить как аватар / арт карточки</span>
                      </>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleBroadcastToPlayers}
                  className={`w-full py-2.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center space-x-2 transition-all cursor-pointer ${
                    broadcastSuccess
                      ? 'bg-emerald-600 text-white'
                      : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700'
                  }`}
                  title="Отправить изображение на экран игроков (проектор/шторку)"
                >
                  {broadcastSuccess ? (
                    <>
                      <Check className="w-4 h-4 text-white" />
                      <span>Показано на экране игроков!</span>
                    </>
                  ) : (
                    <>
                      <Tv className="w-4 h-4 text-purple-400" />
                      <span>Показать игрокам на проекторе</span>
                    </>
                  )}
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handlePlaceOnCanvas}
                    className={`py-2 px-2.5 rounded-xl text-xs font-medium flex items-center justify-center space-x-1.5 transition-all cursor-pointer ${
                      tablePlacedSuccess
                        ? 'bg-emerald-600/30 text-emerald-300 border border-emerald-500'
                        : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-800'
                    }`}
                    title="Разместить арт как токен/хэндаут на игровом столе"
                  >
                    <Layers className="w-3.5 h-3.5 text-blue-400" />
                    <span>{tablePlacedSuccess ? 'На столе!' : 'На стол'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDownload}
                    className="py-2 px-2.5 rounded-xl text-xs font-medium bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-800 flex items-center justify-center space-x-1.5 transition-all cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Скачать PNG</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => handleSaveToMapLibrary(currentActiveImage, false)}
                  className={`w-full py-2 px-3 rounded-xl text-xs font-medium flex items-center justify-center space-x-1.5 transition-all cursor-pointer ${
                    savedToMapLib
                      ? 'bg-emerald-600/25 text-emerald-300 border border-emerald-500/40'
                      : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-800'
                  }`}
                >
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>
                    {savedToMapLib ? 'Сохранено в библиотеку карт (maps/Generated)' : 'Сохранить в библиотеку карт'}
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
