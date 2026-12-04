import React, { memo, useEffect, useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Volume2,
  Monitor,
  Smartphone,
  ChevronDown,
  ChevronUp,
  Music,
} from 'lucide-react';
import { audioEngine } from '../../services/audioEngine';

export type AudioPlaybackTarget = 'remote' | 'local';

interface Props {
  audioTarget: AudioPlaybackTarget;
  onAudioTargetChange: (target: AudioPlaybackTarget) => void;
  hostOnline: boolean;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export const RemoteMusicTab: React.FC<Props> = memo(
  ({ audioTarget, onAudioTargetChange, hostOnline }) => {
    const [engineState, setEngineState] = useState(() => audioEngine.getState());
    const [expandedPlaylistId, setExpandedPlaylistId] = useState<string | null>(null);

    useEffect(() => {
      const unsub = audioEngine.subscribe(() => {
        setEngineState(audioEngine.getState());
      });
      if (audioTarget === 'remote') {
        audioEngine.dispatchRemoteCommand({ action: 'requestAudioState' });
      }
      return unsub;
    }, [audioTarget]);

    const useRemote = audioTarget === 'remote' && !!engineState.remoteState;
    const activePlaylistId = useRemote
      ? engineState.remoteState!.activePlaylistId
      : engineState.activePlaylistId;
    const activeTrackId = useRemote
      ? engineState.remoteState!.activeTrackId
      : engineState.activeTrackId;
    const isPlaying = useRemote ? engineState.remoteState!.isPlaying : engineState.isPlaying;
    const isShuffle = useRemote ? engineState.remoteState!.isShuffle : engineState.isShuffle;
    const isLoop = useRemote ? engineState.remoteState!.isLoop : engineState.isLoop;
    const volume = useRemote ? engineState.remoteState!.volume : engineState.volume;
    const currentTime = useRemote ? engineState.remoteState!.currentTime : engineState.currentTime;
    const duration = useRemote ? engineState.remoteState!.duration : engineState.duration;
    const playlists =
      useRemote && engineState.remoteState!.playlists?.length
        ? engineState.remoteState!.playlists
        : engineState.playlists;

    const currentPlaylist = playlists.find((p) => p.id === activePlaylistId) || null;
    const currentTrack =
      currentPlaylist?.tracks.find((t) => t.id === activeTrackId) || null;

    const handleTogglePlayPause = () => {
      if (audioTarget === 'remote') {
        audioEngine.dispatchRemoteCommand({ action: 'togglePlayPause' });
      } else {
        audioEngine.togglePlayPause();
      }
    };

    const handleNext = () => {
      if (audioTarget === 'remote') {
        audioEngine.dispatchRemoteCommand({ action: 'nextTrack' });
      } else {
        audioEngine.nextTrack();
      }
    };

    const handlePrev = () => {
      if (audioTarget === 'remote') {
        audioEngine.dispatchRemoteCommand({ action: 'prevTrack' });
      } else {
        audioEngine.prevTrack();
      }
    };

    const handleShuffle = () => {
      if (audioTarget === 'remote') {
        audioEngine.dispatchRemoteCommand({ action: 'setShuffle', value: !isShuffle });
      } else {
        audioEngine.setShuffle(!isShuffle);
      }
    };

    const handleLoop = () => {
      if (audioTarget === 'remote') {
        audioEngine.dispatchRemoteCommand({ action: 'setLoop', value: !isLoop });
      } else {
        audioEngine.setLoop(!isLoop);
      }
    };

    const handleVolumeChange = (nextVolume: number) => {
      if (audioTarget === 'remote') {
        audioEngine.dispatchRemoteCommand({ action: 'setVolume', value: nextVolume });
      } else {
        audioEngine.setVolume(nextVolume);
      }
    };

    const handlePlayPlaylist = (playlistId: string, trackId?: string) => {
      if (audioTarget === 'remote') {
        audioEngine.dispatchRemoteCommand({ action: 'playPlaylist', playlistId, trackId });
      } else {
        audioEngine.playPlaylist(playlistId, trackId);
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

        {audioTarget === 'remote' && !hostOnline && (
          <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2 text-xs text-amber-200">
            Откройте вкладку Мастера на ПК или экран /player на ТВ — команды полетят туда по сети.
          </div>
        )}

        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 space-y-4">
          <div className="flex items-center space-x-3">
            <div className="w-12 h-12 rounded-2xl bg-zinc-950 border border-zinc-800 flex items-center justify-center text-2xl shrink-0">
              {currentPlaylist?.icon || '🎵'}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold text-zinc-100 truncate">
                {currentTrack?.title || 'Трек не выбран'}
              </div>
              <div className="text-xs text-zinc-400 truncate mt-0.5">
                {currentPlaylist?.name || 'Выберите плейлист ниже'}
              </div>
            </div>
            {duration > 0 && (
              <div className="text-xs font-mono tabular-nums text-zinc-400 shrink-0">
                {formatTime(currentTime)} / {formatTime(duration)}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleShuffle}
              className={`w-12 h-12 rounded-xl border flex items-center justify-center transition-colors ${
                isShuffle
                  ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                  : 'bg-zinc-950 border-zinc-800 text-zinc-400'
              }`}
              aria-label="Перемешать"
            >
              <Shuffle className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={handlePrev}
              className="w-12 h-12 rounded-xl bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 flex items-center justify-center text-zinc-200 active:scale-95"
              aria-label="Предыдущий трек"
            >
              <SkipBack className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={handleTogglePlayPause}
              className="w-16 h-14 rounded-2xl bg-amber-500 hover:bg-amber-400 text-zinc-950 flex items-center justify-center shadow-lg active:scale-95"
              aria-label={isPlaying ? 'Пауза' : 'Воспроизвести'}
            >
              {isPlaying ? (
                <Pause className="w-6 h-6 fill-current" />
              ) : (
                <Play className="w-6 h-6 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={handleNext}
              className="w-12 h-12 rounded-xl bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 flex items-center justify-center text-zinc-200 active:scale-95"
              aria-label="Следующий трек"
            >
              <SkipForward className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={handleLoop}
              className={`w-12 h-12 rounded-xl border flex items-center justify-center transition-colors ${
                isLoop
                  ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                  : 'bg-zinc-950 border-zinc-800 text-zinc-400'
              }`}
              aria-label="Повтор"
            >
              <Repeat className="w-5 h-5" />
            </button>
          </div>

          <label className="block space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-zinc-400 flex items-center space-x-1.5">
                <Volume2 className="w-4 h-4 text-amber-400" />
                <span>Громкость музыки</span>
              </span>
              <span className="font-mono tabular-nums text-zinc-200">
                {Math.round(volume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={volume}
              onChange={(e) => handleVolumeChange(Number(e.target.value))}
              className="w-full h-3 accent-amber-500 cursor-pointer"
            />
          </label>
        </div>

        <section className="space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 px-1">
            Плейлисты ({playlists.length})
          </h2>

          {playlists.length === 0 ? (
            <div className="bg-zinc-900/60 border border-dashed border-zinc-800 rounded-2xl p-6 text-center space-y-2">
              <Music className="w-7 h-7 text-zinc-500 mx-auto" />
              <p className="text-sm text-zinc-400">Плейлисты пока не загружены.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {playlists.map((pl) => {
                const isSelected = activePlaylistId === pl.id;
                const isExpanded = expandedPlaylistId === pl.id;
                return (
                  <div
                    key={pl.id}
                    className={`rounded-2xl border overflow-hidden transition-colors ${
                      isSelected
                        ? 'bg-amber-500/10 border-amber-500/60'
                        : 'bg-zinc-900/90 border-zinc-800'
                    }`}
                  >
                    <div className="flex items-center justify-between p-2 gap-2">
                      <button
                        type="button"
                        onClick={() => handlePlayPlaylist(pl.id)}
                        className="flex items-center space-x-3 flex-1 min-w-0 min-h-[48px] px-1.5 text-left"
                      >
                        <span className="text-xl shrink-0">{pl.icon || '🎵'}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-bold text-zinc-100 truncate">
                            {pl.name}
                          </span>
                          <span className="block text-xs text-zinc-400 tabular-nums">
                            Треков: {pl.tracks.length}
                          </span>
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setExpandedPlaylistId(isExpanded ? null : pl.id)
                        }
                        className="w-11 h-11 rounded-xl bg-zinc-950 border border-zinc-800 flex items-center justify-center text-zinc-400 shrink-0"
                        aria-label="Показать треки"
                      >
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </button>
                    </div>

                    {isExpanded && (
                      <div className="border-t border-zinc-800/80 px-2 pb-2 pt-1.5 space-y-1">
                        {pl.tracks.length === 0 ? (
                          <p className="text-xs text-zinc-500 px-2 py-2">
                            В этом плейлисте пока нет треков.
                          </p>
                        ) : (
                          pl.tracks.map((track) => {
                            const isTrackActive = isSelected && activeTrackId === track.id;
                            return (
                              <button
                                key={track.id}
                                type="button"
                                onClick={() => handlePlayPlaylist(pl.id, track.id)}
                                className={`w-full min-h-[44px] px-3 rounded-xl text-left text-xs flex items-center justify-between transition-colors ${
                                  isTrackActive
                                    ? 'bg-amber-500 text-zinc-950 font-bold'
                                    : 'bg-zinc-950/70 hover:bg-zinc-800 text-zinc-200'
                                }`}
                              >
                                <span className="truncate pr-2">{track.title}</span>
                                {track.artist && (
                                  <span
                                    className={`text-[11px] truncate shrink-0 max-w-[110px] ${
                                      isTrackActive ? 'text-zinc-900' : 'text-zinc-500'
                                    }`}
                                  >
                                    {track.artist}
                                  </span>
                                )}
                              </button>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    );
  }
);
