import crypto from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  attendanceSegments,
  chatMessages,
  organizations,
  sessionParticipants,
  sessions,
  uploadedAssets,
  whiteboardOperations,
} from '../db/schema.ts';
import { verifyRoomToken, type RoomTokenPayload } from './security.ts';
import { signalingBus, type BusEnvelope, type SignalingBusStatus } from './signalingBus.ts';
import { DISCONNECT_GRACE_MS, type PdfFitMode, type PresenterDocumentView } from '../shared/types.ts';

interface LiveClient {
  ws: WebSocket;
  token: RoomTokenPayload;
  roomSessionId: string;
  connGen: number;
  audioEnabled: boolean;
  videoEnabled: boolean;
  screenSharing: boolean;
  lastMsgAt: number;
  lastHeartbeatAt: number;
  explicitLeave: boolean;
  kickedOrReplaced: boolean;
}

interface RemotePresenceEntry {
  isOnline: boolean;
  connectionStatus?: 'connected' | 'reconnecting';
  roomSessionId?: string;
  connGen?: number;
  audioEnabled: boolean;
  videoEnabled: boolean;
  screenSharing: boolean;
  updatedAt: number;
}

interface GraceTimerEntry {
  timer: ReturnType<typeof setTimeout>;
  connGen: number;
  roomSessionId: string;
  sessionId: string;
  participantId: string;
  participantKey: string;
  disconnectedAt: number;
}

const PRESENCE_TTL_MS = 90_000;
let nextConnGen = 1;
const roomClients = new Map<string, Map<string, LiveClient>>();
const remotePresence = new Map<string, Map<string, RemotePresenceEntry>>();
const graceTimers = new Map<string, GraceTimerEntry>();
const latestRoomSessions = new Map<string, Map<string, string>>();
const roomPresentationViews = new Map<string, PresenterDocumentView | null>();
const roomViewPersistTimers = new Map<string, ReturnType<typeof setTimeout>>();

export function registerActiveRoomSession(sessionId: string, participantKey: string, roomSessionId: string): void {
  let map = latestRoomSessions.get(sessionId);
  if (!map) {
    map = new Map();
    latestRoomSessions.set(sessionId, map);
  }
  map.set(participantKey, roomSessionId);
  // A fresh /join supersedes any stale disconnect grace timer for the old session.
  clearGraceTimer(sessionId, participantKey);
}

export function getLatestActiveRoomSession(sessionId: string, participantKey: string): string | undefined {
  return latestRoomSessions.get(sessionId)?.get(participantKey);
}

function graceKeyFor(sessionId: string, participantKey: string): string {
  return `${sessionId}:${participantKey}`;
}

function clearGraceTimer(sessionId: string, participantKey: string) {
  const key = graceKeyFor(sessionId, participantKey);
  const existing = graceTimers.get(key);
  if (existing) {
    clearTimeout(existing.timer);
    graceTimers.delete(key);
  }
}

export function getDisconnectGraceMs(): number {
  const override = Number(process.env['VORN_DISCONNECT_GRACE_MS']);
  if (Number.isFinite(override) && override >= 500 && override <= 60_000) {
    return Math.trunc(override);
  }
  return DISCONNECT_GRACE_MS;
}

function resolveParticipantKey(row: { id: string; userId: number | null; guestId: string | null }): string {
  return row.userId ? `u_${row.userId}` : row.guestId || row.id;
}

function sendLocalRoomBroadcast(sessionId: string, event: string, payload: unknown, excludeKey?: string) {
  const peers = roomClients.get(sessionId);
  if (!peers) return;
  const serialized = JSON.stringify({ event, payload });
  for (const [key, client] of peers.entries()) {
    if (excludeKey && key === excludeKey) continue;
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(serialized);
    }
  }
}

function sendLocalParticipant(sessionId: string, participantKey: string, event: string, payload: unknown): boolean {
  const client = roomClients.get(sessionId)?.get(participantKey);
  if (client && client.ws.readyState === WebSocket.OPEN) {
    client.ws.send(JSON.stringify({ event, payload }));
    return true;
  }
  return false;
}

signalingBus.onRemoteEnvelope((env: BusEnvelope) => {
  if (env.type === 'room_broadcast' && env.event) {
    if (env.event === 'room:closed') {
      closeAllRoomSocketsLocal(env.sessionId);
      return;
    }
    if (env.event === 'presence:update' && env.payload && typeof env.payload === 'object') {
      const p = env.payload as Record<string, unknown>;
      const mediaStates = (p['mediaStates'] || {}) as Record<string, RemotePresenceEntry>;
      let roomRemote = remotePresence.get(env.sessionId);
      if (!roomRemote) {
        roomRemote = new Map();
        remotePresence.set(env.sessionId, roomRemote);
      }
      const now = Date.now();
      for (const [key, state] of Object.entries(mediaStates)) {
        if (roomClients.get(env.sessionId)?.has(key)) continue;
        if (state?.isOnline) {
          roomRemote.set(key, { ...state, updatedAt: now });
        } else {
          roomRemote.delete(key);
        }
      }
      sendLocalRoomBroadcast(env.sessionId, 'presence:update', {
        participantKey: p['participantKey'],
        mediaStates: getOnlineMediaStates(env.sessionId),
      }, env.excludeKey);
      return;
    }
    sendLocalRoomBroadcast(env.sessionId, env.event, env.payload, env.excludeKey);
    return;
  }

  if (env.type === 'target_event' && env.targetKey && env.event) {
    if (env.event === 'room:kicked') {
      disconnectParticipantLocal(
        env.sessionId,
        env.targetKey,
        String((env.payload as Record<string, unknown> | undefined)?.['reason'] || 'Removed by host'),
      );
      return;
    }
    sendLocalParticipant(env.sessionId, env.targetKey, env.event, env.payload);
    return;
  }

  if (env.type === 'presence_sync' && env.participantKey && env.mediaState) {
    let roomRemote = remotePresence.get(env.sessionId);
    if (!roomRemote) {
      roomRemote = new Map();
      remotePresence.set(env.sessionId, roomRemote);
    }
    roomRemote.set(env.participantKey, env.mediaState);
    return;
  }

  if (env.type === 'presence_remove' && env.participantKey) {
    remotePresence.get(env.sessionId)?.delete(env.participantKey);
  }
});

function clampFinite(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function sanitizeFitMode(value: unknown, fallback: PdfFitMode = 'fit-page'): PdfFitMode {
  if (value === 'fit-page' || value === 'fit-width' || value === 'custom') return value;
  return fallback;
}

export function normalizePresenterView(
  raw: Partial<PresenterDocumentView> | null | undefined,
  fallbackAssetId: string | null = null,
  fallbackPage = 0,
): PresenterDocumentView | null {
  const assetId = raw?.assetId !== undefined ? raw.assetId : fallbackAssetId;
  if (!assetId) return null;
  return {
    assetId: String(assetId).slice(0, 80),
    pageIndex: Math.max(0, Math.min(499, Math.trunc(clampFinite(raw?.pageIndex, 0, 499, fallbackPage)))),
    zoom: Math.round(clampFinite(raw?.zoom, 0.25, 4, 1) * 1000) / 1000,
    fitMode: sanitizeFitMode(raw?.fitMode, 'fit-page'),
    viewportX: Math.round(clampFinite(raw?.viewportX, 0, 1, 0) * 10000) / 10000,
    viewportY: Math.round(clampFinite(raw?.viewportY, 0, 1, 0) * 10000) / 10000,
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
  };
}

export function getRoomPresentationView(
  sessionId: string,
  dbFallback?: {
    activeDocumentAssetId?: string | null;
    activeDocumentPage?: number;
    activeDocumentView?: PresenterDocumentView | null;
  },
): PresenterDocumentView | null {
  if (roomPresentationViews.has(sessionId)) {
    return roomPresentationViews.get(sessionId) ?? null;
  }
  if (!dbFallback?.activeDocumentAssetId) return null;
  return normalizePresenterView(
    dbFallback.activeDocumentView ?? undefined,
    dbFallback.activeDocumentAssetId,
    dbFallback.activeDocumentPage ?? 0,
  );
}

function clearPendingViewPersist(sessionId: string) {
  const existing = roomViewPersistTimers.get(sessionId);
  if (existing) {
    clearTimeout(existing);
    roomViewPersistTimers.delete(sessionId);
  }
}

function scheduleViewPersist(sessionId: string, view: PresenterDocumentView) {
  clearPendingViewPersist(sessionId);
  const timer = setTimeout(async () => {
    roomViewPersistTimers.delete(sessionId);
    try {
      await db
        .update(sessions)
        .set({
          activeDocumentPage: view.pageIndex,
          activeDocumentView: view,
        })
        .where(and(eq(sessions.id, sessionId), eq(sessions.activeDocumentAssetId, view.assetId ?? '')));
    } catch (err) {
      console.error('Failed to persist presentation view:', err);
    }
  }, 250);
  timer.unref?.();
  roomViewPersistTimers.set(sessionId, timer);
}

export function broadcastToRoom(sessionId: string, event: string, payload: unknown, excludeKey?: string) {
  sendLocalRoomBroadcast(sessionId, event, payload, excludeKey);
  signalingBus.publish({
    type: 'room_broadcast',
    sessionId,
    event,
    payload,
    excludeKey,
  });
}

export function sendToParticipant(sessionId: string, participantKey: string, event: string, payload: unknown): boolean {
  const deliveredLocally = sendLocalParticipant(sessionId, participantKey, event, payload);
  if (deliveredLocally) return true;
  return signalingBus.publish({
    type: 'target_event',
    sessionId,
    targetKey: participantKey,
    event,
    payload,
  });
}

function disconnectParticipantLocal(sessionId: string, participantKey: string, reason: string) {
  clearGraceTimer(sessionId, participantKey);
  const peers = roomClients.get(sessionId);
  const client = peers?.get(participantKey);
  if (!client) return;
  client.kickedOrReplaced = true;
  if (client.ws.readyState === WebSocket.OPEN) {
    client.ws.send(JSON.stringify({ event: 'room:kicked', payload: { reason } }));
    client.ws.close(4003, reason);
  }
  peers?.delete(participantKey);
}

export function disconnectParticipant(sessionId: string, participantKey: string, reason: string) {
  clearGraceTimer(sessionId, participantKey);
  disconnectParticipantLocal(sessionId, participantKey, reason);
  remotePresence.get(sessionId)?.delete(participantKey);
  signalingBus.publish({
    type: 'target_event',
    sessionId,
    targetKey: participantKey,
    event: 'room:kicked',
    payload: { reason },
  });
}

function closeAllRoomSocketsLocal(sessionId: string) {
  for (const [gKey, entry] of graceTimers.entries()) {
    if (entry.sessionId === sessionId) {
      clearTimeout(entry.timer);
      graceTimers.delete(gKey);
    }
  }
  const peers = roomClients.get(sessionId);
  if (peers) {
    for (const client of peers.values()) {
      client.kickedOrReplaced = true;
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(JSON.stringify({ event: 'room:closed', payload: { sessionId } }));
        client.ws.close(4000, 'Session ended');
      }
    }
    roomClients.delete(sessionId);
  }
  remotePresence.delete(sessionId);
  latestRoomSessions.delete(sessionId);
  clearPendingViewPersist(sessionId);
  roomPresentationViews.delete(sessionId);
}

export function closeAllRoomSockets(sessionId: string) {
  closeAllRoomSocketsLocal(sessionId);
  signalingBus.publish({
    type: 'room_broadcast',
    sessionId,
    event: 'room:closed',
    payload: { sessionId },
  });
}

export async function finalizeExplicitLeave(
  sessionId: string,
  participantId: string,
  participantKey: string,
  expectedRoomSessionId?: string,
  expectedConnGen?: number,
): Promise<void> {
  // Compare-and-delete guard: never let a delayed /leave or closing old socket terminate a newer /join.
  if (expectedRoomSessionId) {
    const latestSession = latestRoomSessions.get(sessionId)?.get(participantKey);
    if (latestSession && latestSession !== expectedRoomSessionId) {
      return;
    }
  }

  const peers = roomClients.get(sessionId);
  const activeClient = peers?.get(participantKey);
  if (activeClient) {
    if (expectedConnGen !== undefined && activeClient.connGen !== expectedConnGen) {
      return;
    }
    if (expectedRoomSessionId && activeClient.roomSessionId !== expectedRoomSessionId) {
      return;
    }
    activeClient.explicitLeave = true;
    peers?.delete(participantKey);
    if (activeClient.ws.readyState === WebSocket.OPEN || activeClient.ws.readyState === WebSocket.CONNECTING) {
      try {
        activeClient.ws.close(4000, 'Left room');
      } catch {
        // already closing
      }
    }
  }

  clearGraceTimer(sessionId, participantKey);
  const sessionMap = latestRoomSessions.get(sessionId);
  if (sessionMap && (!expectedRoomSessionId || sessionMap.get(participantKey) === expectedRoomSessionId)) {
    sessionMap.delete(participantKey);
  }

  remotePresence.get(sessionId)?.delete(participantKey);
  signalingBus.publish({
    type: 'presence_remove',
    sessionId,
    participantKey,
  });

  try {
    await db
      .update(sessionParticipants)
      .set({
        status: 'left',
        handRaised: false,
        handRaisedAt: null,
        breakoutRoomId: null,
      })
      .where(
        and(
          eq(sessionParticipants.id, participantId),
          eq(sessionParticipants.sessionId, sessionId),
          inArray(sessionParticipants.status, ['joined', 'waiting']),
        ),
      );
  } catch (err) {
    console.error('Failed to mark participant left on explicit leave:', err);
  }

  try {
    await db
      .update(attendanceSegments)
      .set({ leftAt: new Date(), leaveReason: 'left' })
      .where(
        and(
          eq(attendanceSegments.sessionId, sessionId),
          eq(attendanceSegments.participantKey, participantKey),
          isNull(attendanceSegments.leftAt),
        ),
      );
  } catch (err) {
    console.error('Failed to close attendance segment on explicit leave:', err);
  }

  broadcastToRoom(sessionId, 'peer:left', {
    participantKey,
    roomSessionId: expectedRoomSessionId ?? activeClient?.roomSessionId,
    connGen: expectedConnGen ?? activeClient?.connGen,
    reason: 'left',
  });
  broadcastToRoom(sessionId, 'participants:changed', {
    participantKey,
    reason: 'left',
  });
  broadcastToRoom(sessionId, 'presence:update', {
    participantKey,
    mediaStates: getOnlineMediaStates(sessionId),
  });
}

export function getOnlineMediaStates(sessionId: string) {
  const map: Record<
    string,
    {
      isOnline: boolean;
      connectionStatus?: 'connected' | 'reconnecting';
      roomSessionId?: string;
      connGen?: number;
      audioEnabled: boolean;
      videoEnabled: boolean;
      screenSharing: boolean;
    }
  > = {};
  const now = Date.now();
  const roomRemote = remotePresence.get(sessionId);
  if (roomRemote) {
    for (const [key, entry] of roomRemote.entries()) {
      if (now - entry.updatedAt > PRESENCE_TTL_MS) {
        roomRemote.delete(key);
        continue;
      }
      if (entry.isOnline) {
        map[key] = {
          isOnline: true,
          connectionStatus: 'connected',
          ...(entry.roomSessionId ? { roomSessionId: entry.roomSessionId } : {}),
          ...(entry.connGen !== undefined ? { connGen: entry.connGen } : {}),
          audioEnabled: entry.audioEnabled,
          videoEnabled: entry.videoEnabled,
          screenSharing: entry.screenSharing,
        };
      }
    }
  }
  for (const entry of graceTimers.values()) {
    if (entry.sessionId === sessionId) {
      map[entry.participantKey] = {
        isOnline: false,
        connectionStatus: 'reconnecting',
        roomSessionId: entry.roomSessionId,
        connGen: entry.connGen,
        audioEnabled: false,
        videoEnabled: false,
        screenSharing: false,
      };
    }
  }
  const peers = roomClients.get(sessionId);
  if (peers) {
    for (const [key, client] of peers.entries()) {
      const open = client.ws.readyState === WebSocket.OPEN;
      map[key] = {
        isOnline: open,
        connectionStatus: open ? 'connected' : 'reconnecting',
        roomSessionId: client.roomSessionId,
        connGen: client.connGen,
        audioEnabled: client.audioEnabled,
        videoEnabled: client.videoEnabled,
        screenSharing: client.screenSharing,
      };
    }
  }
  return map;
}

export function getOnlineRoomStats(): {
  activeRooms: number;
  totalConnections: number;
  bySession: Record<string, number>;
} {
  const bySession: Record<string, number> = {};
  let totalConnections = 0;
  for (const [sessionId, peers] of roomClients.entries()) {
    let openCount = 0;
    for (const client of peers.values()) {
      if (client.ws.readyState === WebSocket.OPEN) {
        openCount += 1;
      }
    }
    if (openCount > 0) {
      bySession[sessionId] = openCount;
      totalConnections += openCount;
    }
  }
  return {
    activeRooms: Object.keys(bySession).length,
    totalConnections,
    bySession,
  };
}

export function getSignalingArchitectureStatus(): SignalingBusStatus {
  return signalingBus.getStatus();
}

export function attachWebSocketGateway(server: HttpServer) {
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 256 * 1024,
    verifyClient: (info, done) => {
      const origin = info.origin;
      if (!origin) {
        done(true);
        return;
      }
      try {
        const originHost = new URL(origin).host.toLowerCase();
        const reqHost = String(info.req.headers.host || '').toLowerCase();
        const forwardedHost = String(info.req.headers['x-forwarded-host'] || '')
          .split(',')[0]
          .trim()
          .toLowerCase();
        const appUrl = process.env['APP_URL'] ? new URL(process.env['APP_URL']).host.toLowerCase() : '';
        if (
          originHost === reqHost ||
          (forwardedHost && originHost === forwardedHost) ||
          (appUrl && originHost === appUrl) ||
          originHost.startsWith('localhost:')
        ) {
          done(true);
          return;
        }
      } catch {
        // reject malformed origins
      }
      done(false, 403, 'Invalid WebSocket origin');
    },
  });

  // Heartbeat: detect half-dead sockets quickly (10s ping) so unexpected disconnects enter
  // the authoritative 15-second grace period rather than leaving phantom online states.
  const alive = new WeakMap<WebSocket, boolean>();
  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      if (alive.get(client) === false) {
        client.terminate();
        continue;
      }
      alive.set(client, false);
      try {
        client.ping();
      } catch {
        /* socket closing */
      }
    }
  }, 10_000);
  heartbeat.unref();
  wss.on('close', () => clearInterval(heartbeat));

  wss.on('connection', async (ws, req) => {
    alive.set(ws, true);
    ws.on('pong', () => alive.set(ws, true));
    const earlyMessages: string[] = [];
    let messageHandler: ((rawText: string) => Promise<void>) | null = null;
    ws.on('message', (raw) => {
      const rawText = raw.toString();
      if (messageHandler) {
        void messageHandler(rawText);
      } else if (earlyMessages.length < 25) {
        earlyMessages.push(rawText);
      }
    });
    try {
      const url = new URL(req.url || '/ws', 'http://localhost');
      const rawToken = url.searchParams.get('token') || '';
      const tokenPayload = verifyRoomToken(rawToken);
      if (!tokenPayload) {
        ws.close(4001, 'Invalid or expired room token');
        return;
      }

      const [sessionRow] = await db
        .select()
        .from(sessions)
        .where(eq(sessions.id, tokenPayload.sessionId));
      if (!sessionRow || sessionRow.status !== 'active') {
        ws.close(4002, 'Session is closed');
        return;
      }

      const [orgRow] = await db
        .select()
        .from(organizations)
        .where(eq(organizations.id, tokenPayload.organizationId));
      if (!orgRow || orgRow.status !== 'active' || orgRow.emergencyDisabled) {
        ws.close(4003, 'Organization disabled');
        return;
      }

      const [participantRow] = await db
        .select()
        .from(sessionParticipants)
        .where(eq(sessionParticipants.id, tokenPayload.participantId));
      if (
        !participantRow ||
        participantRow.status === 'removed' ||
        participantRow.status === 'banned' ||
        participantRow.status === 'left'
      ) {
        ws.close(4003, 'Access revoked');
        return;
      }

      const tokenSessionId = tokenPayload.roomSessionId || crypto.randomUUID();
      const latestIssuedSession = getLatestActiveRoomSession(tokenPayload.sessionId, tokenPayload.participantKey);
      if (tokenPayload.roomSessionId && latestIssuedSession && latestIssuedSession !== tokenPayload.roomSessionId) {
        ws.close(4009, 'Superseded by newer room session');
        return;
      }
      if (!latestIssuedSession) {
        registerActiveRoomSession(tokenPayload.sessionId, tokenPayload.participantKey, tokenSessionId);
      }

      if (!roomClients.has(tokenPayload.sessionId)) {
        roomClients.set(tokenPayload.sessionId, new Map());
      }
      const peers = roomClients.get(tokenPayload.sessionId)!;

      // Cancel any pending unexpected-disconnect grace timer upon reconnect
      clearGraceTimer(tokenPayload.sessionId, tokenPayload.participantKey);

      // Replace duplicate socket for same participantKey cleanly using monotonic connGen
      const prevClient = peers.get(tokenPayload.participantKey);
      if (prevClient && prevClient.ws !== ws) {
        prevClient.kickedOrReplaced = true;
        if (prevClient.ws.readyState === WebSocket.OPEN || prevClient.ws.readyState === WebSocket.CONNECTING) {
          prevClient.ws.close(4009, 'Replaced by newer tab');
        }
      }

      const connGen = ++nextConnGen;
      const client: LiveClient = {
        ws,
        token: tokenPayload,
        roomSessionId: tokenSessionId,
        connGen,
        audioEnabled: false,
        videoEnabled: false,
        screenSharing: false,
        lastMsgAt: 0,
        lastHeartbeatAt: Date.now(),
        explicitLeave: false,
        kickedOrReplaced: false,
      };
      peers.set(tokenPayload.participantKey, client);
      remotePresence.get(tokenPayload.sessionId)?.delete(tokenPayload.participantKey);
      signalingBus.publish({
        type: 'presence_sync',
        sessionId: tokenPayload.sessionId,
        participantKey: tokenPayload.participantKey,
        mediaState: {
          isOnline: true,
          connectionStatus: 'connected',
          roomSessionId: client.roomSessionId,
          connGen: client.connGen,
          audioEnabled: false,
          videoEnabled: false,
          screenSharing: false,
          updatedAt: Date.now(),
        },
      });

      // Ensure open attendance segment exists without duplicating active open segment
      if (participantRow.status === 'joined') {
        const openSegs = await db
          .select()
          .from(attendanceSegments)
          .where(
            and(
              eq(attendanceSegments.sessionId, tokenPayload.sessionId),
              eq(attendanceSegments.participantKey, tokenPayload.participantKey),
              isNull(attendanceSegments.leftAt),
            ),
          );
        if (openSegs.length === 0) {
          await db.insert(attendanceSegments).values({
            organizationId: tokenPayload.organizationId,
            sessionId: tokenPayload.sessionId,
            participantKey: tokenPayload.participantKey,
            displayName: participantRow.displayName,
            role: participantRow.role,
            isGuest: participantRow.role === 'guest',
            breakoutRoomId: participantRow.breakoutRoomId,
          });
        }
      }

      // Tell everyone else a fresh socket (new tab, reconnect, new device) just arrived: any
      // WebRTC connection they hold to this key belongs to the old session and must be rebuilt.
      if (participantRow.status === 'joined') {
        broadcastToRoom(
          tokenPayload.sessionId,
          'peer:joined',
          {
            participantKey: tokenPayload.participantKey,
            roomSessionId: client.roomSessionId,
            connGen: client.connGen,
            status: participantRow.status,
            breakoutRoomId: participantRow.breakoutRoomId ?? null,
          },
          tokenPayload.participantKey,
        );
      }

      broadcastToRoom(tokenPayload.sessionId, 'presence:update', {
        participantKey: tokenPayload.participantKey,
        mediaStates: getOnlineMediaStates(tokenPayload.sessionId),
      });

      const currentPresentationView = getRoomPresentationView(tokenPayload.sessionId, sessionRow);
      if (currentPresentationView) {
        roomPresentationViews.set(tokenPayload.sessionId, currentPresentationView);
      }
      sendLocalParticipant(tokenPayload.sessionId, tokenPayload.participantKey, 'presentation:state', {
        assetId: currentPresentationView?.assetId ?? null,
        pageIndex: currentPresentationView?.pageIndex ?? 0,
        view: currentPresentationView,
      });

      messageHandler = async (rawText: string) => {
        try {
          const msg = JSON.parse(rawText) as { event: string; payload?: Record<string, unknown> };
          const payload = msg.payload ?? {};

          if (msg.event === 'presence:ping') {
            client.lastHeartbeatAt = Date.now();
            alive.set(ws, true);
            sendLocalParticipant(tokenPayload.sessionId, tokenPayload.participantKey, 'presence:pong', {
              ts: client.lastHeartbeatAt,
            });
            return;
          }

          if (msg.event === 'room:leave') {
            client.explicitLeave = true;
            await finalizeExplicitLeave(
              tokenPayload.sessionId,
              tokenPayload.participantId,
              tokenPayload.participantKey,
              client.roomSessionId,
              client.connGen,
            );
            return;
          }

          if (msg.event === 'media:state') {
            client.audioEnabled = Boolean(payload['audioEnabled']);
            client.videoEnabled = Boolean(payload['videoEnabled']);
            client.screenSharing = Boolean(payload['screenSharing']);
            signalingBus.publish({
              type: 'presence_sync',
              sessionId: tokenPayload.sessionId,
              participantKey: tokenPayload.participantKey,
              mediaState: {
                isOnline: true,
                connectionStatus: 'connected',
                roomSessionId: client.roomSessionId,
                connGen: client.connGen,
                audioEnabled: client.audioEnabled,
                videoEnabled: client.videoEnabled,
                screenSharing: client.screenSharing,
                updatedAt: Date.now(),
              },
            });
            broadcastToRoom(tokenPayload.sessionId, 'presence:update', {
              participantKey: tokenPayload.participantKey,
              mediaStates: getOnlineMediaStates(tokenPayload.sessionId),
            });
            return;
          }

          if (msg.event === 'webrtc:signal') {
            const targetKey = String(payload['targetKey'] || '');
            const signalId = typeof payload['signalId'] === 'string' ? payload['signalId'].slice(0, 80) : undefined;
            if (!targetKey || targetKey === tokenPayload.participantKey) return;

            const onlineStates = getOnlineMediaStates(tokenPayload.sessionId);
            const targetOnline = Boolean(onlineStates[targetKey]?.isOnline);
            if (!targetOnline) {
              if (signalId) {
                sendLocalParticipant(tokenPayload.sessionId, tokenPayload.participantKey, 'webrtc:signal_rejected', {
                  targetKey,
                  signalId,
                  reason: 'peer_offline',
                });
              }
              return;
            }

            // Room tokens authorize the session, not every private breakout group.
            // Re-check current assignments in the DB so moving a participant immediately cuts
            // their media route to the previous group (works across single or multi-instance).
            const roomParticipants = await db
              .select({
                id: sessionParticipants.id,
                userId: sessionParticipants.userId,
                guestId: sessionParticipants.guestId,
                breakoutRoomId: sessionParticipants.breakoutRoomId,
                status: sessionParticipants.status,
              })
              .from(sessionParticipants)
              .where(eq(sessionParticipants.sessionId, tokenPayload.sessionId));

            const sender = roomParticipants.find((r) => r.id === tokenPayload.participantId);
            const target = roomParticipants.find((r) => resolveParticipantKey(r) === targetKey);
            if (
              !sender ||
              !target ||
              sender.status !== 'joined' ||
              target.status !== 'joined' ||
              (sender.breakoutRoomId ?? null) !== (target.breakoutRoomId ?? null)
            ) {
              if (signalId) {
                sendLocalParticipant(tokenPayload.sessionId, tokenPayload.participantKey, 'webrtc:signal_rejected', {
                  targetKey,
                  signalId,
                  reason: 'breakout_mismatch',
                });
              }
              return;
            }

            const rawSignal = (payload['signal'] && typeof payload['signal'] === 'object'
              ? { ...(payload['signal'] as Record<string, unknown>) }
              : payload['signal']) as Record<string, unknown> | undefined;
            if (rawSignal && !rawSignal['fromSessionId']) {
              rawSignal['fromSessionId'] = client.roomSessionId;
            }
            const delivered = sendToParticipant(tokenPayload.sessionId, targetKey, 'webrtc:signal', {
              fromKey: tokenPayload.participantKey,
              fromSessionId: client.roomSessionId,
              fromConnGen: client.connGen,
              signal: rawSignal ?? payload['signal'],
              ...(signalId ? { signalId } : {}),
            });
            if (signalId) {
              sendLocalParticipant(
                tokenPayload.sessionId,
                tokenPayload.participantKey,
                delivered ? 'webrtc:signal_ack' : 'webrtc:signal_rejected',
                delivered ? { targetKey, signalId } : { targetKey, signalId, reason: 'peer_offline' },
              );
            }
            return;
          }

          if (msg.event === 'reaction:send') {
            const emoji = String(payload['emoji'] || '').slice(0, 8);
            if (!emoji) return;
            broadcastToRoom(tokenPayload.sessionId, 'reaction:received', {
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              senderKey: tokenPayload.participantKey,
              senderName: tokenPayload.displayName,
              emoji,
            });
            return;
          }

          if (msg.event === 'hand:toggle') {
            const raised = Boolean(payload['raised']);
            await db
              .update(sessionParticipants)
              .set({
                handRaised: raised,
                handRaisedAt: raised ? new Date() : null,
              })
              .where(eq(sessionParticipants.id, tokenPayload.participantId));
            broadcastToRoom(tokenPayload.sessionId, 'participants:changed', {});
            return;
          }

          if (msg.event === 'chat:send') {
            const now = Date.now();
            if (now - client.lastMsgAt < 400) return;
            client.lastMsgAt = now;

            const body = String(payload['body'] || '').trim().slice(0, 1200);
            if (!body) return;
            const recipientKey = payload['recipientKey'] ? String(payload['recipientKey']) : null;

            const [curSession] = await db
              .select()
              .from(sessions)
              .where(eq(sessions.id, tokenPayload.sessionId));
            if (!curSession || curSession.status !== 'active') return;
            if (recipientKey && !curSession.privateChatEnabled && tokenPayload.role !== 'host') {
              return;
            }

            const [inserted] = await db
              .insert(chatMessages)
              .values({
                organizationId: tokenPayload.organizationId,
                sessionId: tokenPayload.sessionId,
                senderKey: tokenPayload.participantKey,
                senderName: tokenPayload.displayName,
                senderRole: tokenPayload.role,
                recipientKey,
                body,
              })
              .returning();

            if (recipientKey) {
              sendToParticipant(tokenPayload.sessionId, recipientKey, 'chat:message', inserted);
              sendToParticipant(tokenPayload.sessionId, tokenPayload.participantKey, 'chat:message', inserted);
            } else {
              broadcastToRoom(tokenPayload.sessionId, 'chat:message', inserted);
            }
            return;
          }

          if (msg.event === 'chat:delete') {
            const messageId = String(payload['messageId'] || '');
            if (!messageId) return;
            const canMod =
              tokenPayload.role === 'host' ||
              tokenPayload.role === 'moderator' ||
              tokenPayload.capabilities.includes('room.moderate_chat');
            if (!canMod) return;
            await db
              .update(chatMessages)
              .set({ deleted: true, body: '' })
              .where(and(eq(chatMessages.id, messageId), eq(chatMessages.sessionId, tokenPayload.sessionId)));
            broadcastToRoom(tokenPayload.sessionId, 'chat:deleted', { messageId });
            return;
          }

          if (msg.event === 'wb:op') {
            const [pRow] = await db
              .select()
              .from(sessionParticipants)
              .where(eq(sessionParticipants.id, tokenPayload.participantId));
            const canDraw =
              tokenPayload.role === 'host' ||
              tokenPayload.role === 'moderator' ||
              pRow?.canDrawWhiteboard ||
              tokenPayload.capabilities.includes('room.draw_whiteboard');
            if (!canDraw) return;

            const objectId = String(payload['objectId'] || '').slice(0, 120);
            const rawOpType = String(payload['opType'] || 'add');
            const opType = ['add', 'update', 'delete', 'clear_page', 'clear'].includes(rawOpType) ? (rawOpType === 'clear' ? 'clear_page' : rawOpType) : 'add';
            const rawPage = Number(payload['pageIndex'] ?? 0);
            const pageIndex = Number.isFinite(rawPage) ? Math.max(0, Math.min(499, Math.trunc(rawPage))) : 0;
            const documentAssetId = typeof payload['documentAssetId'] === 'string' ? payload['documentAssetId'].slice(0, 80) : null;
            if (!objectId) return;

            if (documentAssetId) {
              const [documentAsset] = await db
                .select({ id: uploadedAssets.id, visibility: uploadedAssets.visibility, mimeType: uploadedAssets.mimeType })
                .from(uploadedAssets)
                .where(and(eq(uploadedAssets.id, documentAssetId), eq(uploadedAssets.sessionId, tokenPayload.sessionId)))
                .limit(1);
              if (!documentAsset || documentAsset.mimeType !== 'application/pdf' || (documentAsset.visibility !== 'room_shared' && tokenPayload.role !== 'host')) return;
            }

            const operationPayload = payload['data'];
            if (operationPayload !== undefined && (operationPayload === null || typeof operationPayload !== 'object' || Array.isArray(operationPayload))) return;
            let serializedPayload = '{}';
            try {
              serializedPayload = JSON.stringify(operationPayload ?? {});
            } catch {
              return;
            }
            // Keep individual annotation records small to protect the room and database.
            if (serializedPayload.length > 48_000) return;

            // A transaction-scoped PostgreSQL advisory lock guarantees monotonically
            // increasing sequence numbers even when several students draw at once.
            const opRow = await db.transaction(async (tx) => {
              await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${tokenPayload.sessionId}))`);
              const latest = await tx
                .select({ seq: whiteboardOperations.seq })
                .from(whiteboardOperations)
                .where(eq(whiteboardOperations.sessionId, tokenPayload.sessionId))
                .orderBy(desc(whiteboardOperations.seq))
                .limit(1);
              const nextSeq = (latest[0]?.seq ?? 0) + 1;
              const [saved] = await tx
                .insert(whiteboardOperations)
                .values({
                  organizationId: tokenPayload.organizationId,
                  sessionId: tokenPayload.sessionId,
                  documentAssetId,
                  pageIndex,
                  seq: nextSeq,
                  objectId,
                  opType,
                  authorKey: tokenPayload.participantKey,
                  payload: (operationPayload as Record<string, unknown>) ?? {},
                })
                .returning();
              return saved;
            });

            broadcastToRoom(tokenPayload.sessionId, 'wb:op', opRow);
            return;
          }

          if (msg.event === 'wb:draft' || msg.event === 'wb:laser') {
            const [pRow] = await db
              .select()
              .from(sessionParticipants)
              .where(eq(sessionParticipants.id, tokenPayload.participantId));
            const canDraw =
              tokenPayload.role === 'host' ||
              tokenPayload.role === 'moderator' ||
              pRow?.canDrawWhiteboard ||
              tokenPayload.capabilities.includes('room.draw_whiteboard');
            if (!canDraw) return;

            const documentAssetId = typeof payload['documentAssetId'] === 'string' ? payload['documentAssetId'].slice(0, 80) : null;
            if (documentAssetId) {
              const [documentAsset] = await db
                .select({ id: uploadedAssets.id, visibility: uploadedAssets.visibility, mimeType: uploadedAssets.mimeType })
                .from(uploadedAssets)
                .where(and(eq(uploadedAssets.id, documentAssetId), eq(uploadedAssets.sessionId, tokenPayload.sessionId)))
                .limit(1);
              if (!documentAsset || documentAsset.visibility !== 'room_shared' || documentAsset.mimeType !== 'application/pdf') return;
            }

            if (msg.event === 'wb:laser') {
              broadcastToRoom(
                tokenPayload.sessionId,
                'wb:laser',
                {
                  documentAssetId,
                  authorKey: tokenPayload.participantKey,
                  displayName: tokenPayload.displayName,
                  pageIndex: Math.max(0, Math.min(499, Number(payload['pageIndex'] ?? 0))),
                  x: Number(payload['x'] ?? 0),
                  y: Number(payload['y'] ?? 0),
                  active: Boolean(payload['active']),
                },
                tokenPayload.participantKey,
              );
            } else {
              broadcastToRoom(
                tokenPayload.sessionId,
                'wb:draft',
                {
                  documentAssetId,
                  authorKey: tokenPayload.participantKey,
                  pageIndex: Math.max(0, Math.min(499, Number(payload['pageIndex'] ?? 0))),
                  objectId: String(payload['objectId'] || ''),
                  shape: (payload['shape'] as Record<string, unknown> | null) ?? null,
                },
                tokenPayload.participantKey,
              );
            }
            return;
          }

          if (msg.event === 'presentation:open') {
            if (tokenPayload.role !== 'host' && tokenPayload.role !== 'moderator') return;
            const assetId = String(payload['assetId'] || '').slice(0, 80);
            const [asset] = await db
              .select({ id: uploadedAssets.id, visibility: uploadedAssets.visibility, mimeType: uploadedAssets.mimeType })
              .from(uploadedAssets)
              .where(and(eq(uploadedAssets.id, assetId), eq(uploadedAssets.sessionId, tokenPayload.sessionId)))
              .limit(1);
            if (!asset || asset.visibility !== 'room_shared' || asset.mimeType !== 'application/pdf') return;
            const initialView = normalizePresenterView(
              {
                assetId: asset.id,
                pageIndex: 0,
                zoom: 1,
                fitMode: 'fit-page',
                viewportX: 0,
                viewportY: 0,
                updatedAt: new Date().toISOString(),
              },
              asset.id,
              0,
            )!;
            clearPendingViewPersist(tokenPayload.sessionId);
            roomPresentationViews.set(tokenPayload.sessionId, initialView);
            await db
              .update(sessions)
              .set({ activeDocumentAssetId: asset.id, activeDocumentPage: 0, activeDocumentView: initialView })
              .where(eq(sessions.id, tokenPayload.sessionId));
            broadcastToRoom(tokenPayload.sessionId, 'presentation:changed', {
              assetId: asset.id,
              pageIndex: 0,
              view: initialView,
            });
            return;
          }

          if (msg.event === 'presentation:close') {
            if (tokenPayload.role !== 'host' && tokenPayload.role !== 'moderator') return;
            clearPendingViewPersist(tokenPayload.sessionId);
            roomPresentationViews.set(tokenPayload.sessionId, null);
            await db
              .update(sessions)
              .set({ activeDocumentAssetId: null, activeDocumentPage: 0, activeDocumentView: null })
              .where(eq(sessions.id, tokenPayload.sessionId));
            broadcastToRoom(tokenPayload.sessionId, 'presentation:changed', {
              assetId: null,
              pageIndex: 0,
              view: null,
            });
            return;
          }

          if (msg.event === 'presentation:page') {
            if (tokenPayload.role !== 'host' && tokenPayload.role !== 'moderator') return;
            const assetId = String(payload['assetId'] || '').slice(0, 80);
            const pageIndex = Math.max(0, Math.min(499, Math.trunc(Number(payload['pageIndex'] ?? 0)) || 0));
            const [curSession] = await db
              .select({
                activeDocumentAssetId: sessions.activeDocumentAssetId,
                activeDocumentPage: sessions.activeDocumentPage,
                activeDocumentView: sessions.activeDocumentView,
              })
              .from(sessions)
              .where(eq(sessions.id, tokenPayload.sessionId))
              .limit(1);
            if (!curSession || curSession.activeDocumentAssetId !== assetId) return;
            const prevView = getRoomPresentationView(tokenPayload.sessionId, curSession);
            const nextView = normalizePresenterView(
              {
                assetId,
                pageIndex,
                zoom: payload['zoom'] !== undefined ? Number(payload['zoom']) : prevView?.zoom ?? 1,
                fitMode: payload['fitMode'] !== undefined ? (payload['fitMode'] as PdfFitMode) : prevView?.fitMode ?? 'fit-page',
                viewportX: payload['viewportX'] !== undefined ? Number(payload['viewportX']) : 0,
                viewportY: payload['viewportY'] !== undefined ? Number(payload['viewportY']) : 0,
                updatedAt: new Date().toISOString(),
              },
              assetId,
              pageIndex,
            )!;
            clearPendingViewPersist(tokenPayload.sessionId);
            roomPresentationViews.set(tokenPayload.sessionId, nextView);
            const updated = await db
              .update(sessions)
              .set({ activeDocumentPage: pageIndex, activeDocumentView: nextView })
              .where(and(eq(sessions.id, tokenPayload.sessionId), eq(sessions.activeDocumentAssetId, assetId)))
              .returning({ id: sessions.id });
            if (updated.length) {
              broadcastToRoom(tokenPayload.sessionId, 'presentation:page', {
                assetId,
                pageIndex,
                view: nextView,
              });
            }
            return;
          }

          if (msg.event === 'presentation:view') {
            if (tokenPayload.role !== 'host' && tokenPayload.role !== 'moderator') return;
            const assetId = String(payload['assetId'] || '').slice(0, 80);
            if (!assetId) return;
            let activeView = roomPresentationViews.get(tokenPayload.sessionId) ?? null;
            if (!activeView || activeView.assetId !== assetId) {
              const [curSession] = await db
                .select({
                  activeDocumentAssetId: sessions.activeDocumentAssetId,
                  activeDocumentPage: sessions.activeDocumentPage,
                  activeDocumentView: sessions.activeDocumentView,
                })
                .from(sessions)
                .where(eq(sessions.id, tokenPayload.sessionId))
                .limit(1);
              if (!curSession || curSession.activeDocumentAssetId !== assetId) return;
              activeView = getRoomPresentationView(tokenPayload.sessionId, curSession);
            }
            if (!activeView || activeView.assetId !== assetId) return;

            const nextView = normalizePresenterView(
              {
                assetId,
                pageIndex: payload['pageIndex'] !== undefined ? Number(payload['pageIndex']) : activeView.pageIndex,
                zoom: payload['zoom'] !== undefined ? Number(payload['zoom']) : activeView.zoom,
                fitMode: payload['fitMode'] !== undefined ? (payload['fitMode'] as PdfFitMode) : activeView.fitMode,
                viewportX: payload['viewportX'] !== undefined ? Number(payload['viewportX']) : activeView.viewportX,
                viewportY: payload['viewportY'] !== undefined ? Number(payload['viewportY']) : activeView.viewportY,
                updatedAt: new Date().toISOString(),
              },
              assetId,
              activeView.pageIndex,
            )!;
            roomPresentationViews.set(tokenPayload.sessionId, nextView);

            // Persist page/fit transitions immediately; debounce rapid scroll/zoom pans to protect Postgres.
            if (nextView.pageIndex !== activeView.pageIndex || nextView.fitMode !== activeView.fitMode) {
              clearPendingViewPersist(tokenPayload.sessionId);
              await db
                .update(sessions)
                .set({ activeDocumentPage: nextView.pageIndex, activeDocumentView: nextView })
                .where(and(eq(sessions.id, tokenPayload.sessionId), eq(sessions.activeDocumentAssetId, assetId)));
            } else {
              scheduleViewPersist(tokenPayload.sessionId, nextView);
            }

            broadcastToRoom(
              tokenPayload.sessionId,
              'presentation:view',
              nextView,
              tokenPayload.participantKey,
            );
            return;
          }

          if (msg.event === 'wb:page') {
            if (tokenPayload.role !== 'host' && tokenPayload.role !== 'moderator') return;
            broadcastToRoom(
              tokenPayload.sessionId,
              'wb:page',
              { pageIndex: Math.max(0, Math.min(9, Number(payload['pageIndex'] ?? 0))) },
              tokenPayload.participantKey,
            );
          }
        } catch (err) {
          console.error('WS message processing error:', err);
        }
      };

      for (const queued of earlyMessages.splice(0)) {
        await messageHandler(queued);
      }

      ws.on('close', () => {
        const activePeers = roomClients.get(tokenPayload.sessionId);
        const current = activePeers?.get(tokenPayload.participantKey);
        // Guard against stale close events from superseded connections
        if (!activePeers || !current || current.ws !== ws || current.connGen !== client.connGen) {
          return;
        }
        activePeers.delete(tokenPayload.participantKey);

        if (client.explicitLeave || client.kickedOrReplaced) {
          return;
        }

        const gKey = graceKeyFor(tokenPayload.sessionId, tokenPayload.participantKey);
        clearGraceTimer(tokenPayload.sessionId, tokenPayload.participantKey);

        const graceMs = getDisconnectGraceMs();
        const disconnectedGen = client.connGen;
        const disconnectedSessionId = client.roomSessionId;

        const timer = setTimeout(async () => {
          const pending = graceTimers.get(gKey);
          if (!pending || pending.connGen !== disconnectedGen || pending.roomSessionId !== disconnectedSessionId) return;
          graceTimers.delete(gKey);

          const latestSession = latestRoomSessions.get(tokenPayload.sessionId)?.get(tokenPayload.participantKey);
          if (latestSession && latestSession !== disconnectedSessionId) {
            return;
          }

          const liveNow = roomClients.get(tokenPayload.sessionId)?.get(tokenPayload.participantKey);
          if (liveNow && (liveNow.ws.readyState === WebSocket.OPEN || liveNow.ws.readyState === WebSocket.CONNECTING)) {
            return;
          }
          if (remotePresence.get(tokenPayload.sessionId)?.get(tokenPayload.participantKey)?.isOnline) {
            return;
          }

          try {
            await db
              .update(sessionParticipants)
              .set({
                status: 'left',
                handRaised: false,
                handRaisedAt: null,
                breakoutRoomId: null,
              })
              .where(
                and(
                  eq(sessionParticipants.id, tokenPayload.participantId),
                  eq(sessionParticipants.sessionId, tokenPayload.sessionId),
                  inArray(sessionParticipants.status, ['joined', 'waiting']),
                ),
              );
          } catch (err) {
            console.error('Failed to expire participant after disconnect grace window:', err);
          }

          try {
            await db
              .update(attendanceSegments)
              .set({ leftAt: new Date(), leaveReason: 'disconnect' })
              .where(
                and(
                  eq(attendanceSegments.sessionId, tokenPayload.sessionId),
                  eq(attendanceSegments.participantKey, tokenPayload.participantKey),
                  isNull(attendanceSegments.leftAt),
                ),
              );
          } catch (err) {
            console.error('Failed to close attendance segment on grace timeout:', err);
          }

          const sMap = latestRoomSessions.get(tokenPayload.sessionId);
          if (sMap && sMap.get(tokenPayload.participantKey) === disconnectedSessionId) {
            sMap.delete(tokenPayload.participantKey);
          }
          remotePresence.get(tokenPayload.sessionId)?.delete(tokenPayload.participantKey);
          signalingBus.publish({
            type: 'presence_remove',
            sessionId: tokenPayload.sessionId,
            participantKey: tokenPayload.participantKey,
          });

          broadcastToRoom(tokenPayload.sessionId, 'peer:left', {
            participantKey: tokenPayload.participantKey,
            roomSessionId: disconnectedSessionId,
            connGen: disconnectedGen,
            reason: 'grace_expired',
          });
          broadcastToRoom(tokenPayload.sessionId, 'participants:changed', {
            participantKey: tokenPayload.participantKey,
            reason: 'disconnect_timeout',
          });
          broadcastToRoom(tokenPayload.sessionId, 'presence:update', {
            participantKey: tokenPayload.participantKey,
            mediaStates: getOnlineMediaStates(tokenPayload.sessionId),
          });
        }, graceMs);
        timer.unref?.();

        graceTimers.set(gKey, {
          timer,
          connGen: disconnectedGen,
          roomSessionId: disconnectedSessionId,
          sessionId: tokenPayload.sessionId,
          participantId: tokenPayload.participantId,
          participantKey: tokenPayload.participantKey,
          disconnectedAt: Date.now(),
        });

        signalingBus.publish({
          type: 'presence_remove',
          sessionId: tokenPayload.sessionId,
          participantKey: tokenPayload.participantKey,
        });

        // Notify active peers immediately to tear down broken transport while preserving membership for 15s grace
        broadcastToRoom(
          tokenPayload.sessionId,
          'peer:left',
          {
            participantKey: tokenPayload.participantKey,
            roomSessionId: disconnectedSessionId,
            connGen: disconnectedGen,
            reason: 'reconnecting',
          },
          tokenPayload.participantKey,
        );
        broadcastToRoom(tokenPayload.sessionId, 'presence:update', {
          participantKey: tokenPayload.participantKey,
          mediaStates: getOnlineMediaStates(tokenPayload.sessionId),
        });
      });
    } catch (err) {
      console.error('WS connection error:', err);
      ws.close(1011, 'Server error');
    }
  });
}
