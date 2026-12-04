import React, { useState, useEffect, useRef } from 'react';
import QRCode from 'qrcode';
import {
  Tv,
  Copy,
  Check,
  ExternalLink,
  Wifi,
  WifiOff,
  Users,
  Smartphone,
} from 'lucide-react';
import { wsSyncClient, WsStatusSnapshot } from '../services/wsSyncClient';
import { copyToClipboard } from '../utils/clipboardUtils';

interface Props {
  onOpenPlayerWindow: () => void;
}

export const ScreenConnectPopover: React.FC<Props> = ({ onOpenPlayerWindow }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [qrMode, setQrMode] = useState<'player' | 'remote'>('player');
  const [wsSnapshot, setWsSnapshot] = useState<WsStatusSnapshot>(() =>
    wsSyncClient.getStatusSnapshot()
  );
  const [copied, setCopied] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const containerRef = useRef<HTMLDivElement>(null);

  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : '';
  const playerUrl = origin ? `${origin}/player` : '/player';
  const remoteUrl = origin ? `${origin}/remote` : '/remote';
  const activeUrl = qrMode === 'player' ? playerUrl : remoteUrl;

  useEffect(() => {
    const unsub = wsSyncClient.subscribeStatus((snap) => {
      setWsSnapshot(snap);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    QRCode.toDataURL(activeUrl, {
      margin: 1,
      width: 148,
      color: {
        dark: '#f4f4f5',
        light: '#09090b',
      },
    })
      .then((dataUrl) => {
        if (active) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [isOpen, activeUrl]);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isOpen]);

  const handleCopyUrl = async () => {
    const ok = await copyToClipboard(activeUrl);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const isConnected = wsSnapshot.status === 'connected';
  const isConnecting = wsSnapshot.status === 'connecting';
  const playerCount = wsSnapshot.presence.playerCount;
  const remoteCount = wsSnapshot.presence.remoteCount || 0;

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        onClick={() => setIsOpen((prev) => !prev)}
        className={`h-7 sm:h-8 px-2 rounded-lg text-xs font-medium flex items-center space-x-1.5 border transition-colors ${
          isConnected
            ? 'bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
            : isConnecting
            ? 'bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border-amber-500/30'
            : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-400 border-zinc-800'
        }`}
        title="Подключение экрана игроков и пульта на телефоне"
      >
        {isConnected ? (
          <Wifi className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
        ) : (
          <WifiOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
        )}
        <span className="hidden xl:inline">Экраны</span>
        <span className="px-1.5 py-0.2 rounded-full bg-zinc-950/70 font-mono text-[10px] text-zinc-200 border border-zinc-800 tabular-nums">
          {playerCount + remoteCount}
        </span>
      </button>

      {isOpen && (
        <div className="fixed sm:absolute right-2 sm:right-0 top-12 sm:top-10 w-84 max-w-[calc(100vw-1rem)] bg-zinc-950 border border-zinc-800 rounded-2xl shadow-2xl p-3.5 z-50 text-zinc-100 space-y-3">
          <div className="flex items-center justify-between border-b border-zinc-800/80 pb-2">
            <div className="flex items-center space-x-2">
              {qrMode === 'player' ? (
                <Tv className="w-4 h-4 text-amber-400" />
              ) : (
                <Smartphone className="w-4 h-4 text-amber-400" />
              )}
              <span className="text-xs font-bold tracking-wide">
                {qrMode === 'player' ? 'Экран игроков (/player)' : 'Пульт телефона (/remote)'}
              </span>
            </div>
            <span
              className={`inline-flex items-center space-x-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                isConnected
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  isConnected ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
                }`}
              />
              <span>{isConnected ? 'Онлайн' : isConnecting ? 'Подключение...' : 'Офлайн'}</span>
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1 bg-zinc-900 p-1 rounded-xl border border-zinc-800">
            <button
              type="button"
              onClick={() => setQrMode('player')}
              className={`py-1.5 px-2 rounded-lg text-xs font-semibold flex items-center justify-center space-x-1.5 transition-colors ${
                qrMode === 'player'
                  ? 'bg-amber-500 text-zinc-950'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Tv className="w-3.5 h-3.5" />
              <span>ТВ (/player)</span>
            </button>
            <button
              type="button"
              onClick={() => setQrMode('remote')}
              className={`py-1.5 px-2 rounded-lg text-xs font-semibold flex items-center justify-center space-x-1.5 transition-colors ${
                qrMode === 'remote'
                  ? 'bg-amber-500 text-zinc-950'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>Телефон (/remote)</span>
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5 text-[11px]">
            <div className="bg-zinc-900/90 border border-zinc-800 rounded-xl p-2 flex items-center justify-between">
              <span className="text-zinc-400">Мастера</span>
              <span className="font-mono font-bold text-amber-300 tabular-nums">
                {wsSnapshot.presence.masterCount}
              </span>
            </div>
            <div className="bg-zinc-900/90 border border-zinc-800 rounded-xl p-2 flex items-center justify-between">
              <span className="text-zinc-400 flex items-center space-x-1">
                <Users className="w-3 h-3 text-emerald-400" />
                <span>ТВ</span>
              </span>
              <span className="font-mono font-bold text-emerald-300 tabular-nums">
                {playerCount}
              </span>
            </div>
            <div className="bg-zinc-900/90 border border-zinc-800 rounded-xl p-2 flex items-center justify-between">
              <span className="text-zinc-400">Пульты</span>
              <span className="font-mono font-bold text-sky-300 tabular-nums">
                {remoteCount}
              </span>
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="text-[11px] text-zinc-400 block">
              {qrMode === 'player'
                ? 'Откройте на втором мониторе или ТВ:'
                : 'Откройте на телефоне для управления с дивана:'}
            </span>
            <div className="flex items-center space-x-1.5">
              <input
                type="text"
                readOnly
                value={activeUrl}
                onFocus={(e) => e.target.select()}
                className="flex-1 min-w-0 bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-[11px] font-mono text-zinc-200 focus:outline-none focus:border-amber-500/50"
              />
              <button
                onClick={handleCopyUrl}
                className="px-2.5 py-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg text-xs text-zinc-200 flex items-center space-x-1 shrink-0 transition-colors"
                title="Скопировать ссылку"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-[11px] text-emerald-300">OK</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-amber-400" />
                    <span className="text-[11px]">Копия</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {qrDataUrl && (
            <div className="flex items-center space-x-3 bg-zinc-900/60 border border-zinc-800/80 rounded-xl p-2.5">
              <img
                src={qrDataUrl}
                alt="QR-код подключения"
                className="w-24 h-24 rounded-lg shrink-0 border border-zinc-800 bg-zinc-950"
              />
              <div className="text-[11px] text-zinc-400 leading-snug space-y-1">
                <p className="font-semibold text-zinc-200">
                  {qrMode === 'player' ? 'QR для ТВ и проектора' : 'QR для пульта Мастера'}
                </p>
                <p>
                  {qrMode === 'player'
                    ? 'Отсканируйте, чтобы открыть проекцию игроков по локальной сети или Tailscale.'
                    : 'Управляйте заглушкой, боем, музыкой, саундпадом и генераторами прямо с телефона.'}
                </p>
              </div>
            </div>
          )}

          {qrMode === 'player' ? (
            <button
              onClick={() => {
                onOpenPlayerWindow();
                setIsOpen(false);
              }}
              className="w-full py-2 px-3 bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold text-xs rounded-xl flex items-center justify-center space-x-1.5 transition-colors shadow"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Открыть /player в новом окне</span>
            </button>
          ) : (
            <button
              onClick={() => {
                if (typeof window !== 'undefined') {
                  window.location.href = '/remote';
                }
              }}
              className="w-full py-2 px-3 bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold text-xs rounded-xl flex items-center justify-center space-x-1.5 transition-colors shadow"
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>Открыть пульт здесь</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
