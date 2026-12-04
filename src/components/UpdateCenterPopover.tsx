import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDownCircle,
  Check,
  Copy,
  ExternalLink,
  RefreshCw,
  Server,
  Settings2,
  Sparkles,
} from 'lucide-react';
import { UpdateChannel, updaterClient, UpdaterClientState } from '../services/updaterClient';

const RUNTIME_LABELS: Record<string, string> = {
  umbrel: 'Umbrel OS (Docker)',
  docker: 'Docker Container',
  tauri: 'Desktop App (Tauri)',
  node_git: 'Node.js + Git',
  node_standalone: 'Node.js Standalone',
};

export const UpdateCenterPopover: React.FC = () => {
  const [state, setState] = useState<UpdaterClientState>(() => updaterClient.getSnapshot());
  const [showSettings, setShowSettings] = useState(false);
  const [repoInput, setRepoInput] = useState('');
  const [channelInput, setChannelInput] = useState<UpdateChannel>('all');
  const [copiedCmd, setCopiedCmd] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    updaterClient.start();
    return updaterClient.subscribe((next) => {
      setState(next);
      if (next.status) {
        setRepoInput((prev) => prev || next.status!.githubRepo);
        setChannelInput(next.status.channel);
      }
    });
  }, []);

  useEffect(() => {
    if (!state.popoverOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        updaterClient.setPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [state.popoverOpen]);

  const status = state.status;
  const hasUpdate = Boolean(status?.updateAvailable);

  const handleCopyCommand = async () => {
    if (!status?.manualCommand) return;
    try {
      await navigator.clipboard.writeText(status.manualCommand);
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await updaterClient.updateConfig({
      githubRepo: repoInput,
      channel: channelInput,
    });
    if (ok) {
      setShowSettings(false);
    }
  };

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        onClick={() => updaterClient.setPopoverOpen(!state.popoverOpen)}
        className={`h-7 sm:h-8 px-2 rounded-lg text-xs font-medium border flex items-center space-x-1.5 transition-colors relative ${
          state.applying
            ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
            : hasUpdate
              ? 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/40'
              : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border-zinc-800'
        }`}
        title={
          hasUpdate
            ? `Доступно обновление: ${status?.latestBuildName || status?.latestTag}`
            : `Версия v${status?.currentVersion || '1.0.0'} • Проверить обновления`
        }
      >
        {state.applying || state.checking ? (
          <RefreshCw className="w-3.5 h-3.5 text-amber-400 animate-spin shrink-0" />
        ) : (
          <ArrowDownCircle
            className={`w-3.5 h-3.5 shrink-0 ${hasUpdate ? 'text-amber-400' : 'text-zinc-400'}`}
          />
        )}
        <span className="hidden xl:inline font-mono text-[11px]">
          v{status?.currentVersion || '1.0.0'}
        </span>
        {hasUpdate && !state.applying && (
          <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse shrink-0" />
        )}
      </button>

      {state.popoverOpen && (
        <div className="absolute right-0 mt-2 w-[340px] sm:w-[380px] bg-zinc-950 border border-zinc-800 rounded-2xl shadow-2xl p-4 z-50 text-zinc-100 select-text">
          <div className="flex items-center justify-between pb-3 border-b border-zinc-800/80">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-zinc-100">Обновления AetherMap</div>
                <div className="text-[10px] text-zinc-400 flex items-center gap-1.5 truncate">
                  <Server className="w-3 h-3 text-emerald-400 shrink-0" />
                  <span>{RUNTIME_LABELS[status?.runtimeType || 'docker'] || 'Server'}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                onClick={() => setShowSettings(!showSettings)}
                className={`p-1.5 rounded-lg border text-xs transition-colors ${
                  showSettings
                    ? 'bg-zinc-800 border-zinc-700 text-zinc-100'
                    : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                }`}
                title="Настройки источника GitHub"
              >
                <Settings2 className="w-3.5 h-3.5" />
              </button>

              <button
                onClick={() => updaterClient.checkForUpdates(true)}
                disabled={state.checking || state.applying}
                className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 disabled:opacity-50 transition-colors"
                title="Проверить обновления на GitHub"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${state.checking ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {showSettings && (
            <form onSubmit={handleSaveSettings} className="mt-3 p-3 rounded-xl bg-zinc-900/90 border border-zinc-800 space-y-2.5">
              <div>
                <label className="block text-[10px] uppercase tracking-wider text-zinc-400 mb-1">
                  Репозиторий GitHub (owner/repo)
                </label>
                <input
                  type="text"
                  value={repoInput}
                  onChange={(e) => setRepoInput(e.target.value)}
                  placeholder="svatowl-tech/Local-VTT"
                  className="w-full h-8 px-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs font-mono text-zinc-100 focus:outline-none focus:border-amber-500/60"
                />
              </div>

              <div>
                <label className="block text-[10px] uppercase tracking-wider text-zinc-400 mb-1">
                  Типы отслеживаемых релизов
                </label>
                <select
                  value={channelInput}
                  onChange={(e) => setChannelInput(e.target.value as UpdateChannel)}
                  className="w-full h-8 px-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-100 focus:outline-none focus:border-amber-500/60"
                >
                  <option value="all">Все релизы, теги и сборки main (Docker/Git)</option>
                  <option value="stable">Только стабильные релизы и теги (v*)</option>
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowSettings(false)}
                  className="h-7 px-2.5 rounded-lg bg-zinc-800 text-zinc-300 text-xs hover:bg-zinc-700"
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  className="h-7 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold text-xs"
                >
                  Сохранить
                </button>
              </div>
            </form>
          )}

          {/* Version summary */}
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
            <div className="p-2.5 rounded-xl bg-zinc-900/70 border border-zinc-800/80">
              <div className="text-[10px] text-zinc-500 uppercase">Установлено</div>
              <div className="font-mono font-bold text-zinc-100 mt-0.5">
                v{status?.currentVersion || '1.0.0'}
              </div>
              {status?.currentCommit && (
                <div className="text-[10px] font-mono text-zinc-500 truncate">
                  #{status.currentCommit.slice(0, 7)}
                </div>
              )}
            </div>

            <div className="p-2.5 rounded-xl bg-zinc-900/70 border border-zinc-800/80">
              <div className="text-[10px] text-zinc-500 uppercase">На GitHub</div>
              <div className={`font-mono font-bold mt-0.5 truncate ${hasUpdate ? 'text-amber-400' : 'text-emerald-400'}`}>
                {status?.latestBuildName || status?.latestTag || `v${status?.currentVersion || '1.0.0'}`}
              </div>
              {status?.publishedAt && (
                <div className="text-[10px] text-zinc-500 truncate">
                  {new Date(status.publishedAt).toLocaleDateString('ru-RU')}
                </div>
              )}
            </div>
          </div>

          {state.applying && (
            <div className="mt-3 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center gap-2.5">
              <RefreshCw className="w-4 h-4 text-amber-400 animate-spin shrink-0" />
              <div className="text-xs text-amber-200 leading-snug">
                {state.applyStage || 'Обновление выполняется...'}
              </div>
            </div>
          )}

          {state.error && (
            <div className="mt-3 p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
              {state.error}
            </div>
          )}

          {hasUpdate && !state.applying ? (
            <div className="mt-3 space-y-2.5">
              {status?.releaseNotes && (
                <div className="max-h-32 overflow-y-auto p-2.5 rounded-xl bg-zinc-900/60 border border-zinc-800 text-[11px] text-zinc-300 whitespace-pre-wrap leading-relaxed">
                  {status.releaseNotes}
                </div>
              )}

              {status?.canAutoApply ? (
                <button
                  onClick={() => updaterClient.applyUpdate()}
                  className="w-full h-9 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold text-xs flex items-center justify-center gap-2 transition-colors active:scale-[0.99]"
                >
                  <ArrowDownCircle className="w-4 h-4" />
                  <span>
                    {status.runtimeType === 'umbrel'
                      ? 'Обновить контейнер на Umbrel OS'
                      : 'Установить обновление автоматически'}
                  </span>
                </button>
              ) : status?.autoApplyMethod === 'tauri_download' ? (
                <button
                  onClick={() => updaterClient.applyUpdate()}
                  className="w-full h-9 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold text-xs flex items-center justify-center gap-2 transition-colors"
                >
                  <ArrowDownCircle className="w-4 h-4" />
                  <span>Скачать установщик для этого ПК</span>
                </button>
              ) : (
                <div className="p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 space-y-2">
                  <div className="text-[11px] text-zinc-300">
                    Обновите приложение через App Store в Umbrel OS или командой:
                  </div>
                  <div className="flex items-center gap-1.5">
                    <code className="flex-1 px-2 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-[10px] font-mono text-amber-300 truncate">
                      {status?.manualCommand}
                    </code>
                    <button
                      onClick={handleCopyCommand}
                      className="h-7 px-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 flex items-center gap-1 text-[11px]"
                      title="Скопировать команду"
                    >
                      {copiedCmd ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            !state.applying && (
              <div className="mt-3 p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-300 flex items-center gap-2">
                <Check className="w-4 h-4 shrink-0" />
                <span>У вас установлена последняя версия приложения.</span>
              </div>
            )
          )}

          {status?.releaseUrl && (
            <div className="mt-3 pt-2.5 border-t border-zinc-800/80 flex items-center justify-between text-[11px] text-zinc-400">
              <span className="truncate font-mono">{status.githubRepo}</span>
              <a
                href={status.releaseUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-amber-400 hover:text-amber-300 flex items-center gap-1 shrink-0"
              >
                <span>GitHub Releases</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
