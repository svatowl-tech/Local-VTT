import React, { useEffect, useState } from 'react';
import { ArrowDownCircle, X, RefreshCw, ChevronRight, Sparkles } from 'lucide-react';
import { updaterClient, UpdaterClientState } from '../services/updaterClient';

export const UpdateNotificationToast: React.FC = () => {
  const [state, setState] = useState<UpdaterClientState>(() => updaterClient.getSnapshot());

  useEffect(() => {
    updaterClient.start();
    return updaterClient.subscribe(setState);
  }, []);

  const status = state.status;
  const shouldShowApplying = state.applying;
  const shouldShowAvailable = Boolean(
    status && status.updateAvailable && !status.isDismissed && !state.popoverOpen
  );

  if (!shouldShowApplying && !shouldShowAvailable) {
    return null;
  }

  const targetTitle =
    status?.latestBuildName ||
    (status?.latestTag ? `Версия ${status.latestTag}` : `v${status?.latestVersion || ''}`);

  return (
    <div className="fixed bottom-4 right-4 z-50 max-w-sm w-[calc(100vw-2rem)] bg-zinc-950/95 backdrop-blur-md border border-amber-500/40 rounded-2xl shadow-2xl p-3.5 text-zinc-100 select-none animate-in fade-in slide-in-from-bottom-2 duration-200">
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0 mt-0.5">
            {state.applying ? (
              <RefreshCw className="w-4 h-4 text-amber-400 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4 text-amber-400" />
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-zinc-100 truncate">
                {state.applying ? 'Обновление AetherMap' : 'Доступно обновление'}
              </span>
              {!state.applying && targetTitle && (
                <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/30 text-[10px] font-mono text-amber-300 shrink-0">
                  {targetTitle}
                </span>
              )}
            </div>

            <p className="text-[11px] text-zinc-400 mt-1 line-clamp-2 leading-relaxed">
              {state.applying
                ? state.applyStage || 'Идёт загрузка и перезапуск...'
                : status?.releaseNotes?.trim() ||
                  `Обнаружен новый релиз в ${status?.githubRepo || 'GitHub'}. Текущая: v${status?.currentVersion || '1.0.0'}.`}
            </p>
          </div>
        </div>

        {!state.applying && (
          <button
            onClick={() => updaterClient.dismissCurrentUpdate()}
            className="p-1 text-zinc-500 hover:text-zinc-200 rounded-lg hover:bg-zinc-800/70 transition-colors shrink-0"
            title="Скрыть уведомление для этой версии"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {state.error && (
        <div className="mt-2 px-2.5 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-[11px] text-rose-300">
          {state.error}
        </div>
      )}

      {!state.applying && (
        <div className="mt-3 flex items-center gap-2">
          <button
            onClick={() => {
              if (status?.canAutoApply || status?.autoApplyMethod === 'tauri_download') {
                updaterClient.applyUpdate();
              } else {
                updaterClient.setPopoverOpen(true);
              }
            }}
            className="flex-1 h-8 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors active:scale-[0.99]"
          >
            <ArrowDownCircle className="w-3.5 h-3.5" />
            <span>
              {status?.canAutoApply
                ? 'Обновить сейчас'
                : status?.autoApplyMethod === 'tauri_download'
                  ? 'Скачать релиз'
                  : 'Как обновить'}
            </span>
          </button>

          <button
            onClick={() => updaterClient.setPopoverOpen(true)}
            className="h-8 px-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 text-xs font-medium flex items-center gap-1 transition-colors"
          >
            <span>Подробнее</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
