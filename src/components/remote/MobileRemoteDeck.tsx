import React, { useEffect, useState } from 'react';
import {
  Eye,
  EyeOff,
  Swords,
  Music,
  Zap,
  Dices,
  LayoutTemplate,
} from 'lucide-react';
import { MapItem, PlayerBlackoutState, TabletopSessionState } from '../../types';
import { wsSyncClient, WsStatusSnapshot } from '../../services/wsSyncClient';
import { audioEngine } from '../../services/audioEngine';
import { initiativeEngine } from '../../services/initiativeEngine';
import { UpdateCenterPopover } from '../UpdateCenterPopover';
import { RemoteCurtainTab } from './RemoteCurtainTab';
import { RemoteCombatTab } from './RemoteCombatTab';
import { RemoteMusicTab, AudioPlaybackTarget } from './RemoteMusicTab';
import { RemoteSfxTab } from './RemoteSfxTab';
import { RemoteGeneratorsTab } from './RemoteGeneratorsTab';

type RemoteTabId = 'curtain' | 'combat' | 'music' | 'sfx' | 'generators';

interface Props {
  session: TabletopSessionState;
  onTogglePlayerBlackout: () => void;
  onUpdatePlayerBlackout: (patch: Partial<PlayerBlackoutState>) => void;
  onImportMapItem: (item: MapItem) => void;
  onSwitchToDesktop: () => void;
}

export const MobileRemoteDeck: React.FC<Props> = ({
  session,
  onTogglePlayerBlackout,
  onUpdatePlayerBlackout,
  onImportMapItem,
  onSwitchToDesktop,
}) => {
  const [activeTab, setActiveTab] = useState<RemoteTabId>('curtain');
  const [wsSnapshot, setWsSnapshot] = useState<WsStatusSnapshot>(() =>
    wsSyncClient.getStatusSnapshot()
  );
  const [audioTarget, setAudioTarget] = useState<AudioPlaybackTarget>('remote');
  const [isAudioPlaying, setIsAudioPlaying] = useState<boolean>(false);
  const [combatState, setCombatState] = useState(() => initiativeEngine.getEncounter());

  useEffect(() => {
    const unsubWs = wsSyncClient.subscribeStatus((snap) => {
      setWsSnapshot(snap);
    });
    const unsubAudio = audioEngine.subscribe(() => {
      const s = audioEngine.getState();
      const playing =
        audioTarget === 'remote' && s.remoteState
          ? s.remoteState.isPlaying
          : s.isPlaying;
      setIsAudioPlaying(playing);
    });
    const unsubCombat = initiativeEngine.subscribe(() => {
      setCombatState({ ...initiativeEngine.getEncounter() });
    });

    return () => {
      unsubWs();
      unsubAudio();
      unsubCombat();
    };
  }, [audioTarget]);

  const isConnected = wsSnapshot.status === 'connected';
  const isConnecting = wsSnapshot.status === 'connecting';
  const hostOnline =
    wsSnapshot.presence.masterCount > 0 || wsSnapshot.presence.playerCount > 0;
  const isBlackoutOn = !!session.playerBlackout?.enabled;

  const tabs: {
    id: RemoteTabId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: string | null;
    highlight?: boolean;
  }[] = [
    {
      id: 'curtain',
      label: 'Заглушка',
      icon: isBlackoutOn ? EyeOff : Eye,
      highlight: isBlackoutOn,
    },
    {
      id: 'combat',
      label: 'Бой',
      icon: Swords,
      badge: combatState.inCombat ? `Р${combatState.round}` : null,
      highlight: combatState.inCombat,
    },
    {
      id: 'music',
      label: 'Музыка',
      icon: Music,
      highlight: isAudioPlaying,
    },
    {
      id: 'sfx',
      label: 'Саунпад',
      icon: Zap,
    },
    {
      id: 'generators',
      label: 'Генератор',
      icon: Dices,
    },
  ];

  return (
    <div className="w-full h-[100dvh] bg-zinc-950 text-zinc-100 flex flex-col overflow-hidden font-sans select-none">
      <header className="h-12 shrink-0 border-b border-zinc-800 px-3 flex items-center justify-between gap-2 bg-zinc-950">
        <div className="flex items-center space-x-2 min-w-0">
          <span className="font-bold text-sm tracking-wide text-zinc-100 truncate">
            Пульт Мастера
          </span>
          <span className="text-zinc-700">·</span>
          <span
            className={`text-xs font-medium flex items-center space-x-1.5 shrink-0 ${
              isConnected
                ? 'text-emerald-400'
                : isConnecting
                ? 'text-amber-400'
                : 'text-rose-400'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                isConnected
                  ? 'bg-emerald-400 animate-pulse'
                  : isConnecting
                  ? 'bg-amber-400'
                  : 'bg-rose-400'
              }`}
            />
            <span>
              {isConnected ? 'Онлайн' : isConnecting ? 'Связь...' : 'Офлайн'}
            </span>
          </span>
        </div>

        <div className="flex items-center space-x-1.5 shrink-0">
          <UpdateCenterPopover />
          <button
            type="button"
            onClick={onSwitchToDesktop}
            className="h-8 px-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-semibold text-zinc-200 flex items-center space-x-1.5 transition-colors"
            title="Перейти к полному столу с картой"
          >
            <LayoutTemplate className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>Полный стол</span>
          </button>
        </div>
      </header>

      <main className="flex-1 min-h-0 overflow-y-auto px-3 py-3">
        {activeTab === 'curtain' && (
          <RemoteCurtainTab
            blackout={session.playerBlackout}
            onToggleBlackout={onTogglePlayerBlackout}
            onUpdateBlackout={onUpdatePlayerBlackout}
          />
        )}
        {activeTab === 'combat' && <RemoteCombatTab />}
        {activeTab === 'music' && (
          <RemoteMusicTab
            audioTarget={audioTarget}
            onAudioTargetChange={setAudioTarget}
            hostOnline={hostOnline}
          />
        )}
        {activeTab === 'sfx' && (
          <RemoteSfxTab
            audioTarget={audioTarget}
            onAudioTargetChange={setAudioTarget}
          />
        )}
        {activeTab === 'generators' && (
          <RemoteGeneratorsTab
            onImportMapItem={onImportMapItem}
            audioTarget={audioTarget}
          />
        )}
      </main>

      <nav
        aria-label="Навигация пульта Мастера"
        className="h-16 shrink-0 border-t border-zinc-800 bg-zinc-950 grid grid-cols-5 px-1 pb-[env(safe-area-inset-bottom)]"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-xl my-1 transition-colors relative ${
                active
                  ? 'text-amber-400 bg-amber-500/12'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <div className="relative">
                <Icon className="w-5 h-5" />
                {tab.highlight && !active && (
                  <span className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-amber-400" />
                )}
              </div>
              <span className="text-[11px] font-semibold leading-none tracking-tight">
                {tab.badge ? `${tab.label} · ${tab.badge}` : tab.label}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
