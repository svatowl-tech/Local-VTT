import React, { memo } from 'react';
import {
  Eye,
  EyeOff,
  Swords,
  Coffee,
  Beer,
  Compass,
  Skull,
  Flame,
  Volume2,
  VolumeX,
  PanelTopClose,
} from 'lucide-react';
import { PlayerBlackoutState } from '../../types';

interface Props {
  blackout?: PlayerBlackoutState;
  onToggleBlackout: () => void;
  onUpdateBlackout: (patch: Partial<PlayerBlackoutState>) => void;
}

const STORY_PRESETS = [
  {
    id: 'prep' as const,
    icon: Swords,
    label: 'Подготовка',
    title: 'Мастер подготавливает карту...',
    subtitle: 'Пожалуйста, подождите. Идет расстановка поля битвы и декораций',
  },
  {
    id: 'rest' as const,
    icon: Coffee,
    label: 'Привал',
    title: 'Короткий отдых отряда...',
    subtitle: 'Восстановите ячейки, перевяжите раны и распределите добычу',
  },
  {
    id: 'tavern' as const,
    icon: Beer,
    label: 'Таверна',
    title: 'Таверна «Пьяный дракон»',
    subtitle: 'Слухи у трактирщика, звон монет и кружка пенного эля',
  },
  {
    id: 'stealth' as const,
    icon: Compass,
    label: 'Тайна',
    title: 'Тайная комната / Загадка',
    subtitle: 'Осмотрите окружение, проверьте ловушки и рунические замки',
  },
  {
    id: 'boss' as const,
    icon: Skull,
    label: 'Босс',
    title: 'Надвигается тьма...',
    subtitle: 'Воздух тяжелеет, шаги чудовища сотрясают подземелье',
  },
];

export const RemoteCurtainTab: React.FC<Props> = memo(
  ({ blackout, onToggleBlackout, onUpdateBlackout }) => {
    const isEnabled = !!blackout?.enabled;
    const currentTitle = blackout?.title || 'Мастер подготавливает карту...';
    const currentSubtitle =
      blackout?.subtitle ||
      'Пожалуйста, подождите. Идет расстановка поля битвы и декораций';
    const activePreset = blackout?.preset || 'prep';
    const overlayDim = blackout?.overlayDim ?? 0.45;
    const blurAmount = blackout?.blurAmount ?? 0;
    const showEmbers = blackout?.showEmbers !== false;
    const hideCard = !!blackout?.hideCard;
    const soundEnabled = !!blackout?.soundEnabled;

    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onToggleBlackout}
          className={`w-full min-h-[60px] px-4 py-3.5 rounded-2xl border font-bold text-base flex items-center justify-between transition-all active:scale-[0.98] ${
            isEnabled
              ? 'bg-amber-500 text-zinc-950 border-amber-400 shadow-lg shadow-amber-500/20'
              : 'bg-zinc-900 text-zinc-100 border-zinc-700 hover:bg-zinc-800'
          }`}
        >
          <span className="flex items-center space-x-3">
            {isEnabled ? (
              <EyeOff className="w-6 h-6 shrink-0" />
            ) : (
              <Eye className="w-6 h-6 text-emerald-400 shrink-0" />
            )}
            <span className="text-left">
              <span className="block leading-tight">
                {isEnabled ? 'Заглушка включена' : 'Карта видна игрокам'}
              </span>
              <span
                className={`text-xs font-medium block mt-0.5 ${
                  isEnabled ? 'text-zinc-900/80' : 'text-zinc-400'
                }`}
              >
                {isEnabled
                  ? 'Нажмите, чтобы открыть стол'
                  : 'Нажмите, чтобы скрыть экран игроков'}
              </span>
            </span>
          </span>
          <span
            className={`px-3 py-1.5 rounded-xl text-xs font-bold uppercase tracking-wide ${
              isEnabled
                ? 'bg-zinc-950 text-amber-300'
                : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
            }`}
          >
            {isEnabled ? 'Открыть' : 'Скрыть'}
          </span>
        </button>

        <section className="space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 px-1">
            Быстрые сцены-пресеты
          </h2>
          <div className="grid grid-cols-2 gap-2">
            {STORY_PRESETS.map((preset) => {
              const Icon = preset.icon;
              const isSelected = activePreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() =>
                    onUpdateBlackout({
                      title: preset.title,
                      subtitle: preset.subtitle,
                      preset: preset.id,
                    })
                  }
                  className={`min-h-[52px] px-3 py-2.5 rounded-xl border text-left flex items-center space-x-2.5 transition-colors active:scale-[0.98] ${
                    isSelected
                      ? 'bg-amber-500/15 border-amber-500/60 text-amber-200'
                      : 'bg-zinc-900/90 border-zinc-800 text-zinc-200 hover:bg-zinc-800'
                  }`}
                >
                  <Icon
                    className={`w-5 h-5 shrink-0 ${
                      isSelected ? 'text-amber-400' : 'text-zinc-400'
                    }`}
                  />
                  <span className="text-sm font-semibold truncate">{preset.label}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-3.5 space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Текст на экране игроков
          </h2>
          <div className="space-y-2.5">
            <label className="block space-y-1">
              <span className="text-xs text-zinc-400">Заголовок</span>
              <input
                type="text"
                value={currentTitle}
                onChange={(e) => onUpdateBlackout({ title: e.target.value })}
                className="w-full min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-amber-500"
                placeholder="Заголовок заглушки"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-zinc-400">Подзаголовок</span>
              <textarea
                rows={2}
                value={currentSubtitle}
                onChange={(e) => onUpdateBlackout({ subtitle: e.target.value })}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-amber-500 resize-none"
                placeholder="Пояснение для игроков"
              />
            </label>
          </div>
        </section>

        <section className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-3.5 space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Оформление экрана
          </h2>

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => onUpdateBlackout({ showEmbers: !showEmbers })}
              className={`min-h-[48px] px-2 py-2 rounded-xl border text-xs font-semibold flex flex-col items-center justify-center gap-1 transition-colors ${
                showEmbers
                  ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                  : 'bg-zinc-950 border-zinc-800 text-zinc-400'
              }`}
            >
              <Flame className="w-4 h-4" />
              <span>Искры</span>
            </button>

            <button
              type="button"
              onClick={() => onUpdateBlackout({ hideCard: !hideCard })}
              className={`min-h-[48px] px-2 py-2 rounded-xl border text-xs font-semibold flex flex-col items-center justify-center gap-1 transition-colors ${
                hideCard
                  ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                  : 'bg-zinc-950 border-zinc-800 text-zinc-400'
              }`}
            >
              <PanelTopClose className="w-4 h-4" />
              <span>Без текста</span>
            </button>

            <button
              type="button"
              onClick={() => onUpdateBlackout({ soundEnabled: !soundEnabled })}
              className={`min-h-[48px] px-2 py-2 rounded-xl border text-xs font-semibold flex flex-col items-center justify-center gap-1 transition-colors ${
                soundEnabled
                  ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                  : 'bg-zinc-950 border-zinc-800 text-zinc-400'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              <span>Звук видео</span>
            </button>
          </div>

          <div className="space-y-3 pt-1">
            <label className="block space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-zinc-400">Затемнение фона</span>
                <span className="font-mono tabular-nums text-zinc-200">
                  {Math.round(overlayDim * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={0.95}
                step={0.05}
                value={overlayDim}
                onChange={(e) => onUpdateBlackout({ overlayDim: Number(e.target.value) })}
                className="w-full h-3 accent-amber-500 cursor-pointer"
              />
            </label>

            <label className="block space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-zinc-400">Размытие</span>
                <span className="font-mono tabular-nums text-zinc-200">{blurAmount} px</span>
              </div>
              <input
                type="range"
                min={0}
                max={24}
                step={1}
                value={blurAmount}
                onChange={(e) => onUpdateBlackout({ blurAmount: Number(e.target.value) })}
                className="w-full h-3 accent-amber-500 cursor-pointer"
              />
            </label>
          </div>
        </section>
      </div>
    );
  }
);
