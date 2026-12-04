import http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import {
  getSessionState,
  getInitiativeState,
  updateSessionState,
  updateCameraState,
  updateLaserPointer,
  updatePlayerBlackoutState,
  updateInitiativeState,
} from './syncState';

export type WsClientRole = 'master' | 'player';

export interface WsPresenceInfo {
  masterCount: number;
  playerCount: number;
  totalClients: number;
}

let wssInstance: WebSocketServer | null = null;
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

const clientRoles = new WeakMap<WebSocket, WsClientRole>();
const clientAlive = new WeakMap<WebSocket, boolean>();

function getPresence(): WsPresenceInfo {
  if (!wssInstance) {
    return { masterCount: 0, playerCount: 0, totalClients: 0 };
  }
  let masterCount = 0;
  let playerCount = 0;
  wssInstance.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      const role = clientRoles.get(client) || 'master';
      if (role === 'player') {
        playerCount++;
      } else {
        masterCount++;
      }
    }
  });
  return {
    masterCount,
    playerCount,
    totalClients: masterCount + playerCount,
  };
}

function safeSend(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch (err) {
    console.warn('[WS] Failed to send message:', err);
  }
}

export function broadcastWsEvent(event: Record<string, unknown>, excludeClient?: WebSocket): void {
  if (!wssInstance) return;
  const serialized = JSON.stringify(event);
  wssInstance.clients.forEach((client) => {
    if (client !== excludeClient && client.readyState === WebSocket.OPEN) {
      try {
        client.send(serialized);
      } catch (err) {
        console.warn('[WS] Broadcast send error:', err);
      }
    }
  });
}

function broadcastPresence(): void {
  broadcastWsEvent({
    type: 'PRESENCE_UPDATE',
    presence: getPresence(),
    timestamp: Date.now(),
  });
}

function parseRoleFromUrl(urlStr?: string): WsClientRole {
  if (!urlStr) return 'master';
  try {
    const parsed = new URL(urlStr, 'http://localhost');
    const role = parsed.searchParams.get('role');
    return role === 'player' ? 'player' : 'master';
  } catch {
    return 'master';
  }
}

export function initWsSyncServer(httpServer: http.Server): WebSocketServer {
  if (wssInstance) {
    return wssInstance;
  }

  const wss = new WebSocketServer({
    server: httpServer,
    path: '/ws',
    maxPayload: 20 * 1024 * 1024, // 20MB max frame for large fog/session patches
  });

  wssInstance = wss;

  wss.on('connection', (ws: WebSocket, req) => {
    const initialRole = parseRoleFromUrl(req.url);
    clientRoles.set(ws, initialRole);
    clientAlive.set(ws, true);

    // Send full authoritative server snapshot immediately upon connection
    safeSend(ws, {
      type: 'INIT_STATE',
      session: getSessionState(),
      initiative: getInitiativeState(),
      presence: getPresence(),
      timestamp: Date.now(),
    });

    broadcastPresence();

    ws.on('pong', () => {
      clientAlive.set(ws, true);
    });

    ws.on('message', (raw) => {
      let msg: any = null;
      try {
        const text = typeof raw === 'string' ? raw : raw.toString('utf8');
        msg = JSON.parse(text);
      } catch {
        return;
      }

      if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
        return;
      }

      switch (msg.type) {
        case 'PING': {
          safeSend(ws, { type: 'PONG', timestamp: Date.now() });
          break;
        }

        case 'SET_ROLE': {
          const nextRole: WsClientRole = msg.role === 'player' ? 'player' : 'master';
          clientRoles.set(ws, nextRole);
          broadcastPresence();
          break;
        }

        case 'REQUEST_STATE': {
          safeSend(ws, {
            type: 'INIT_STATE',
            session: getSessionState(),
            initiative: getInitiativeState(),
            presence: getPresence(),
            timestamp: Date.now(),
          });
          break;
        }

        case 'CAMERA_UPDATE': {
          if (msg.camera && typeof msg.camera === 'object') {
            const updated = updateCameraState(msg.camera);
            broadcastWsEvent(
              {
                type: 'CAMERA_UPDATE',
                camera: updated.camera,
                updatedAt: updated.updatedAt,
              },
              ws
            );
          }
          break;
        }

        case 'LASER_POINT': {
          const laser = msg.laser ?? null;
          updateLaserPointer(laser);
          broadcastWsEvent(
            {
              type: 'LASER_POINT',
              laser,
              timestamp: Date.now(),
            },
            ws
          );
          break;
        }

        case 'BLACKOUT_UPDATE': {
          if (msg.playerBlackout && typeof msg.playerBlackout === 'object') {
            const updated = updatePlayerBlackoutState(msg.playerBlackout);
            broadcastWsEvent(
              {
                type: 'BLACKOUT_UPDATE',
                playerBlackout: updated.playerBlackout,
                updatedAt: updated.updatedAt,
              },
              ws
            );
          }
          break;
        }

        case 'SESSION_PATCH': {
          if (msg.patch && typeof msg.patch === 'object') {
            const updated = updateSessionState(msg.patch);
            broadcastWsEvent(
              {
                type: 'SESSION_PATCH',
                patch: msg.patch,
                session: updated,
                updatedAt: updated.updatedAt,
              },
              ws
            );
          }
          break;
        }

        case 'INITIATIVE_UPDATE': {
          if (msg.payload && typeof msg.payload === 'object') {
            const updated = updateInitiativeState(msg.payload);
            broadcastWsEvent(
              {
                type: 'INITIATIVE_UPDATE',
                payload: updated,
                timestamp: Date.now(),
              },
              ws
            );
          }
          break;
        }

        case 'VAULT_UPDATED': {
          broadcastWsEvent(
            {
              type: 'VAULT_UPDATED',
              timestamp: Date.now(),
            },
            ws
          );
          break;
        }

        default:
          break;
      }
    });

    ws.on('close', () => {
      broadcastPresence();
    });

    ws.on('error', () => {
      // Handled gracefully by close/heartbeat
    });
  });

  heartbeatTimer = setInterval(() => {
    let terminatedAny = false;
    wss.clients.forEach((ws) => {
      const alive = clientAlive.get(ws);
      if (alive === false) {
        terminatedAny = true;
        ws.terminate();
        return;
      }
      clientAlive.set(ws, false);
      try {
        ws.ping();
      } catch {
        terminatedAny = true;
        ws.terminate();
      }
    });
    if (terminatedAny) {
      broadcastPresence();
    }
  }, 25000);

  return wss;
}

export function closeWsSyncServer(): void {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  if (wssInstance) {
    wssInstance.close();
    wssInstance = null;
  }
}
