import React, { useState } from 'react';
import {
  Check,
  Copy,
  RefreshCw,
  X,
  AlertCircle,
  Loader2,
  Settings,
} from 'lucide-react';
import { requestOpenAiSettings } from '../../services/aiConfigService';

interface AiAssistInlinePanelProps {
  title: string;
  isLoading: boolean;
  error?: string | null;
  text?: string | null;
  onApply?: (text: string) => void;
  applyLabel?: string;
  onRetry?: () => void;
  onCancel?: () => void;
  onClose: () => void;
}

export const AiAssistInlinePanel: React.FC<AiAssistInlinePanelProps> = ({
  title,
  isLoading,
  error,
  text,
  onApply,
  applyLabel = 'Применить',
  onRetry,
  onCancel,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div className="rounded-lg border border-zinc-700 bg-zinc-900 p-3 space-y-2 text-xs text-zinc-200">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-amber-300 truncate">{title}</span>
        <button
          type="button"
          onClick={isLoading && onCancel ? onCancel : onClose}
          aria-label="Закрыть"
          className="p-0.5 rounded text-zinc-500 hover:text-zinc-200 cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-between gap-3 py-1.5 text-zinc-400">
          <div className="flex items-center gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
            <span>Обработка запроса...</span>
          </div>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="px-2 py-1 rounded border border-zinc-700 bg-zinc-950 hover:bg-zinc-800 text-zinc-300 cursor-pointer"
            >
              Отмена
            </button>
          )}
        </div>
      ) : error ? (
        <div className="space-y-2">
          <div className="flex items-start gap-2 text-rose-300">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={requestOpenAiSettings}
              className="px-2 py-1 rounded border border-zinc-700 bg-zinc-950 hover:bg-zinc-800 text-zinc-200 flex items-center gap-1 cursor-pointer"
            >
              <Settings className="w-3 h-3 text-amber-400" />
              <span>Настройки ИИ</span>
            </button>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="px-2 py-1 rounded border border-zinc-700 bg-zinc-950 hover:bg-zinc-800 text-zinc-200 flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Повторить</span>
              </button>
            )}
          </div>
        </div>
      ) : text ? (
        <div className="space-y-2">
          <div className="whitespace-pre-wrap leading-relaxed text-zinc-200 max-h-56 overflow-y-auto bg-zinc-950 border border-zinc-800 rounded-md p-2.5">
            {text}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={handleCopy}
              className="px-2 py-1 rounded border border-zinc-700 bg-zinc-950 hover:bg-zinc-800 text-zinc-300 flex items-center gap-1 cursor-pointer"
            >
              {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              <span>{copied ? 'Скопировано' : 'Копировать'}</span>
            </button>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="px-2 py-1 rounded border border-zinc-700 bg-zinc-950 hover:bg-zinc-800 text-zinc-300 flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Повторить</span>
              </button>
            )}
            {onApply && (
              <button
                type="button"
                onClick={() => onApply(text)}
                className="px-2.5 py-1 rounded bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold cursor-pointer"
              >
                {applyLabel}
              </button>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
};
