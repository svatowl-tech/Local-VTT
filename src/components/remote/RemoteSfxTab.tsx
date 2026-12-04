import React, { memo, useEffect, useState } from 'react';
import { Volume1, Monitor, Smartphone, Zap } from 'lucide-react';
import { audioEngine } from '../../services/audioEngine';
import { SoundEffect } from '../../types';
import { AudioPlaybackTarget } from './RemoteMusicTab';

interface Props {
  audioTarget: AudioPlaybackTarget;
  onAudioTargetChange: (target: AudioPlaybackTarget) => void;
}

const SFX_CATEGORIES = [
  { id: 'all', label: 'Все' },
  { id: 'combat', label: 'Бой' },
  { id: 'magic', label: 'Магия' },
  { id: 'weather', label: 'Погода' },
  { id: 'game', label: 'Кубики' },
  { id: 'dungeon', label: 'Подземелье' },
  { id: 'social', label: 'Таверна' },
];

export const RemoteSfxTab: React.FC<Props> = memo(
  ({ audioTarget, onAudioTargetChange }) => {
    const [engineState, setEngineState] = useState(() => audioEngine.getState());
    const [activeCategory, setActiveCategory] = useState<string>('all');
    const [triggeredId, setTriggeredId] = useState<string | null>(null);

    useEffect(() => {
      const unsub = audioEngine.subscribe(() => {
        setEngineState(audioEngine.getState());
      });
      return unsub;
    }, []);

    const useRemote = audioTarget === 'remote' && !!engineState.remoteState;
    const sfxVolume = useRemote
      ? engineState.remoteState!.sfxVolume
      : engineState.sfxVolume;
    const soundEffects =
      useRemote && engineState.remoteState!.soundEffects?.length
        ? engineState.remoteState!.soundEffects
        : engineState.soundEffects;

    const filteredEffects = soundEffects.filter(
      (sfx) => activeCategory === 'all' || sfx.category === activeCategory
    );

    const handleTriggerSfx = (sfx: SoundEffect) => {
      setTriggeredId(sfx.id);
      if (audioTarget === 'remote') {
        audioEngine.dispatchRemoteCommand({ action: 'playSfx', sfx });
      } else {
        audioEngine.playSoundEffect(sfx);
      }
      setTimeout(() => {
        setTriggeredId((prev) => (prev === sfx.id ? null : prev));
      }, 350);
    };

    const handleSfxVolume = (val: number) => {
      if (audioTarget === 'remote') {
        audioEngine.dispatchRemoteCommand({ action: 'setSfxVolume', value: val });
      } else {
        audioEngine.setSfxVolume(val);
      }
    };

    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-1.5 bg-zinc-900 p-1 rounded-2xl border border-zinc-800">
          <button
            type="button"
            onClick={() => onAudioTargetChange('remote')}
            className={`min-h-[44px] px-3 rounded-xl text-xs font-bold flex items-center justify-center space-x-2 transition-colors ${
              audioTarget === 'remote'
                ? 'bg-amber-500 text-zinc-950'
                : 'text-zinc-300 hover:bg-zinc-800'
            }`}
          >
            <Monitor className="w-4 h-4 shrink-0" />
            <span>На ПК / ТВ</span>
          </button>
          <button
            type="button"
            onClick={() => onAudioTargetChange('local')}
            className={`min-h-[44px] px-3 rounded-xl text-xs font-bold flex items-center justify-center space-x-2 transition-colors ${
              audioTarget === 'local'
                ? 'bg-amber-500 text-zinc-950'
                : 'text-zinc-300 hover:bg-zinc-800'
            }`}
          >
            <Smartphone className="w-4 h-4 shrink-0" />
            <span>На телефоне</span>
          </button>
        </div>

        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-3.5 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-zinc-400 flex items-center space-x-1.5">
              <Volume1 className="w-4 h-4 text-amber-400" />
              <span>Громкость эффектов</span>
            </span>
            <span className="font-mono tabular-nums text-zinc-200">
              {Math.round(sfxVolume * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={sfxVolume}
            onChange={(e) => handleSfxVolume(Number(e.target.value))}
            className="w-full h-3 accent-amber-500 cursor-pointer"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {SFX_CATEGORIES.map((cat) => {
            const active = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategory(cat.id)}
                className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold shrink-0 border transition-colors ${
                  active
                    ? 'bg-amber-500 text-zinc-950 border-amber-400'
                    : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:bg-zinc-800'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>

        {filteredEffects.length === 0 ? (
          <div className="bg-zinc-900/60 border border-dashed border-zinc-800 rounded-2xl p-6 text-center space-y-2">
            <Zap className="w-7 h-7 text-zinc-500 mx-auto" />
            <p className="text-sm text-zinc-400">В этой категории нет звуковых эффектов.</p>
            <button
              type="button"
              onClick={() => setActiveCategory('all')}
              className="min-h-[44px] px-4 rounded-xl bg-zinc-800 text-zinc-100 text-xs font-semibold"
            >
              Показать все эффекты
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            {filteredEffects.map((sfx) => {
              const isFlashing = triggeredId === sfx.id;
              return (
                <button
                  key={sfx.id}
                  type="button"
                  onClick={() => handleTriggerSfx(sfx)}
                  className={`min-h-[68px] p-3 rounded-2xl border text-left flex items-center space-x-3 transition-all active:scale-95 ${
                    isFlashing
                      ? 'bg-amber-500 text-zinc-950 border-amber-300 shadow-lg shadow-amber-500/20'
                      : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-100'
                  }`}
                >
                  <span className="text-2xl shrink-0">{sfx.icon || '🔊'}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold leading-tight truncate">
                      {sfx.name}
                    </span>
                    <span
                      className={`block text-[11px] capitalize mt-0.5 truncate ${
                        isFlashing ? 'text-zinc-900/80' : 'text-zinc-400'
                      }`}
                    >
                      {sfx.category || 'эффект'}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }
);
