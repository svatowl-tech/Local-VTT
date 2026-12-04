import React, { useState } from 'react';
import {
  Server,
  Key,
  RefreshCw,
  Eye,
  EyeOff,
  Save,
  Check,
  AlertCircle,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { DEFAULT_ENDPOINT_PRESETS, polzaService } from '../../services/polzaService';

interface AiEndpointConfigBarProps {
  baseUrl: string;
  apiKey: string;
  hasEnvKey: boolean;
  hasSavedKey?: boolean;
  isLoadingModels: boolean;
  modelsCount: number;
  modelsSource?: 'openai_models' | 'ollama_tags' | 'error' | null;
  modelsError?: string | null;
  textModel?: string;
  imageModel?: string;
  onBaseUrlChange: (url: string) => void;
  onApiKeyChange: (key: string) => void;
  onRefreshModels: (overrideUrl?: string, overrideKey?: string) => Promise<void> | void;
  defaultExpanded?: boolean;
}

export const AiEndpointConfigBar: React.FC<AiEndpointConfigBarProps> = ({
  baseUrl,
  apiKey,
  hasEnvKey,
  hasSavedKey = false,
  isLoadingModels,
  modelsCount,
  modelsSource,
  modelsError,
  textModel,
  imageModel,
  onBaseUrlChange,
  onApiKeyChange,
  onRefreshModels,
  defaultExpanded = false,
}) => {
  const [isExpanded, setIsExpanded] = useState(defaultExpanded);
  const [showKey, setShowKey] = useState(false);
  const [isSavingServer, setIsSavingServer] = useState(false);
  const [savedToast, setSavedToast] = useState(false);

  const normalizedPreview = (baseUrl || '').trim() || 'https://api.openai.com/v1';
  const isLocal =
    normalizedPreview.includes('localhost') ||
    normalizedPreview.includes('127.0.0.1') ||
    normalizedPreview.includes('192.168.') ||
    normalizedPreview.includes('10.') ||
    normalizedPreview.includes(':11434') ||
    normalizedPreview.includes(':8080') ||
    normalizedPreview.includes(':1234') ||
    normalizedPreview.toLowerCase().includes('ollama') ||
    normalizedPreview.toLowerCase().includes('llama');

  const hasAnyKey = Boolean(apiKey.trim()) || hasEnvKey || hasSavedKey;

  const handlePresetClick = (presetUrl: string) => {
    onBaseUrlChange(presetUrl);
    polzaService.setStoredBaseUrl(presetUrl);
    void onRefreshModels(presetUrl, apiKey);
  };

  const handleSaveToServer = async () => {
    setIsSavingServer(true);
    try {
      await polzaService.saveServerConfig({
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim(),
        textModel,
        imageModel,
      });
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 2500);
    } catch (e) {
      console.error('[AiEndpointConfigBar] Save server config error:', e);
    } finally {
      setIsSavingServer(false);
    }
  };

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 overflow-hidden">
      {/* Compact Summary Bar */}
      <div className="px-3 py-2 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setIsExpanded((v) => !v)}
          className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer group"
        >
          <Server className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11px] font-semibold text-zinc-200 group-hover:text-amber-300 transition-colors">
                OpenAI API
              </span>
              <span className="text-[11px] font-mono text-zinc-400 truncate max-w-[210px] sm:max-w-[260px]">
                {normalizedPreview}
              </span>
              {isLocal ? (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  Локально
                </span>
              ) : hasAnyKey ? (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
                  Ключ задан
                </span>
              ) : (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                  Без ключа
                </span>
              )}
            </div>
          </div>
          {isExpanded ? (
            <ChevronUp className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
          )}
        </button>

        <button
          type="button"
          onClick={() => onRefreshModels()}
          disabled={isLoadingModels}
          title="Загрузить список моделей с указанного эндпоинта"
          className="px-2 py-1 rounded-lg bg-zinc-950 hover:bg-zinc-800 border border-zinc-700 text-[11px] font-medium text-zinc-200 flex items-center gap-1 shrink-0 disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`w-3 h-3 text-amber-400 ${isLoadingModels ? 'animate-spin' : ''}`} />
          <span className="hidden sm:inline">Модели</span>
          {modelsCount > 0 && (
            <span className="text-[10px] text-amber-400 font-mono">({modelsCount})</span>
          )}
        </button>
      </div>

      {/* Expandable Endpoint & Key Configurator */}
      {isExpanded && (
        <div className="px-3 pb-3 pt-2 border-t border-zinc-800/80 space-y-2.5 bg-zinc-950/60">
          {/* Quick Presets */}
          <div className="flex flex-wrap items-center gap-1">
            {DEFAULT_ENDPOINT_PRESETS.map((preset) => {
              const active = baseUrl.trim() === preset.url;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handlePresetClick(preset.url)}
                  title={`${preset.url} — ${preset.hint}`}
                  className={`px-2 py-1 rounded-lg text-[10px] font-medium border transition-colors cursor-pointer ${
                    active
                      ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          {/* Base URL Input */}
          <div className="space-y-1">
            <label className="text-[10px] font-medium text-zinc-400 flex items-center justify-between">
              <span>Адрес сервера (OpenAI Base URL)</span>
              <span className="text-zinc-500 font-mono">/v1 добавится автоматически</span>
            </label>
            <input
              type="text"
              value={baseUrl}
              onChange={(e) => {
                const next = e.target.value;
                onBaseUrlChange(next);
                polzaService.setStoredBaseUrl(next);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void onRefreshModels();
                }
              }}
              placeholder="http://localhost:11434/v1 или https://api.openai.com/v1"
              className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-amber-500"
            />
          </div>

          {/* API Key Input */}
          <div className="space-y-1">
            <label className="text-[10px] font-medium text-zinc-400 flex items-center justify-between">
              <span className="flex items-center gap-1">
                <Key className="w-3 h-3 text-amber-400" />
                <span>API Ключ</span>
              </span>
              <span className="text-zinc-500">
                {hasEnvKey || hasSavedKey ? 'Есть ключ на сервере (можно переопределить)' : 'Необязательно для Ollama / llama.cpp'}
              </span>
            </label>
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <input
                  type={showKey ? 'text' : 'password'}
                  value={apiKey}
                  onChange={(e) => {
                    const next = e.target.value;
                    onApiKeyChange(next);
                    polzaService.setStoredApiKey(next);
                  }}
                  placeholder="sk-... (оставьте пустым для локальных моделей)"
                  className="w-full pl-2.5 pr-8 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-amber-500"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((s) => !s)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                  title={showKey ? 'Скрыть ключ' : 'Показать ключ'}
                >
                  {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>

              <button
                type="button"
                onClick={() => onRefreshModels()}
                disabled={isLoadingModels}
                className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-[11px] font-semibold flex items-center gap-1 shrink-0 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${isLoadingModels ? 'animate-spin' : ''}`} />
                <span>Загрузить модели</span>
              </button>

              <button
                type="button"
                onClick={handleSaveToServer}
                disabled={isSavingServer}
                title="Сохранить этот адрес и ключ в конфиг сервера (для всех устройств)"
                className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1 shrink-0 cursor-pointer transition-colors ${
                  savedToast
                    ? 'bg-emerald-600/20 border-emerald-500/50 text-emerald-300'
                    : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-700 text-zinc-300'
                }`}
              >
                {savedToast ? <Check className="w-3 h-3 text-emerald-400" /> : <Save className="w-3 h-3 text-zinc-400" />}
                <span className="hidden sm:inline">{savedToast ? 'Сохранено' : 'На сервер'}</span>
              </button>
            </div>
          </div>

          {/* Discovery Status */}
          {modelsError ? (
            <div className="p-2 rounded-lg bg-amber-950/30 border border-amber-800/40 text-[11px] text-amber-300 flex items-start gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
              <span>{modelsError} (можно выбрать пресет или ввести ID модели вручную)</span>
            </div>
          ) : modelsCount > 0 ? (
            <div className="text-[11px] text-emerald-400/90 flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span>
                Загружено моделей: {modelsCount}
                {modelsSource === 'ollama_tags'
                  ? ' (через Ollama /api/tags)'
                  : modelsSource === 'openai_models'
                  ? ' (через OpenAI /v1/models)'
                  : ''}
              </span>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
};
