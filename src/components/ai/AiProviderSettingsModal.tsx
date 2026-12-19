import React, { useEffect, useState } from 'react';
import {
  X,
  Server,
  Key,
  Eye,
  EyeOff,
  RefreshCw,
  Check,
  AlertCircle,
  Save,
  Image as ImageIcon,
  FileText,
  Trash2,
} from 'lucide-react';
import {
  AiTestConnectionResult,
  fetchModelsForTarget,
  refreshAiConfig,
  saveAiConfig,
  testAiConnection,
} from '../../services/aiConfigService';
import type { OpenAiModelItem } from '../../types/polzaTypes';

interface AiProviderSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const ENDPOINT_PRESETS: { id: string; label: string; url: string }[] = [
  { id: 'ollama', label: 'Ollama', url: 'http://localhost:11434/v1' },
  { id: 'llamacpp', label: 'llama.cpp', url: 'http://localhost:8080/v1' },
  { id: 'lmstudio', label: 'LM Studio', url: 'http://localhost:1234/v1' },
  { id: 'openai', label: 'OpenAI', url: 'https://api.openai.com/v1' },
  { id: 'openrouter', label: 'OpenRouter', url: 'https://openrouter.ai/api/v1' },
];

export const AiProviderSettingsModal: React.FC<AiProviderSettingsModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [enabled, setEnabled] = useState(false);

  // Text profile
  const [textBaseUrl, setTextBaseUrl] = useState('https://api.openai.com/v1');
  const [textApiKey, setTextApiKey] = useState('');
  const [clearTextKey, setClearTextKey] = useState(false);
  const [hasTextSavedKey, setHasTextSavedKey] = useState(false);
  const [hasTextEnvKey, setHasTextEnvKey] = useState(false);
  const [textModel, setTextModel] = useState('gpt-4o-mini');
  const [showTextKey, setShowTextKey] = useState(false);
  const [textModels, setTextModels] = useState<OpenAiModelItem[]>([]);
  const [isLoadingTextModels, setIsLoadingTextModels] = useState(false);
  const [textTestResult, setTextTestResult] = useState<AiTestConnectionResult | null>(null);
  const [isTestingText, setIsTestingText] = useState(false);

  // Image profile
  const [separateImageEndpoint, setSeparateImageEndpoint] = useState(false);
  const [imageBaseUrl, setImageBaseUrl] = useState('https://api.openai.com/v1');
  const [imageApiKey, setImageApiKey] = useState('');
  const [clearImageKey, setClearImageKey] = useState(false);
  const [hasImageSavedKey, setHasImageSavedKey] = useState(false);
  const [hasImageEnvKey, setHasImageEnvKey] = useState(false);
  const [imageModel, setImageModel] = useState('gpt-image-1');
  const [showImageKey, setShowImageKey] = useState(false);
  const [imageModels, setImageModels] = useState<OpenAiModelItem[]>([]);
  const [isLoadingImageModels, setIsLoadingImageModels] = useState(false);
  const [imageTestResult, setImageTestResult] = useState<AiTestConnectionResult | null>(null);
  const [isTestingImage, setIsTestingImage] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setIsLoading(true);
    setSaveError(null);
    setSaveSuccess(false);
    setTextTestResult(null);
    setImageTestResult(null);
    setTextApiKey('');
    setImageApiKey('');
    setClearTextKey(false);
    setClearImageKey(false);

    void refreshAiConfig()
      .then((cfg) => {
        setEnabled(Boolean(cfg.enabled));
        setTextBaseUrl(cfg.textBaseUrl || 'https://api.openai.com/v1');
        setTextModel(cfg.textModel || 'gpt-4o-mini');
        setHasTextSavedKey(Boolean(cfg.hasTextSavedKey));
        setHasTextEnvKey(Boolean(cfg.hasTextEnvKey));
        setSeparateImageEndpoint(Boolean(cfg.separateImageEndpoint));
        setImageBaseUrl(cfg.imageBaseUrl || cfg.textBaseUrl || 'https://api.openai.com/v1');
        setImageModel(cfg.imageModel || 'gpt-image-1');
        setHasImageSavedKey(Boolean(cfg.hasImageSavedKey));
        setHasImageEnvKey(Boolean(cfg.hasImageEnvKey));
      })
      .finally(() => {
        setIsLoading(false);
      });
  }, [isOpen]);

  if (!isOpen) return null;

  const handleLoadTextModels = async (overrideUrl?: string) => {
    setIsLoadingTextModels(true);
    setTextTestResult(null);
    try {
      const res = await fetchModelsForTarget('text', {
        baseUrl: (overrideUrl ?? textBaseUrl).trim() || undefined,
        apiKey: textApiKey.trim() || undefined,
      });
      if (res.success) {
        setTextModels(res.models);
      } else {
        setTextTestResult({
          success: false,
          target: 'text',
          baseUrl: (overrideUrl ?? textBaseUrl).trim(),
          latencyMs: 0,
          modelsCount: 0,
          error: res.error || 'Не удалось получить список моделей',
        });
      }
    } finally {
      setIsLoadingTextModels(false);
    }
  };

  const handleTestText = async () => {
    setIsTestingText(true);
    setTextTestResult(null);
    try {
      const res = await testAiConnection('text', {
        baseUrl: textBaseUrl.trim() || undefined,
        apiKey: textApiKey.trim() || undefined,
        model: textModel.trim() || undefined,
      });
      setTextTestResult(res);
    } finally {
      setIsTestingText(false);
    }
  };

  const handleLoadImageModels = async (overrideUrl?: string) => {
    setIsLoadingImageModels(true);
    setImageTestResult(null);
    try {
      const effectiveUrl = separateImageEndpoint ? (overrideUrl ?? imageBaseUrl) : textBaseUrl;
      const effectiveKey = separateImageEndpoint ? imageApiKey : textApiKey;
      const res = await fetchModelsForTarget('image', {
        baseUrl: effectiveUrl.trim() || undefined,
        apiKey: effectiveKey.trim() || undefined,
      });
      if (res.success) {
        setImageModels(res.models);
      } else {
        setImageTestResult({
          success: false,
          target: 'image',
          baseUrl: effectiveUrl.trim(),
          latencyMs: 0,
          modelsCount: 0,
          error: res.error || 'Не удалось получить список моделей',
        });
      }
    } finally {
      setIsLoadingImageModels(false);
    }
  };

  const handleTestImage = async () => {
    setIsTestingImage(true);
    setImageTestResult(null);
    try {
      const effectiveUrl = separateImageEndpoint ? imageBaseUrl : textBaseUrl;
      const effectiveKey = separateImageEndpoint ? imageApiKey : textApiKey;
      const res = await testAiConnection('image', {
        baseUrl: effectiveUrl.trim() || undefined,
        apiKey: effectiveKey.trim() || undefined,
        model: imageModel.trim() || undefined,
      });
      setImageTestResult(res);
    } finally {
      setIsTestingImage(false);
    }
  };

  const handleSave = async () => {
    setIsSaving(true);
    setSaveError(null);
    setSaveSuccess(false);
    try {
      const updated = await saveAiConfig({
        enabled,
        textBaseUrl: textBaseUrl.trim(),
        textApiKey: textApiKey.trim() || undefined,
        clearTextApiKey: clearTextKey,
        textModel: textModel.trim() || 'gpt-4o-mini',
        separateImageEndpoint,
        imageBaseUrl: separateImageEndpoint ? imageBaseUrl.trim() : '',
        imageApiKey: separateImageEndpoint ? imageApiKey.trim() || undefined : undefined,
        clearImageApiKey: separateImageEndpoint ? clearImageKey : false,
        imageModel: imageModel.trim() || 'gpt-image-1',
      });
      setHasTextSavedKey(Boolean(updated.hasTextSavedKey));
      setHasImageSavedKey(Boolean(updated.hasImageSavedKey));
      setTextApiKey('');
      setImageApiKey('');
      setClearTextKey(false);
      setClearImageKey(false);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 2400);
    } catch (err: any) {
      setSaveError(err?.message || 'Ошибка при сохранении настроек');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/75 flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[90dvh] flex flex-col bg-zinc-950 border border-zinc-800 rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-zinc-800 flex items-center justify-between gap-3 shrink-0 bg-zinc-900">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-semibold text-zinc-100 truncate">
              ИИ-провайдер (Custom API)
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Подключение OpenAI-совместимого сервера. При выключении все ИИ-кнопки скрыты.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-5">
          {isLoading ? (
            <div className="py-12 text-center text-sm text-zinc-400">
              Загрузка настроек...
            </div>
          ) : (
            <>
              {/* Master Toggle */}
              <div className="flex items-center justify-between gap-4 pb-4 border-b border-zinc-800">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-zinc-100">
                    Включить ИИ-функции
                  </div>
                  <div className="text-xs text-zinc-400 mt-0.5">
                    {enabled
                      ? 'Включено: опциональные помощники доступны в сценах, библиотеке, кампании, лоре и генерации арта.'
                      : 'Выключено: запросы не отправляются, лишние кнопки скрыты из интерфейса.'}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  onClick={() => setEnabled((v) => !v)}
                  className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer border ${
                    enabled
                      ? 'bg-amber-500 border-amber-400'
                      : 'bg-zinc-800 border-zinc-700'
                  }`}
                >
                  <span
                    className={`block w-4 h-4 rounded-full bg-zinc-950 transition-transform ${
                      enabled ? 'translate-x-5' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {/* Text Profile Section */}
              <section className="space-y-3 border border-zinc-800 rounded-lg bg-zinc-900/50 p-4">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 text-sm font-medium text-zinc-100">
                    <FileText className="w-4 h-4 text-amber-400" />
                    <span>Текст и помощник мастера</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleTestText}
                    disabled={isTestingText}
                    className="px-2.5 py-1 rounded-md border border-zinc-700 bg-zinc-950 hover:bg-zinc-800 text-xs text-zinc-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 text-amber-400 ${isTestingText ? 'animate-spin' : ''}`} />
                    <span>Проверить связь</span>
                  </button>
                </div>

                {/* Presets */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {ENDPOINT_PRESETS.map((preset) => {
                    const active = textBaseUrl.trim() === preset.url;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setTextBaseUrl(preset.url);
                          setTextTestResult(null);
                        }}
                        className={`px-2 py-1 rounded-md text-xs border transition-colors cursor-pointer ${
                          active
                            ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                            : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                {/* Text Base URL */}
                <div className="space-y-1">
                  <label className="text-xs text-zinc-400 flex items-center gap-1.5">
                    <Server className="w-3.5 h-3.5" />
                    <span>Адрес сервера (Base URL)</span>
                  </label>
                  <input
                    type="text"
                    value={textBaseUrl}
                    onChange={(e) => setTextBaseUrl(e.target.value)}
                    placeholder="http://localhost:11434/v1 или https://api.openai.com/v1"
                    className="w-full px-3 py-1.5 rounded-md bg-zinc-950 border border-zinc-800 text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-amber-500"
                  />
                </div>

                {/* Text API Key */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
                    <span className="flex items-center gap-1.5">
                      <Key className="w-3.5 h-3.5" />
                      <span>API-ключ</span>
                    </span>
                    <span className="text-[11px] text-zinc-500">
                      {clearTextKey
                        ? 'Ключ будет удалён при сохранении'
                        : hasTextSavedKey
                        ? 'Ключ сохранён на сервере'
                        : hasTextEnvKey
                        ? 'Задан через переменную окружения'
                        : 'Не требуется для локальных серверов'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <input
                        type={showTextKey ? 'text' : 'password'}
                        value={textApiKey}
                        onChange={(e) => {
                          setTextApiKey(e.target.value);
                          if (e.target.value) setClearTextKey(false);
                        }}
                        placeholder={
                          hasTextSavedKey && !clearTextKey
                            ? '•••••••• (оставьте пустым, чтобы не менять)'
                            : 'sk-... (опционально для Ollama / llama.cpp)'
                        }
                        className="w-full pl-3 pr-9 py-1.5 rounded-md bg-zinc-950 border border-zinc-800 text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-amber-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowTextKey((s) => !s)}
                        aria-label={showTextKey ? 'Скрыть ключ' : 'Показать ключ'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                      >
                        {showTextKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    {hasTextSavedKey && !clearTextKey && (
                      <button
                        type="button"
                        onClick={() => {
                          setClearTextKey(true);
                          setTextApiKey('');
                        }}
                        title="Удалить сохранённый ключ"
                        className="px-2 py-1.5 rounded-md border border-zinc-800 bg-zinc-950 hover:bg-zinc-800 text-zinc-400 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Text Model */}
                <div className="space-y-1">
                  <label className="text-xs text-zinc-400">Модель для текста</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      list="ai-text-models-list"
                      value={textModel}
                      onChange={(e) => setTextModel(e.target.value)}
                      placeholder="gpt-4o-mini, llama3.1:8b, qwen2.5:14b..."
                      className="flex-1 px-3 py-1.5 rounded-md bg-zinc-950 border border-zinc-800 text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-amber-500"
                    />
                    <datalist id="ai-text-models-list">
                      {textModels.map((m) => (
                        <option key={m.id} value={m.id} />
                      ))}
                    </datalist>
                    <button
                      type="button"
                      onClick={() => handleLoadTextModels()}
                      disabled={isLoadingTextModels}
                      className="px-2.5 py-1.5 rounded-md border border-zinc-700 bg-zinc-950 hover:bg-zinc-800 text-xs text-zinc-200 flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isLoadingTextModels ? 'animate-spin' : ''}`} />
                      <span>Список моделей</span>
                    </button>
                  </div>
                  {textModels.length > 0 && (
                    <div className="text-[11px] text-zinc-500 tabular-nums">
                      Доступно моделей: {textModels.length}
                    </div>
                  )}
                </div>

                {textTestResult && (
                  <div
                    className={`p-2.5 rounded-md border text-xs flex items-start gap-2 ${
                      textTestResult.success
                        ? 'border-emerald-500/30 bg-emerald-950/25 text-emerald-300'
                        : 'border-rose-500/30 bg-rose-950/25 text-rose-300'
                    }`}
                  >
                    {textTestResult.success ? (
                      <Check className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <span className="tabular-nums">
                      {textTestResult.success
                        ? `Связь установлена (${textTestResult.latencyMs} мс) · моделей: ${textTestResult.modelsCount}`
                        : textTestResult.error || 'Не удалось подключиться к серверу'}
                    </span>
                  </div>
                )}
              </section>

              {/* Image Profile Section */}
              <section className="space-y-3 border border-zinc-800 rounded-lg bg-zinc-900/50 p-4">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 text-sm font-medium text-zinc-100">
                    <ImageIcon className="w-4 h-4 text-amber-400" />
                    <span>Генерация изображений</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleTestImage}
                    disabled={isTestingImage}
                    className="px-2.5 py-1 rounded-md border border-zinc-700 bg-zinc-950 hover:bg-zinc-800 text-xs text-zinc-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 text-amber-400 ${isTestingImage ? 'animate-spin' : ''}`} />
                    <span>Проверить связь</span>
                  </button>
                </div>

                <label className="flex items-center gap-2.5 text-xs text-zinc-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={separateImageEndpoint}
                    onChange={(e) => setSeparateImageEndpoint(e.target.checked)}
                    className="rounded border-zinc-700 bg-zinc-950 accent-amber-500"
                  />
                  <span>Использовать отдельный API для изображений</span>
                </label>

                {separateImageEndpoint && (
                  <div className="space-y-3 pt-1">
                    <div className="space-y-1">
                      <label className="text-xs text-zinc-400 flex items-center gap-1.5">
                        <Server className="w-3.5 h-3.5" />
                        <span>Адрес сервера изображений (Base URL)</span>
                      </label>
                      <input
                        type="text"
                        value={imageBaseUrl}
                        onChange={(e) => setImageBaseUrl(e.target.value)}
                        placeholder="http://localhost:8188/v1 или https://api.openai.com/v1"
                        className="w-full px-3 py-1.5 rounded-md bg-zinc-950 border border-zinc-800 text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-amber-500"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
                        <span className="flex items-center gap-1.5">
                          <Key className="w-3.5 h-3.5" />
                          <span>API-ключ для изображений</span>
                        </span>
                        <span className="text-[11px] text-zinc-500">
                          {clearImageKey
                            ? 'Ключ будет удалён при сохранении'
                            : hasImageSavedKey
                            ? 'Ключ сохранён на сервере'
                            : hasImageEnvKey
                            ? 'Задан через переменную окружения'
                            : 'Необязательно для локального моста'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="relative flex-1">
                          <input
                            type={showImageKey ? 'text' : 'password'}
                            value={imageApiKey}
                            onChange={(e) => {
                              setImageApiKey(e.target.value);
                              if (e.target.value) setClearImageKey(false);
                            }}
                            placeholder={
                              hasImageSavedKey && !clearImageKey
                                ? '•••••••• (оставьте пустым, чтобы не менять)'
                                : 'sk-... (если отличается от текстового)'
                            }
                            className="w-full pl-3 pr-9 py-1.5 rounded-md bg-zinc-950 border border-zinc-800 text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-amber-500"
                          />
                          <button
                            type="button"
                            onClick={() => setShowImageKey((s) => !s)}
                            aria-label={showImageKey ? 'Скрыть ключ' : 'Показать ключ'}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                          >
                            {showImageKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                        {hasImageSavedKey && !clearImageKey && (
                          <button
                            type="button"
                            onClick={() => {
                              setClearImageKey(true);
                              setImageApiKey('');
                            }}
                            title="Удалить сохранённый ключ"
                            className="px-2 py-1.5 rounded-md border border-zinc-800 bg-zinc-950 hover:bg-zinc-800 text-zinc-400 hover:text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Image Model */}
                <div className="space-y-1">
                  <label className="text-xs text-zinc-400">Модель для изображений</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      list="ai-image-models-list"
                      value={imageModel}
                      onChange={(e) => setImageModel(e.target.value)}
                      placeholder="gpt-image-1, dall-e-3, flux-1-schnell..."
                      className="flex-1 px-3 py-1.5 rounded-md bg-zinc-950 border border-zinc-800 text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-amber-500"
                    />
                    <datalist id="ai-image-models-list">
                      {imageModels.map((m) => (
                        <option key={m.id} value={m.id} />
                      ))}
                    </datalist>
                    <button
                      type="button"
                      onClick={() => handleLoadImageModels()}
                      disabled={isLoadingImageModels}
                      className="px-2.5 py-1.5 rounded-md border border-zinc-700 bg-zinc-950 hover:bg-zinc-800 text-xs text-zinc-200 flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isLoadingImageModels ? 'animate-spin' : ''}`} />
                      <span>Список моделей</span>
                    </button>
                  </div>
                  {imageModels.length > 0 && (
                    <div className="text-[11px] text-zinc-500 tabular-nums">
                      Доступно моделей: {imageModels.length}
                    </div>
                  )}
                </div>

                {imageTestResult && (
                  <div
                    className={`p-2.5 rounded-md border text-xs flex items-start gap-2 ${
                      imageTestResult.success
                        ? 'border-emerald-500/30 bg-emerald-950/25 text-emerald-300'
                        : 'border-rose-500/30 bg-rose-950/25 text-rose-300'
                    }`}
                  >
                    {imageTestResult.success ? (
                      <Check className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <span className="tabular-nums">
                      {imageTestResult.success
                        ? `Связь установлена (${imageTestResult.latencyMs} мс) · моделей: ${imageTestResult.modelsCount}`
                        : imageTestResult.error || 'Не удалось подключиться к серверу'}
                    </span>
                  </div>
                )}
              </section>

              {saveError && (
                <div className="p-3 rounded-md border border-rose-500/40 bg-rose-950/30 text-xs text-rose-300 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{saveError}</span>
                </div>
              )}

              {saveSuccess && (
                <div className="p-3 rounded-md border border-emerald-500/40 bg-emerald-950/30 text-xs text-emerald-300 flex items-center gap-2">
                  <Check className="w-4 h-4 shrink-0" />
                  <span>Настройки сохранены на сервере</span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-zinc-800 bg-zinc-900 flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-md border border-zinc-700 bg-zinc-950 hover:bg-zinc-800 text-xs font-medium text-zinc-200 cursor-pointer"
          >
            Закрыть
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving || isLoading}
            className="px-4 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {isSaving ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            <span>Сохранить настройки</span>
          </button>
        </div>
      </div>
    </div>
  );
};
