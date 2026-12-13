import {
  AudioPlaylist,
  CameraFrame,
  LaserPointer,
  PlayerBlackoutState,
  SoundEffect,
  TabletopSessionState,
} from '../types';
import { isStandaloneTauriRuntime } from '../utils/apiUrlHelper';

export type WsConnectionStatus = 'connected' | 'connecting' | 'disconnected';
export type WsClientRole = 'master' | 'player' | 'remote';

export interface WsPresenceState {
  masterCount: number;
  playerCount: number;
  remoteCount: number;
  totalClients: number;
}

export interface WsStatusSnapshot {
  status: WsConnectionStatus;
  presence: WsPresenceState;
  lastMessageAt: number;
}

export interface RemoteAudioCommand {
  action:
    | 'playPlaylist'
    | 'playTrack'
    | 'togglePlayPause'
    | 'nextTrack'
    | 'prevTrack'
    | 'setShuffle'
    | 'setLoop'
    | 'setVolume'
    | 'setSfxVolume'
    | 'seek'
    | 'playSfx'
    | 'requestAudioState';
  playlistId?: string;
  trackId?: string;
  value?: number | boolean;
  sfx?: SoundEffect | string;
}

export interface RemoteAudioStateSnapshot {
  activePlaylistId: string | null;
  activeTrackId: string | null;
  isPlaying: boolean;
  isShuffle: boolean;
  isLoop: boolean;
  volume: number;
  sfxVolume: number;
  currentTime: number;
  duration: number;
  playlists: AudioPlaylist[];
  soundEffects: SoundEffect[];
  updatedAt: number;
}

export interface WsIncomingEvent {
  type: string;
  session?: TabletopSessionState;
  patch?: Partial<TabletopSessionState>;
  camera?: CameraFrame;
  laser?: LaserPointer | null;
  playerBlackout?: PlayerBlackoutState;
  initiative?: any;
  payload?: any;
  audioState?: RemoteAudioStateSnapshot | null;
  command?: RemoteAudioCommand;
  presence?: WsPresenceState;
  section?: string;
  category?: string;
  serverBuildId?: string;
  update?: any;
  isUpdating?: boolean;
  updateStage?: string;
  lastError?: string | null;
  updatedAt?: number;
  timestamp?: number;
}

type EventListener = (event: WsIncomingEvent) => void;
type StatusListener = (snapshot: WsStatusSnapshot) => void;

class WsSyncClient {
  private ws: WebSocket | null = null;
  private role: WsClientRole = 'master';
  private status: WsConnectionStatus = 'disconnected';
  private presence: WsPresenceState = { masterCount: 0, playerCount: 0, remoteCount: 0, totalClients: 0 };
  private lastMessageAt: number = 0;
  private knownServerBuildId: string | null = null;

  private eventListeners: Set<EventListener> = new Set();
  private statusListeners: Set<StatusListener> = new Set();

  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectDelayMs: number = 600;
  private started: boolean = false;

  // Throttling buffers for high-frequency camera / laser updates
  private lastCameraSentAt: number = 0;
  private pendingCameraTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingCameraPayload: Partial<CameraFrame> | null = null;

  private lastLaserSentAt: number = 0;

  private getWsUrl(): string {
    if (typeof window === 'undefined' || !window.location) return '';
    if (isStandaloneTauriRuntime()) return '';
    const rawProtocol = (window.location.protocol || '').toLowerCase();
    if (rawProtocol !== 'http:' && rawProtocol !== 'https:') return '';
    const protocol = rawProtocol === 'https:' ? 'wss:' : 'ws:';
    const host = window.location.host;
    if (!host) return '';
    return `${protocol}//${host}/ws?role=${encodeURIComponent(this.role)}`;
  }

  public start(role: WsClientRole): void {
    this.role = role;
    if (typeof window === 'undefined' || typeof WebSocket === 'undefined') {
      return;
    }
    if (isStandaloneTauriRuntime()) {
      this.started = true;
      this.updateStatus('disconnected');
      return;
    }

    if (this.started) {
      this.setRole(role);
      return;
    }

    this.started = true;
    this.connect();

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && this.status !== 'connected' && !isStandaloneTauriRuntime()) {
          this.reconnectDelayMs = 500;
          this.connect();
        }
      });
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        if (this.status !== 'connected' && !isStandaloneTauriRuntime()) {
          this.reconnectDelayMs = 500;
          this.connect();
        }
      });
    }
  }

  public setRole(role: WsClientRole): void {
    if (this.role === role) return;
    this.role = role;
    this.send({ type: 'SET_ROLE', role });
  }

  private connect(): void {
    if (typeof window === 'undefined' || typeof WebSocket === 'undefined') return;
    if (isStandaloneTauriRuntime()) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const url = this.getWsUrl();
    if (!url) return;

    this.updateStatus('connecting');

    try {
      const socket = new WebSocket(url);
      this.ws = socket;

      socket.onopen = () => {
        this.reconnectDelayMs = 600;
        this.updateStatus('connected');
        this.startPingLoop();
      };

      socket.onmessage = (msgEvent) => {
        let parsed: WsIncomingEvent | null = null;
        try {
          parsed = JSON.parse(String(msgEvent.data)) as WsIncomingEvent;
        } catch {
          return;
        }
        if (!parsed || typeof parsed.type !== 'string') return;

        this.lastMessageAt = Date.now();

        if (parsed.presence) {
          this.presence = parsed.presence;
          this.notifyStatus();
        }

        if (parsed.type === 'INIT_STATE' && typeof parsed.serverBuildId === 'string' && parsed.serverBuildId) {
          if (this.knownServerBuildId && this.knownServerBuildId !== parsed.serverBuildId) {
            this.knownServerBuildId = parsed.serverBuildId;
            if (typeof window !== 'undefined') {
              setTimeout(() => window.location.reload(), 250);
            }
            return;
          }
          this.knownServerBuildId = parsed.serverBuildId;
        }

        if (parsed.type === 'PONG') {
          return;
        }

        this.eventListeners.forEach((listener) => {
          try {
            listener(parsed as WsIncomingEvent);
          } catch (err) {
            console.warn('[WsSyncClient] Listener error:', err);
          }
        });
      };

      socket.onclose = () => {
        this.stopPingLoop();
        if (this.ws === socket) {
          this.ws = null;
        }
        this.updateStatus('disconnected');
        this.scheduleReconnect();
      };

      socket.onerror = () => {
        // onclose will handle cleanup and reconnect
      };
    } catch {
      this.updateStatus('disconnected');
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
    }
    const delay = this.reconnectDelayMs;
    this.reconnectDelayMs = Math.min(8000, Math.round(this.reconnectDelayMs * 1.6));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.pingTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.send({ type: 'PING' });
      }
    }, 20000);
  }

  private stopPingLoop(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private updateStatus(next: WsConnectionStatus): void {
    if (this.status === next) return;
    this.status = next;
    this.notifyStatus();
  }

  private notifyStatus(): void {
    const snapshot = this.getStatusSnapshot();
    this.statusListeners.forEach((listener) => {
      try {
        listener(snapshot);
      } catch {
        // ignore listener failure
      }
    });
  }

  public getStatusSnapshot(): WsStatusSnapshot {
    return {
      status: this.status,
      presence: { ...this.presence },
      lastMessageAt: this.lastMessageAt,
    };
  }

  public subscribeStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    listener(this.getStatusSnapshot());
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  public subscribeEvents(listener: EventListener): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  public send(message: Record<string, unknown>): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    try {
      this.ws.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  }

  public requestState(): void {
    this.send({ type: 'REQUEST_STATE' });
  }

  public sendCameraUpdate(camera: Partial<CameraFrame>): void {
    const now = Date.now();
    this.pendingCameraPayload = camera;

    if (now - this.lastCameraSentAt >= 33) {
      this.lastCameraSentAt = now;
      if (this.pendingCameraTimer) {
        clearTimeout(this.pendingCameraTimer);
        this.pendingCameraTimer = null;
      }
      this.send({ type: 'CAMERA_UPDATE', camera });
      return;
    }

    if (!this.pendingCameraTimer) {
      this.pendingCameraTimer = setTimeout(() => {
        this.pendingCameraTimer = null;
        this.lastCameraSentAt = Date.now();
        if (this.pendingCameraPayload) {
          this.send({ type: 'CAMERA_UPDATE', camera: this.pendingCameraPayload });
        }
      }, 33);
    }
  }

  public sendLaserPoint(laser: LaserPointer | null): void {
    const now = Date.now();
    if (laser !== null && now - this.lastLaserSentAt < 33) {
      return;
    }
    this.lastLaserSentAt = now;
    this.send({ type: 'LASER_POINT', laser });
  }

  public sendSessionPatch(patch: Partial<TabletopSessionState>): void {
    this.send({ type: 'SESSION_PATCH', patch });
  }

  public sendInitiativeUpdate(payload: any): void {
    this.send({ type: 'INITIATIVE_UPDATE', payload });
  }

  public sendAudioCommand(command: RemoteAudioCommand): boolean {
    return this.send({ type: 'AUDIO_COMMAND', command });
  }

  public sendAudioState(audioState: RemoteAudioStateSnapshot): boolean {
    return this.send({ type: 'AUDIO_STATE', audioState });
  }

  public sendVaultUpdated(): void {
    this.send({ type: 'VAULT_UPDATED' });
  }
}

export const wsSyncClient = new WsSyncClient();
