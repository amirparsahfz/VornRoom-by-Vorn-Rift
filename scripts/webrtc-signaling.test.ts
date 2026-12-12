import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import test from 'node:test';
import express from 'express';
import WebSocket from 'ws';
import { assertDatabaseReady } from '../src/db/index.ts';
import { getIceConfiguration, getServerTurnDiagnostics } from '../src/server/ice.ts';
import { registerRoutes } from '../src/server/routes.ts';
import { SignalingBus, type BusEnvelope } from '../src/server/signalingBus.ts';
import { attachWebSocketGateway, closeAllRoomSockets } from '../src/server/ws.ts';
import { toPrivacySafePeerId, WebRtcRoomEngine, type RoomRtcSignal } from '../src/lib/webrtcManager.ts';

async function withEphemeralTestServer(
  envOverrides: Record<string, string>,
  fn: (baseUrl: string, wsUrl: string) => Promise<void>,
): Promise<void> {
  const prevEnv = { ...process.env };
  Object.assign(process.env, { NODE_ENV: 'development', ...envOverrides });
  await assertDatabaseReady();
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  registerRoutes(app);
  const server = http.createServer(app);
  attachWebSocketGateway(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;
  try {
    await fn(baseUrl, wsUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    process.env = prevEnv;
  }
}

// ---------------------------------------------------------------------------
// 1. TURN & ICE Configuration Tests (src/server/ice.ts)
// ---------------------------------------------------------------------------

test('getIceConfiguration reports missing TURN warning when only STUN is active', () => {
  const saved = { ...process.env };
  try {
    delete process.env['ICE_SERVERS_JSON'];
    delete process.env['TURN_URLS'];
    delete process.env['TURN_SERVER_URLS'];
    delete process.env['TURN_SECRET'];
    delete process.env['TURN_USERNAME'];
    delete process.env['TURN_CREDENTIAL'];
    delete process.env['STUN_URLS'];

    const cfg = getIceConfiguration('u_101');
    assert.equal(cfg.diagnostics.hasTurn, false);
    assert.equal(cfg.diagnostics.mode, 'stun_only');
    assert.ok(
      cfg.diagnostics.warnings.includes('TURN relay is not configured. Some networks may not establish media connections.'),
      'Expected explicit TURN warning',
    );
    assert.ok(cfg.iceServers.length >= 1);
  } finally {
    process.env = saved;
  }
});

test('getIceConfiguration generates ephemeral HMAC-SHA1 TURN REST credentials without leaking secret', () => {
  const saved = { ...process.env };
  try {
    delete process.env['ICE_SERVERS_JSON'];
    process.env['TURN_URLS'] = 'turn:turn.example.com:3478?transport=udp,turn:turn.example.com:3478?transport=tcp,turns:turn.example.com:443?transport=tcp';
    process.env['TURN_SECRET'] = 'super-secret-coturn-key-xyz';

    const cfg = getIceConfiguration('u_42');
    assert.equal(cfg.diagnostics.hasTurn, true);
    assert.equal(cfg.diagnostics.mode, 'turn_rest');
    assert.equal(cfg.diagnostics.supportsUdpRelay, true);
    assert.equal(cfg.diagnostics.supportsTcpRelay, true);
    assert.equal(cfg.diagnostics.supportsTlsRelay, true);
    assert.ok(cfg.diagnostics.credentialExpiresAt);

    const turnEntry = cfg.iceServers.find((s) => Boolean(s.credential));
    assert.ok(turnEntry, 'TURN entry with ephemeral credential must exist');
    assert.ok(turnEntry.username?.endsWith(':u_42'));
    assert.notEqual(turnEntry.credential, process.env['TURN_SECRET']);

    const diagJson = JSON.stringify(getServerTurnDiagnostics());
    assert.ok(!diagJson.includes('super-secret-coturn-key-xyz'), 'Diagnostics must never leak TURN_SECRET');
  } finally {
    process.env = saved;
  }
});

test('getIceConfiguration flags TURN_URLS configured without credentials', () => {
  const saved = { ...process.env };
  try {
    delete process.env['ICE_SERVERS_JSON'];
    delete process.env['TURN_SECRET'];
    delete process.env['TURN_USERNAME'];
    delete process.env['TURN_CREDENTIAL'];
    process.env['TURN_URLS'] = 'turn:turn.example.com:3478';

    const cfg = getIceConfiguration('u_7');
    assert.equal(cfg.diagnostics.hasTurn, false);
    assert.ok(cfg.diagnostics.warnings.some((w) => w.includes('credentials')));
  } finally {
    process.env = saved;
  }
});

test('getIceConfiguration validates ICE_SERVERS_JSON TURN credentials and TURN_TTL_SECONDS', () => {
  const saved = { ...process.env };
  try {
    process.env['ICE_SERVERS_JSON'] = JSON.stringify([
      { urls: ['stun:stun.l.google.com:19302'] },
      { urls: ['turn:relay.example.com:3478?transport=tcp'] },
    ]);
    const jsonCfg = getIceConfiguration('u_8');
    assert.equal(jsonCfg.diagnostics.mode, 'ice_servers_json');
    assert.equal(jsonCfg.diagnostics.supportsTcpRelay, true);
    assert.ok(jsonCfg.diagnostics.warnings.some((w) => w.includes('missing username or credential')));

    delete process.env['ICE_SERVERS_JSON'];
    process.env['TURN_URLS'] = 'turn:relay.example.com:3478?transport=udp';
    process.env['TURN_SECRET'] = 'ttl-secret-test';
    process.env['TURN_TTL_SECONDS'] = '120';
    const before = Math.floor(Date.now() / 1000);
    const restCfg = getIceConfiguration('u_8');
    const turnEntry = restCfg.iceServers.find((s) => Boolean(s.username));
    assert.ok(turnEntry?.username);
    const expiryUnix = Number(turnEntry.username.split(':')[0]);
    assert.ok(expiryUnix >= before + 115 && expiryUnix <= before + 125);
  } finally {
    process.env = saved;
  }
});

// ---------------------------------------------------------------------------
// 2. Redis Pub/Sub Multi-Instance Signaling Bus Test (src/server/signalingBus.ts)
// ---------------------------------------------------------------------------

test('RedisSignalingBus delivers envelopes across instances and suppresses self-echo', async () => {
  const subscribers = new Set<net.Socket>();
  const server = net.createServer((socket) => {
    let buffer = '';
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      // Minimal RESP2 array parser for AUTH / SUBSCRIBE / PUBLISH / PING
      while (buffer.length > 0) {
        if (!buffer.startsWith('*')) {
          buffer = '';
          break;
        }
        const firstCrlf = buffer.indexOf('\r\n');
        if (firstCrlf < 0) break;
        const count = Number(buffer.slice(1, firstCrlf));
        let cursor = firstCrlf + 2;
        const args: string[] = [];
        let incomplete = false;
        for (let i = 0; i < count; i += 1) {
          if (buffer[cursor] !== '$') {
            incomplete = true;
            break;
          }
          const lenEnd = buffer.indexOf('\r\n', cursor);
          if (lenEnd < 0) {
            incomplete = true;
            break;
          }
          const len = Number(buffer.slice(cursor + 1, lenEnd));
          const valStart = lenEnd + 2;
          const valEnd = valStart + len;
          if (buffer.length < valEnd + 2) {
            incomplete = true;
            break;
          }
          args.push(buffer.slice(valStart, valEnd));
          cursor = valEnd + 2;
        }
        if (incomplete || args.length < count) break;
        buffer = buffer.slice(cursor);

        const cmd = (args[0] || '').toUpperCase();
        if (cmd === 'PING') {
          socket.write('+PONG\r\n');
        } else if (cmd === 'SUBSCRIBE') {
          subscribers.add(socket);
          const ch = args[1] || '';
          socket.write(`*3\r\n$9\r\nsubscribe\r\n$${Buffer.byteLength(ch)}\r\n${ch}\r\n:1\r\n`);
        } else if (cmd === 'PUBLISH') {
          const ch = args[1] || '';
          const payload = args[2] || '';
          const msgFrame =
            `*3\r\n$7\r\nmessage\r\n$${Buffer.byteLength(ch)}\r\n${ch}\r\n` +
            `$${Buffer.byteLength(payload)}\r\n${payload}\r\n`;
          for (const sub of subscribers) {
            if (!sub.destroyed) sub.write(msgFrame);
          }
          socket.write(`:${subscribers.size}\r\n`);
        } else {
          socket.write('+OK\r\n');
        }
      }
    });
    socket.on('close', () => subscribers.delete(socket));
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as net.AddressInfo;
  const redisUrl = `redis://127.0.0.1:${address.port}`;

  const busA = new SignalingBus(redisUrl);
  const busB = new SignalingBus(redisUrl);
  const receivedA: BusEnvelope[] = [];
  const receivedB: BusEnvelope[] = [];

  busA.onRemoteEnvelope((env: BusEnvelope) => receivedA.push(env));
  busB.onRemoteEnvelope((env: BusEnvelope) => receivedB.push(env));

  try {
    // Wait briefly for both buses to connect & subscribe
    for (let i = 0; i < 40; i += 1) {
      if (busA.getStatus().connected && busB.getStatus().connected) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(busA.getStatus().mode, 'redis_pubsub');
    assert.equal(busA.getStatus().connected, true);
    assert.equal(busB.getStatus().connected, true);

    const published = busA.publish({
      type: 'target_event',
      sessionId: 'sess_1',
      targetKey: 'u_2',
      event: 'webrtc:signal',
      payload: { test: true },
    });
    assert.equal(published, true);

    for (let i = 0; i < 40; i += 1) {
      if (receivedB.length > 0) break;
      await new Promise((r) => setTimeout(r, 25));
    }

    assert.equal(receivedA.length, 0, 'Publishing bus instance must suppress self-echo');
    assert.equal(receivedB.length, 1, 'Remote bus instance must receive published signaling envelope');
    assert.equal(receivedB[0]?.targetKey, 'u_2');
  } finally {
    busA.close();
    busB.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

// ---------------------------------------------------------------------------
// 3. WebRtcRoomEngine Negotiation, Queue, Glare, ICE & Recovery Unit Tests
// ---------------------------------------------------------------------------

class MockMediaTrack {
  kind: 'audio' | 'video';
  id: string;
  readyState: 'live' | 'ended' = 'live';
  enabled = true;
  muted = false;
  onmute: (() => void) | null = null;
  onunmute: (() => void) | null = null;
  onended: (() => void) | null = null;
  constructor(kind: 'audio' | 'video') {
    this.kind = kind;
    this.id = `${kind}_${Math.random().toString(36).slice(2, 7)}`;
  }
  stop() {
    this.readyState = 'ended';
  }
  addEventListener() {}
  removeEventListener() {}
}

class MockMediaStream {
  tracks: MockMediaTrack[];
  constructor(tracks: MockMediaTrack[] = []) {
    this.tracks = [...tracks];
  }
  getTracks() {
    return [...this.tracks];
  }
  getAudioTracks() {
    return this.tracks.filter((t) => t.kind === 'audio');
  }
  getVideoTracks() {
    return this.tracks.filter((t) => t.kind === 'video');
  }
}

class MockRTCPeerConnection {
  signalingState: RTCSignalingState = 'stable';
  iceGatheringState: RTCIceGatheringState = 'new';
  iceConnectionState: RTCIceConnectionState = 'new';
  connectionState: RTCPeerConnectionState = 'new';
  localDescription: RTCSessionDescriptionInit | null = null;
  remoteDescription: RTCSessionDescriptionInit | null = null;

  onicecandidate: ((ev: { candidate: RTCIceCandidateInit | null }) => void) | null = null;
  onicegatheringstatechange: (() => void) | null = null;
  oniceconnectionstatechange: (() => void) | null = null;
  onicecandidateerror: ((ev: unknown) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  onnegotiationneeded: (() => void) | null = null;
  ontrack: ((ev: { track: MediaStreamTrack; receiver?: unknown }) => void) | null = null;

  transceivers: Array<{
    mid: string | null;
    direction: RTCRtpTransceiverDirection;
    currentDirection: RTCRtpTransceiverDirection | null;
    sender: {
      track: MediaStreamTrack | null;
      replaceTrack: (t: MediaStreamTrack | null) => Promise<void>;
      setStreams: () => void;
      getParameters: () => RTCRtpSendParameters;
      setParameters: () => Promise<void>;
    };
    receiver: { track: MediaStreamTrack };
  }> = [];

  addedCandidates: Array<RTCIceCandidateInit | null> = [];
  iceRestartCalls = 0;
  offerCalls = 0;
  rollbackCalls = 0;
  private sdpSeq = 0;

  addTransceiver(kind: 'audio' | 'video') {
    const senderTrack = null;
    const recvTrack = new MockMediaTrack(kind) as unknown as MediaStreamTrack;
    const transceiver = {
      mid: null as string | null,
      direction: 'sendrecv' as RTCRtpTransceiverDirection,
      currentDirection: null as RTCRtpTransceiverDirection | null,
      sender: {
        track: senderTrack as MediaStreamTrack | null,
        replaceTrack: async (t: MediaStreamTrack | null) => {
          transceiver.sender.track = t;
        },
        setStreams: () => {},
        getParameters: () => ({ encodings: [{}], codecs: [], headerExtensions: [], rtcp: {}, transactionId: '1' } as unknown as RTCRtpSendParameters),
        setParameters: async () => {},
      },
      receiver: { track: recvTrack },
    };
    this.transceivers.push(transceiver);
    if (this.transceivers.length === 1) {
      queueMicrotask(() => {
        if (this.signalingState !== 'closed') {
          this.onnegotiationneeded?.();
        }
      });
    }
    return transceiver as unknown as RTCRtpTransceiver;
  }

  getTransceivers() {
    return this.transceivers as unknown as RTCRtpTransceiver[];
  }

  getSenders() {
    return this.transceivers.map((t) => t.sender) as unknown as RTCRtpSender[];
  }

  addTrack(track: MediaStreamTrack) {
    const t = this.addTransceiver(track.kind as 'audio' | 'video');
    void t.sender.replaceTrack(track);
    return t.sender;
  }

  restartIce() {
    this.iceRestartCalls += 1;
  }

  async createOffer(options?: RTCOfferOptions): Promise<RTCSessionDescriptionInit> {
    this.offerCalls += 1;
    this.sdpSeq += 1;
    return {
      type: 'offer',
      sdp: `v=0\no=- ${this.sdpSeq} ${options?.iceRestart ? 'restart' : 'init'} IN IP4 127.0.0.1\n`,
    };
  }

  async createAnswer(): Promise<RTCSessionDescriptionInit> {
    this.sdpSeq += 1;
    return {
      type: 'answer',
      sdp: `v=0\no=- ${this.sdpSeq} answer IN IP4 127.0.0.1\n`,
    };
  }

  async setLocalDescription(desc?: RTCSessionDescriptionInit) {
    if (desc?.type === 'rollback') {
      this.rollbackCalls += 1;
      this.localDescription = null;
      this.signalingState = 'stable';
      return;
    }
    const next = desc ?? (this.signalingState === 'have-remote-offer' ? await this.createAnswer() : await this.createOffer());
    this.localDescription = next;
    if (next.type === 'offer') {
      this.transceivers.forEach((tr, idx) => {
        if (tr.mid === null) tr.mid = String(idx);
      });
      this.signalingState = 'have-local-offer';
    } else if (next.type === 'answer') {
      this.transceivers.forEach((tr) => {
        if (tr.mid !== null) tr.currentDirection = tr.direction;
      });
      this.signalingState = 'stable';
    }
  }

  async setRemoteDescription(desc: RTCSessionDescriptionInit) {
    this.remoteDescription = desc;
    if (desc.type === 'offer') {
      const hasBoundTransceivers = this.transceivers.some((t) => t.mid !== null);
      if (!hasBoundTransceivers) {
        // JSEP: incoming offer creates new recvonly transceivers bound to remote mids ("0", "1")
        // rather than associating unassociated pre-offer addTransceiver() slots.
        for (const [idx, kind] of (['audio', 'video'] as const).entries()) {
          const recvTrack = new MockMediaTrack(kind) as unknown as MediaStreamTrack;
          const tr = {
            mid: String(idx),
            direction: 'recvonly' as RTCRtpTransceiverDirection,
            currentDirection: null as RTCRtpTransceiverDirection | null,
            sender: {
              track: null as MediaStreamTrack | null,
              replaceTrack: async (t: MediaStreamTrack | null) => {
                tr.sender.track = t;
              },
              setStreams: () => {},
              getParameters: () => ({ encodings: [{}], codecs: [], headerExtensions: [], rtcp: {}, transactionId: '1' } as unknown as RTCRtpSendParameters),
              setParameters: async () => {},
            },
            receiver: { track: recvTrack },
          };
          this.transceivers.push(tr);
        }
      }
      this.signalingState = 'have-remote-offer';
    } else if (desc.type === 'answer') {
      this.transceivers.forEach((tr) => {
        if (tr.mid !== null) tr.currentDirection = tr.direction;
      });
      this.signalingState = 'stable';
    }
  }

  async addIceCandidate(candidate: RTCIceCandidateInit | null) {
    if (!this.remoteDescription) {
      throw new Error('InvalidStateError: remote description is null');
    }
    this.addedCandidates.push(candidate);
  }

  async getStats() {
    return new Map();
  }

  close() {
    this.signalingState = 'closed';
    this.iceConnectionState = 'closed';
    this.connectionState = 'closed';
  }
}

test('WebRtcRoomEngine deterministic initial offer ownership prevents competing offers', async () => {
  const sentA: Array<{ to: string; signal: RoomRtcSignal; id: string }> = [];
  const sentB: Array<{ to: string; signal: RoomRtcSignal; id: string }> = [];
  const pcsA: MockRTCPeerConnection[] = [];
  const pcsB: MockRTCPeerConnection[] = [];

  let engineA: WebRtcRoomEngine;
  let engineB: WebRtcRoomEngine;

  engineA = new WebRtcRoomEngine({
    createPeerConnection: () => {
      const pc = new MockRTCPeerConnection();
      pcsA.push(pc);
      return pc as unknown as RTCPeerConnection;
    },
    createMediaStream: (tr) => new MockMediaStream(tr as unknown as MockMediaTrack[]) as unknown as MediaStream,
    sendWsSignal: (targetKey, signal, signalId) => {
      sentA.push({ to: targetKey, signal, id: signalId });
      queueMicrotask(() => engineB.handleRemoteSignal('u_1', signal));
      return true;
    },
    onRemoteStreamChange: () => {},
  });

  engineB = new WebRtcRoomEngine({
    createPeerConnection: () => {
      const pc = new MockRTCPeerConnection();
      pcsB.push(pc);
      return pc as unknown as RTCPeerConnection;
    },
    createMediaStream: (tr) => new MockMediaStream(tr as unknown as MockMediaTrack[]) as unknown as MediaStream,
    sendWsSignal: (targetKey, signal, signalId) => {
      sentB.push({ to: targetKey, signal, id: signalId });
      queueMicrotask(() => engineA.handleRemoteSignal('u_2', signal));
      return true;
    },
    onRemoteStreamChange: () => {},
  });

  const streamA = new MockMediaStream([new MockMediaTrack('audio'), new MockMediaTrack('video')]) as unknown as MediaStream;
  const streamB = new MockMediaStream([new MockMediaTrack('audio'), new MockMediaTrack('video')]) as unknown as MediaStream;
  engineA.setStreams(streamA, null);
  engineB.setStreams(streamB, null);
  engineA.setIdentity('u_1', null);
  engineB.setIdentity('u_2', null);
  engineA.setWsConnected(true);
  engineB.setWsConnected(true);

  const targets = [
    { participantKey: 'u_1', breakoutRoomId: null, status: 'joined', isOnline: true },
    { participantKey: 'u_2', breakoutRoomId: null, status: 'joined', isOnline: true },
  ];

  // Both sides sync simultaneously
  engineA.syncPeers(targets, true);
  engineB.syncPeers(targets, true);

  await new Promise((r) => setTimeout(r, 40));

  assert.equal(pcsA.length, 1);
  assert.equal(pcsB.length, 1);
  assert.equal(pcsA[0].offerCalls, 1, 'Initiator u_1 must create exactly one initial offer');
  assert.equal(pcsB[0].offerCalls, 0, 'Responder u_2 must NOT create a competing initial offer');
  assert.equal(pcsB[0].transceivers.length, 2, 'Responder must match the 2 offer transceivers without orphaned extras');
  assert.equal(pcsB[0].transceivers[0]?.mid, '0');
  assert.equal(pcsB[0].transceivers[1]?.mid, '1');
  assert.equal(pcsB[0].transceivers[0]?.currentDirection, 'sendrecv');
  assert.equal(pcsB[0].transceivers[1]?.currentDirection, 'sendrecv');
  assert.ok(pcsB[0].transceivers[0]?.sender.track, 'Responder audio sender must have local track attached');
  assert.ok(pcsB[0].transceivers[1]?.sender.track, 'Responder video sender must have local track attached');
  assert.equal(pcsA[0].signalingState, 'stable');
  assert.equal(pcsB[0].signalingState, 'stable');

  const diagA = engineA.getDiagnosticsSnapshotSync().peers[0];
  const diagB = engineB.getDiagnosticsSnapshotSync().peers[0];
  assert.equal(diagA.role, 'initiator');
  assert.equal(diagA.initialNegotiationComplete, true);
  assert.equal(diagA.audioSender.currentDirection, 'sendrecv');
  assert.equal(diagB.role, 'responder');
  assert.equal(diagB.initialNegotiationComplete, true);
  assert.equal(diagB.audioSender.currentDirection, 'sendrecv');
  assert.equal(diagB.videoSender.currentDirection, 'sendrecv');
});

test('WebRtcRoomEngine handles simultaneous renegotiation glare via rollback on polite peer', async () => {
  const pcsA: MockRTCPeerConnection[] = [];
  const pcsB: MockRTCPeerConnection[] = [];
  const delayedQueue: Array<() => void> = [];

  let engineA: WebRtcRoomEngine;
  let engineB: WebRtcRoomEngine;

  engineA = new WebRtcRoomEngine({
    createPeerConnection: () => {
      const pc = new MockRTCPeerConnection();
      pcsA.push(pc);
      return pc as unknown as RTCPeerConnection;
    },
    createMediaStream: (tr) => new MockMediaStream(tr as unknown as MockMediaTrack[]) as unknown as MediaStream,
    sendWsSignal: (_targetKey, signal) => {
      delayedQueue.push(() => engineB.handleRemoteSignal('u_1', signal));
      return true;
    },
    onRemoteStreamChange: () => {},
  });

  engineB = new WebRtcRoomEngine({
    createPeerConnection: () => {
      const pc = new MockRTCPeerConnection();
      pcsB.push(pc);
      return pc as unknown as RTCPeerConnection;
    },
    createMediaStream: (tr) => new MockMediaStream(tr as unknown as MockMediaTrack[]) as unknown as MediaStream,
    sendWsSignal: (_targetKey, signal) => {
      delayedQueue.push(() => engineA.handleRemoteSignal('u_2', signal));
      return true;
    },
    onRemoteStreamChange: () => {},
  });

  engineA.setIdentity('u_1', null);
  engineB.setIdentity('u_2', null);
  engineA.setWsConnected(true);
  engineB.setWsConnected(true);

  const targets = [
    { participantKey: 'u_1', breakoutRoomId: null, status: 'joined', isOnline: true },
    { participantKey: 'u_2', breakoutRoomId: null, status: 'joined', isOnline: true },
  ];
  engineA.syncPeers(targets, true);

  // Flush initial handshake
  for (let i = 0; i < 6; i += 1) {
    await new Promise((r) => setTimeout(r, 15));
    const batch = delayedQueue.splice(0);
    batch.forEach((fn) => fn());
  }
  assert.equal(pcsA[0].signalingState, 'stable');
  assert.equal(pcsB[0].signalingState, 'stable');

  // Now trigger simultaneous renegotiation offers on both A (impolite) and B (polite) BEFORE delivering signals!
  pcsA[0].onnegotiationneeded?.();
  pcsB[0].onnegotiationneeded?.();
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(pcsA[0].signalingState, 'have-local-offer');
  assert.equal(pcsB[0].signalingState, 'have-local-offer');

  // Deliver colliding offers in both directions
  for (let i = 0; i < 6; i += 1) {
    await new Promise((r) => setTimeout(r, 15));
    const batch = delayedQueue.splice(0);
    batch.forEach((fn) => fn());
  }

  assert.equal(pcsB[0].rollbackCalls, 1, 'Polite responder u_2 must roll back its colliding local offer');
  assert.equal(pcsA[0].rollbackCalls, 0, 'Impolite initiator u_1 must ignore colliding offer without rollback');
  assert.equal(pcsA[0].signalingState, 'stable');
  assert.equal(pcsB[0].signalingState, 'stable');
});

test('WebRtcRoomEngine queues outbound signals while WS is closed, flushes FIFO on reconnect, and discards stale pcGen signals', async () => {
  const sentSignals: Array<{ targetKey: string; signal: RoomRtcSignal; signalId: string }> = [];
  const pcs: MockRTCPeerConnection[] = [];

  const engine = new WebRtcRoomEngine({
    createPeerConnection: () => {
      const pc = new MockRTCPeerConnection();
      pcs.push(pc);
      return pc as unknown as RTCPeerConnection;
    },
    createMediaStream: (tr) => new MockMediaStream(tr as unknown as MockMediaTrack[]) as unknown as MediaStream,
    sendWsSignal: (targetKey, signal, signalId) => {
      sentSignals.push({ targetKey, signal, signalId });
      return true;
    },
    onRemoteStreamChange: () => {},
  });

  engine.setIdentity('u_1', null);
  engine.setWsConnected(true);
  engine.syncPeers([{ participantKey: 'u_2', breakoutRoomId: null, status: 'joined', isOnline: true }], true);

  // Disconnect WS before negotiationneeded fires
  engine.setWsConnected(false);
  await new Promise((r) => setTimeout(r, 20));

  pcs[0].onicecandidate?.({ candidate: { candidate: 'candidate:1 1 UDP 1 1.2.3.4 1000 typ host' } });
  pcs[0].onicecandidate?.({ candidate: null });

  assert.ok(engine.getOutboundQueueLength() >= 2, 'Signals must be queued while WS is closed');
  assert.equal(sentSignals.length, 0);

  // Reconnect WS -> queued signals flush in FIFO order (SDP offer first, then ICE candidates)
  engine.setWsConnected(true);
  assert.equal(engine.getOutboundQueueLength(), 0);
  assert.equal(sentSignals[0].signal.type, 'sdp');
  assert.equal(sentSignals[1].signal.type, 'candidate');
  assert.equal(sentSignals[2].signal.endOfCandidates, true);

  // Stale generation discard test: queue while offline, then drop peer before reconnecting
  engine.setWsConnected(false);
  pcs[0].onicecandidate?.({ candidate: { candidate: 'candidate:2 1 UDP 1 1.2.3.4 1001 typ host' } });
  assert.ok(engine.getOutboundQueueLength() >= 1);
  engine.dropPeer('u_2');
  assert.equal(engine.getOutboundQueueLength(), 0, 'Queued signals for dropped peer must be purged immediately');
});

test('WebRtcRoomEngine queues early ICE candidates until remoteDescription is set and triggers bounded ICE restart on failure', async () => {
  const pcs: MockRTCPeerConnection[] = [];
  const sent: RoomRtcSignal[] = [];

  const engine = new WebRtcRoomEngine({
    createPeerConnection: () => {
      const pc = new MockRTCPeerConnection();
      pcs.push(pc);
      return pc as unknown as RTCPeerConnection;
    },
    createMediaStream: (tr) => new MockMediaStream(tr as unknown as MockMediaTrack[]) as unknown as MediaStream,
    sendWsSignal: (_t, sig) => {
      sent.push(sig);
      return true;
    },
    onRemoteStreamChange: () => {},
  });

  engine.setIdentity('u_2', null);
  engine.setWsConnected(true);

  // Early ICE candidate arrives BEFORE remote SDP offer
  engine.handleRemoteSignal('u_1', {
    type: 'candidate',
    pcGen: 1,
    signalId: 'cand-1',
    candidate: { candidate: 'candidate:1 1 UDP 1 5.6.7.8 2000 typ srflx' },
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(pcs[0].addedCandidates.length, 0, 'Candidate must remain queued while remoteDescription is null');

  // Remote SDP offer arrives -> queued candidate drains immediately
  engine.handleRemoteSignal('u_1', {
    type: 'sdp',
    pcGen: 1,
    signalId: 'offer-1',
    description: { type: 'offer', sdp: 'v=0\no=- 1 1 IN IP4 127.0.0.1\n' },
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(pcs[0].addedCandidates.length, 1, 'Queued candidate must apply once remoteDescription is set');
  assert.equal(sent.some((s) => s.type === 'sdp' && s.description?.type === 'answer'), true);

  // Simulate ICE failure -> responder waits ~1850ms then attempts ICE restart
  pcs[0].iceConnectionState = 'failed';
  pcs[0].oniceconnectionstatechange?.();
  await new Promise((r) => setTimeout(r, 2100));
  assert.equal(pcs[0].iceRestartCalls, 1, 'Controlled ICE restart must run once after failure');

  engine.dropAllPeers();
});

test('WebRtcRoomEngine exports non-fabricated per-peer diagnostics, parses RTP/candidate stats, and handles streamless ontrack', async () => {
  const pcs: Array<MockRTCPeerConnection & { customStats?: Map<string, Record<string, unknown>> }> = [];
  const emittedStreams: Array<{ targetKey: string; stream: MediaStream | null }> = [];

  const localAudio = new MockMediaTrack('audio');
  const localVideo = new MockMediaTrack('video');
  const localStream = new MockMediaStream([localAudio, localVideo]) as unknown as MediaStream;

  const engine = new WebRtcRoomEngine({
    createPeerConnection: () => {
      const pc = new MockRTCPeerConnection() as MockRTCPeerConnection & {
        customStats?: Map<string, Record<string, unknown>>;
      };
      pc.getStats = async () => pc.customStats ?? new Map();
      pcs.push(pc);
      return pc as unknown as RTCPeerConnection;
    },
    createMediaStream: (tr) => new MockMediaStream(tr as unknown as MockMediaTrack[]) as unknown as MediaStream,
    sendWsSignal: () => true,
    onRemoteStreamChange: (targetKey, stream) => emittedStreams.push({ targetKey, stream }),
  });

  engine.setIdentity('u_1', null);
  engine.setWsConnected(true);
  engine.setStreams(localStream, null);
  engine.syncPeers([{ participantKey: 'u_2', breakoutRoomId: null, status: 'joined', isOnline: true }], true);

  await new Promise((r) => setTimeout(r, 25));
  assert.equal(pcs.length, 1);

  // First sample with empty stats must return null (not fabricated 0s) for RTT, loss, and bitrates
  const firstDiag = await engine.collectDiagnostics();
  assert.equal(firstDiag.peerCount, 1);
  assert.equal(firstDiag.peers.length, 1);
  assert.equal(firstDiag.avgRttMs, null);
  assert.equal(firstDiag.maxLossPct, null);
  assert.equal(firstDiag.totalDownKbps, null);

  const p0 = firstDiag.peers[0];
  assert.equal(p0.participantId, toPrivacySafePeerId('u_2'));
  assert.equal(p0.localDescription.present, true);
  assert.equal(p0.localDescription.type, 'offer');
  assert.equal(p0.remoteDescription.present, false);
  assert.equal(p0.audioSender.trackState, 'live');
  assert.equal(p0.videoSender.trackState, 'live');
  assert.equal(p0.stats?.rttMs, null);
  assert.equal(p0.stats?.audioInPackets, null);
  assert.equal(p0.stats?.selectedCandidatePair, null);

  // Simulate streamless ontrack (no streams array)
  const remoteAudio = new MockMediaTrack('audio') as unknown as MediaStreamTrack;
  pcs[0].ontrack?.({ track: remoteAudio });
  const latestRemote = emittedStreams[emittedStreams.length - 1];
  assert.equal(latestRemote?.targetKey, 'u_2');
  assert.equal(latestRemote?.stream?.getAudioTracks().length, 1);

  // Provide real RTP + transport selectedCandidatePair stats across two samples to verify bitrate calculation
  const makeStats = (aInBytes: number, vInBytes: number, aOutBytes: number, vOutBytes: number) =>
    new Map<string, Record<string, unknown>>([
      ['t1', { id: 't1', type: 'transport', selectedCandidatePairId: 'cp1' }],
      ['lc1', { id: 'lc1', type: 'local-candidate', candidateType: 'relay', protocol: 'udp', networkType: 'wifi' }],
      ['rc1', { id: 'rc1', type: 'remote-candidate', candidateType: 'srflx', protocol: 'udp' }],
      [
        'cp1',
        {
          id: 'cp1',
          type: 'candidate-pair',
          state: 'succeeded',
          nominated: true,
          selected: true,
          localCandidateId: 'lc1',
          remoteCandidateId: 'rc1',
          currentRoundTripTime: 0.042,
        },
      ],
      ['ia1', { id: 'ia1', type: 'inbound-rtp', kind: 'audio', packetsReceived: 100, packetsLost: 1, bytesReceived: aInBytes, audioLevel: 0.1 }],
      ['iv1', { id: 'iv1', type: 'inbound-rtp', kind: 'video', packetsReceived: 300, packetsLost: 3, bytesReceived: vInBytes, framesDecoded: 60, frameWidth: 640, frameHeight: 480 }],
      ['oa1', { id: 'oa1', type: 'outbound-rtp', kind: 'audio', packetsSent: 95, bytesSent: aOutBytes }],
      ['ov1', { id: 'ov1', type: 'outbound-rtp', kind: 'video', packetsSent: 280, bytesSent: vOutBytes, framesEncoded: 58 }],
    ]);

  pcs[0].customStats = makeStats(10_000, 100_000, 9_000, 90_000);
  await engine.collectDiagnostics();
  await new Promise((r) => setTimeout(r, 80));
  pcs[0].customStats = makeStats(18_000, 180_000, 15_000, 150_000);
  const measuredDiag = await engine.collectDiagnostics();

  const mPeer = measuredDiag.peers[0];
  assert.equal(measuredDiag.avgRttMs, 42);
  assert.equal(mPeer.stats?.rttMs, 42);
  assert.equal(mPeer.stats?.localCandidateType, 'relay');
  assert.equal(mPeer.stats?.remoteCandidateType, 'srflx');
  assert.equal(mPeer.stats?.usingTurnRelay, true);
  assert.equal(mPeer.stats?.selectedCandidatePair?.available, true);
  assert.equal(mPeer.stats?.videoResolution, '640x480');
  assert.equal(mPeer.stats?.videoFramesDecoded, 60);
  assert.ok((mPeer.stats?.audioInKbps ?? 0) > 0);
  assert.ok((mPeer.stats?.videoInKbps ?? 0) > 0);
  assert.ok((mPeer.stats?.audioOutKbps ?? 0) > 0);
  assert.ok((mPeer.stats?.videoOutKbps ?? 0) > 0);
  assert.equal(mPeer.stats?.packetLossPct, 1);

  engine.dropAllPeers();
});

test('Rejoin engine isolates local vs remote pcGen, blocks stale roomSessionId signals/leaves, and prevents PeerConnection leaks across 5+ cycles', async () => {
  const pcsA: MockRTCPeerConnection[] = [];
  const sentToB: Array<{ targetKey: string; signal: RoomRtcSignal; signalId: string }> = [];

  const engineA = new WebRtcRoomEngine({
    sendWsSignal: (targetKey, signal, signalId) => {
      sentToB.push({ targetKey, signal, signalId });
      return true;
    },
    onRemoteStreamChange: () => {},
    createPeerConnection: () => {
      const pc = new MockRTCPeerConnection();
      pcsA.push(pc);
      return pc as unknown as RTCPeerConnection;
    },
    createMediaStream: () => new MockMediaStream() as unknown as MediaStream,
  });

  engineA.setIdentity('a_host', null);
  engineA.setLocalRoomSessionId('sess_a_1');
  engineA.setIceServers([{ urls: 'stun:stun.example.com:3478' }]);
  engineA.setStreams(
    new MockMediaStream([new MockMediaTrack('audio'), new MockMediaTrack('video')]) as unknown as MediaStream,
    null,
  );
  engineA.setWsConnected(true);

  const bKey = 'b_student';

  // Run 6 consecutive leave/rejoin cycles of B while A remains in the room (so A's local generation climbs 1..6,
  // while B's fresh room entry starts remote pcGen=1 each time).
  for (let cycle = 1; cycle <= 6; cycle += 1) {
    const sessB = `sess_b_${cycle}`;
    engineA.handlePeerJoined(bKey, sessB, cycle);
    engineA.syncPeers(
      [{ participantKey: bKey, breakoutRoomId: null, status: 'joined', isOnline: true, roomSessionId: sessB, connGen: cycle }],
      true,
    );
    await new Promise((r) => setTimeout(r, 25));

    const curPc = pcsA[pcsA.length - 1];
    assert.ok(curPc, `Cycle ${cycle}: PeerConnection must be created`);
    assert.equal(pcsA.slice(0, -1).every((pc) => pc.signalingState === 'closed'), true, `Cycle ${cycle}: All previous PCs must be closed`);

    // Simulate A's outbound offer being answered by fresh B with remote pcGen = 1 (strictly less than A's local generation >= 2!)
    engineA.handleRemoteSignal(bKey, {
      type: 'sdp',
      pcGen: 1,
      fromSessionId: sessB,
      description: { type: 'answer', sdp: `v=0\no=- ${cycle} 0 IN IP4 127.0.0.1\n` },
    });
    await new Promise((r) => setTimeout(r, 25));
    assert.ok(curPc.remoteDescription?.type === 'answer', `Cycle ${cycle}: Remote answer with pcGen=1 must be applied even when A local generation=${cycle}`);

    // Now verify stale signals & delayed peer:left from an earlier invalidated session do NOT touch current sessB!
    if (cycle > 1) {
      const staleSess = `sess_b_${cycle - 1}`;
      engineA.handlePeerLeft(bKey, staleSess, cycle - 1, 'leave');
      assert.equal(engineA.getPeerCount(), 1, `Cycle ${cycle}: Stale peer:left from ${staleSess} must be ignored`);
      engineA.handleRemoteSignal(bKey, {
        type: 'sdp',
        pcGen: 1,
        fromSessionId: staleSess,
        description: { type: 'offer', sdp: 'v=0\nstale\n' },
      });
      await new Promise((r) => setTimeout(r, 15));
      assert.equal(engineA.getPeerCount(), 1, `Cycle ${cycle}: Stale offer from ${staleSess} must not drop active PC`);
      assert.equal(curPc.signalingState !== 'closed', true);
    }

    // Explicit leave by B on current session closes current PC cleanly
    engineA.handlePeerLeft(bKey, sessB, cycle, 'leave');
    assert.equal(engineA.getPeerCount(), 0, `Cycle ${cycle}: Current session leave must clean up peer`);
    assert.equal(curPc.signalingState, 'closed');
  }

  const diag = await engineA.collectDiagnostics();
  assert.equal(diag.activePeerConnectionCount, 0);
  assert.equal(diag.totalCreatedPeerConnections, 6);
  assert.equal(diag.totalClosedPeerConnections, 6);
  assert.ok(diag.invalidatedSessionCount >= 6);
  const eventTypes = new Set(diag.lifecycleEvents.map((e) => e.type));
  assert.ok(eventTypes.has('peer_session_created'));
  assert.ok(eventTypes.has('old_peer_session_invalidated'));
  assert.ok(eventTypes.has('peer_connection_created'));
  assert.ok(eventTypes.has('sdp_negotiation_started'));
  assert.ok(eventTypes.has('sdp_negotiation_completed'));
  assert.ok(eventTypes.has('participant_cleanup_completed'));
});

// ---------------------------------------------------------------------------
// 4. Live Multi-Client HTTP + WebSocket Signaling & Breakout Isolation Tests
// ---------------------------------------------------------------------------

interface WsClient {
  ws: WebSocket;
  events: Array<{ event: string; payload: Record<string, unknown> }>;
  send: (event: string, payload?: Record<string, unknown>) => void;
  waitFor: (
    predicate: (ev: { event: string; payload: Record<string, unknown> }) => boolean,
    timeoutMs?: number,
    label?: string,
  ) => Promise<{ event: string; payload: Record<string, unknown> }>;
  close: () => Promise<void>;
}

function connectWs(wsBaseUrl: string, roomToken: string): Promise<WsClient> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${wsBaseUrl}?token=${encodeURIComponent(roomToken)}`);
    const events: Array<{ event: string; payload: Record<string, unknown> }> = [];
    const waiters: Array<{
      predicate: (ev: { event: string; payload: Record<string, unknown> }) => boolean;
      res: (ev: { event: string; payload: Record<string, unknown> }) => void;
    }> = [];

    ws.on('message', (raw) => {
      const parsed = JSON.parse(raw.toString()) as { event: string; payload: Record<string, unknown> };
      events.push(parsed);
      for (let i = waiters.length - 1; i >= 0; i -= 1) {
        if (waiters[i].predicate(parsed)) {
          const w = waiters.splice(i, 1)[0];
          w.res(parsed);
        }
      }
    });

    ws.on('open', () => {
      resolve({
        ws,
        events,
        send: (event, payload = {}) => ws.send(JSON.stringify({ event, payload })),
        waitFor: (predicate, timeoutMs = 4000, label = 'WS event') => {
          const hit = events.find(predicate);
          if (hit) return Promise.resolve(hit);
          return new Promise((res, rej) => {
            const timer = setTimeout(() => {
              rej(new Error(`Timeout waiting for ${label}. Got: ${JSON.stringify(events.map((e) => e.event))}`));
            }, timeoutMs);
            waiters.push({
              predicate,
              res: (ev) => {
                clearTimeout(timer);
                res(ev);
              },
            });
          });
        },
        close: () =>
          new Promise<void>((res) => {
            if (ws.readyState === WebSocket.CLOSED) {
              res();
              return;
            }
            ws.once('close', () => res());
            ws.close();
          }),
      });
    });

    ws.on('error', reject);
  });
}

test('Live 4-participant WebSocket signaling, ack/reject, breakout isolation, and reconnect lifecycle', async () => {
  await withEphemeralTestServer({}, async (BASE_URL, WS_URL) => {
    const unique = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const regResp = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: `webrtc_host_${unique}`,
        email: `webrtc_host_${unique}@example.com`,
        password: 'StrongPassword123!',
        confirmPassword: 'StrongPassword123!',
        displayName: 'WebRTC Host',
      }),
    });
    assert.equal(regResp.status, 201);
    const cookie = (regResp.headers.get('set-cookie') || '').split(';')[0];

    const orgResp = await fetch(`${BASE_URL}/api/orgs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ name: `WebRTC Lab ${unique}`, workspaceType: 'institute' }),
    });
    assert.equal(orgResp.status, 201);
    const orgId = ((await orgResp.json()) as { organization: { id: string } }).organization.id;

    // Upgrade org to Pro via sandbox so breakout rooms are enabled
    const plansResp = await fetch(`${BASE_URL}/api/public/plans`);
    const plansData = (await plansResp.json()) as { plans: Array<{ id: number; slug: string; breakoutAllowed: boolean }> };
    const breakoutPlan = plansData.plans.find((p) => p.breakoutAllowed) ?? plansData.plans[0];
    assert.ok(breakoutPlan?.breakoutAllowed, 'At least one plan must allow breakout rooms');

    const checkoutResp = await fetch(`${BASE_URL}/api/orgs/${orgId}/billing/checkout-sandbox`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ planId: breakoutPlan.id, billingPeriod: 'monthly' }),
    });
    assert.equal(checkoutResp.status, 201);
    const referenceCode = ((await checkoutResp.json()) as { payment: { referenceCode: string } }).payment.referenceCode;

    const verifyResp = await fetch(`${BASE_URL}/api/orgs/${orgId}/billing/verify-sandbox`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ referenceCode, outcome: 'verified' }),
    });
    assert.equal(verifyResp.status, 200);

    const sessResp = await fetch(`${BASE_URL}/api/orgs/${orgId}/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        title: 'Multi-Client WebRTC Room',
        template: 'class',
        joinPolicy: 'open_link',
        guestEnabled: true,
      }),
    });
    assert.equal(sessResp.status, 201);
    const sessionId = ((await sessResp.json()) as { session: { id: string } }).session.id;

    const joinGuest = async (name: string, useHostCookie = false) => {
      const r = await fetch(`${BASE_URL}/api/rooms/${sessionId}/join`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(useHostCookie ? { Cookie: cookie } : {}),
        },
        body: JSON.stringify({ displayName: name }),
      });
      assert.equal(r.status, 200, `Join should succeed for ${name}`);
      return (await r.json()) as {
        roomToken: string;
        roomSessionId: string;
        participant: { id: string; participantKey: string; roomSessionId?: string };
      };
    };

    const hostJoin = await joinGuest('Host', true);
    const s1Join = await joinGuest('Student 1');
    const s2Join = await joinGuest('Student 2');
    const s3Join = await joinGuest('Student 3');
    assert.ok(hostJoin.roomSessionId);
    assert.ok(s1Join.roomSessionId);

    // Verify /ice-servers diagnostics & signaling health endpoints
    const iceResp = await fetch(`${BASE_URL}/api/rooms/${sessionId}/ice-servers`, {
      headers: { 'x-room-token': hostJoin.roomToken },
    });
    assert.equal(iceResp.status, 200);
    const iceBody = (await iceResp.json()) as {
      iceServers: unknown[];
      diagnostics: { hasTurn: boolean; mode: string; warnings: string[] };
      signaling: { mode: string };
    };
    assert.ok(Array.isArray(iceBody.iceServers) && iceBody.iceServers.length >= 1);
    assert.ok(typeof iceBody.diagnostics.hasTurn === 'boolean');
    assert.ok(iceBody.signaling.mode === 'single_instance' || iceBody.signaling.mode === 'redis_pubsub');

    const liveHealthResp = await fetch(`${BASE_URL}/api/health/live`);
    assert.equal(liveHealthResp.status, 200);
    const liveHealth = (await liveHealthResp.json()) as { ok: boolean; signaling: { mode: string } };
    assert.equal(liveHealth.ok, true);
    assert.ok(liveHealth.signaling.mode);

    // Connect all 4 WebSockets
    const wsHost = await connectWs(WS_URL, hostJoin.roomToken);
    const ws1 = await connectWs(WS_URL, s1Join.roomToken);
    const ws2 = await connectWs(WS_URL, s2Join.roomToken);
    const ws3 = await connectWs(WS_URL, s3Join.roomToken);

    try {
      // 1. Real SDP signal forwarding & signalId ack
      const signalId1 = 'sig-test-1';
      wsHost.send('webrtc:signal', {
        targetKey: s1Join.participant.participantKey,
        signalId: signalId1,
        signal: { type: 'sdp', pcGen: 1, description: { type: 'offer', sdp: 'v=0\n' } },
      });

      const delivered = await ws1.waitFor(
        (ev) => ev.event === 'webrtc:signal' && ev.payload['fromKey'] === hostJoin.participant.participantKey,
        4000,
        'Student 1 receiving Host SDP offer',
      );
      assert.equal(delivered.payload['signalId'], signalId1);
      assert.equal(delivered.payload['fromSessionId'], hostJoin.roomSessionId);

      const ack = await wsHost.waitFor(
        (ev) => ev.event === 'webrtc:signal_ack' && ev.payload['signalId'] === signalId1,
        4000,
        'Host receiving webrtc:signal_ack',
      );
      assert.equal(ack.payload['targetKey'], s1Join.participant.participantKey);

      // 2. Reject signal to offline/nonexistent peer
      wsHost.send('webrtc:signal', {
        targetKey: 'missing_peer_key',
        signalId: 'sig-offline-1',
        signal: { type: 'sdp', description: { type: 'offer', sdp: 'v=0\n' } },
      });
      const rejectedOffline = await wsHost.waitFor(
        (ev) => ev.event === 'webrtc:signal_rejected' && ev.payload['signalId'] === 'sig-offline-1',
        4000,
        'Offline peer rejection',
      );
      assert.equal(rejectedOffline.payload['reason'], 'peer_offline');

      // 3. Breakout room isolation test
      const boCreate = await fetch(`${BASE_URL}/api/rooms/${sessionId}/breakouts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-room-token': hostJoin.roomToken },
        body: JSON.stringify({ names: ['Group A', 'Group B'], autoAssign: false }),
      });
      assert.equal(boCreate.status, 201);
      const { breakouts } = (await boCreate.json()) as { breakouts: Array<{ id: string; name: string }> };
      assert.equal(breakouts.length, 2);

      await fetch(`${BASE_URL}/api/rooms/${sessionId}/breakouts/assign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-room-token': hostJoin.roomToken },
        body: JSON.stringify({ participantId: s1Join.participant.id, breakoutRoomId: breakouts[0].id }),
      });
      await fetch(`${BASE_URL}/api/rooms/${sessionId}/breakouts/assign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-room-token': hostJoin.roomToken },
        body: JSON.stringify({ participantId: s2Join.participant.id, breakoutRoomId: breakouts[1].id }),
      });

      await ws1.waitFor(
        (ev) => ev.event === 'breakout:sync' && ev.payload['participantKey'] === s1Join.participant.participantKey,
        4000,
        'breakout:sync event',
      );

      // Cross-breakout signal from Student 1 -> Student 2 MUST be blocked!
      ws1.send('webrtc:signal', {
        targetKey: s2Join.participant.participantKey,
        signalId: 'sig-cross-breakout',
        signal: { type: 'sdp', description: { type: 'offer', sdp: 'v=0\n' } },
      });
      const crossRejected = await ws1.waitFor(
        (ev) => ev.event === 'webrtc:signal_rejected' && ev.payload['signalId'] === 'sig-cross-breakout',
        4000,
        'Cross-breakout signal rejection',
      );
      assert.equal(crossRejected.payload['reason'], 'breakout_mismatch');

      // Close breakouts and verify s3 disconnects & reconnects cleanly (peer:left -> peer:joined)
      await fetch(`${BASE_URL}/api/rooms/${sessionId}/breakouts/close`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-room-token': hostJoin.roomToken },
      });

      await ws3.close();
      await wsHost.waitFor(
        (ev) => ev.event === 'peer:left' && ev.payload['participantKey'] === s3Join.participant.participantKey,
        4000,
        'peer:left on Student 3 disconnect',
      );

      const ws3Rejoined = await connectWs(WS_URL, s3Join.roomToken);
      try {
        await wsHost.waitFor(
          (ev) => ev.event === 'peer:joined' && ev.payload['participantKey'] === s3Join.participant.participantKey,
          4000,
          'peer:joined on Student 3 reconnect',
        );
      } finally {
        await ws3Rejoined.close();
      }
    } finally {
      await wsHost.close();
      await ws1.close();
      await ws2.close();
      await ws3.close();
      closeAllRoomSockets(sessionId);
    }
  });
});

test('Server-side roomSessionId compare-and-delete protects newer rejoins from delayed /leave, grace timers, and old-tab WS', async () => {
  await withEphemeralTestServer({ VORN_DISCONNECT_GRACE_MS: '600' }, async (BASE_URL, WS_URL) => {
    const unique = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const regHost = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: `rejoin_host_${unique}`,
        email: `rejoin_host_${unique}@example.com`,
        password: 'StrongPassword123!',
        confirmPassword: 'StrongPassword123!',
        displayName: 'Rejoin Host',
      }),
    });
    assert.equal(regHost.status, 201);
    const hostCookie = (regHost.headers.get('set-cookie') || '').split(';')[0];

    const regStudent = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: `rejoin_stu_${unique}`,
        email: `rejoin_stu_${unique}@example.com`,
        password: 'StrongPassword123!',
        confirmPassword: 'StrongPassword123!',
        displayName: 'Rejoin Student',
      }),
    });
    assert.equal(regStudent.status, 201);
    const studentCookie = (regStudent.headers.get('set-cookie') || '').split(';')[0];

    const orgResp = await fetch(`${BASE_URL}/api/orgs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: hostCookie },
      body: JSON.stringify({ name: `Rejoin Lab ${unique}`, workspaceType: 'institute' }),
    });
    const orgId = ((await orgResp.json()) as { organization: { id: string } }).organization.id;

    const sessResp = await fetch(`${BASE_URL}/api/orgs/${orgId}/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: hostCookie },
      body: JSON.stringify({ title: 'Rejoin Race Room', template: 'class', joinPolicy: 'open_link', guestEnabled: true }),
    });
    const sessionId = ((await sessResp.json()) as { session: { id: string } }).session.id;

    const joinAs = async (cookie: string, name: string) => {
      const r = await fetch(`${BASE_URL}/api/rooms/${sessionId}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ displayName: name }),
      });
      assert.equal(r.status, 200);
      return (await r.json()) as { roomToken: string; roomSessionId: string; participant: { id: string; participantKey: string } };
    };

    const h1 = await joinAs(hostCookie, 'Rejoin Host');
    const s1 = await joinAs(studentCookie, 'Rejoin Student');

    const wsHost = await connectWs(WS_URL, h1.roomToken);
    const wsS1 = await connectWs(WS_URL, s1.roomToken);

    const oldCloseCodePromise = new Promise<number>((resolve) => {
      wsS1.ws.once('close', (code) => resolve(code));
    });

    try {
      // Student opens a second tab / rejoins -> gets NEW roomSessionId s2, while s1 had a pending disconnect/close race
      const s2 = await joinAs(studentCookie, 'Rejoin Student');
      assert.notEqual(s2.roomSessionId, s1.roomSessionId);
      assert.equal(s2.participant.participantKey, s1.participant.participantKey);

      const wsS2 = await connectWs(WS_URL, s2.roomToken);
      try {
        // Old tab's WebSocket must be superseded cleanly with close code 4009
        const oldCode = await oldCloseCodePromise;
        assert.equal(oldCode, 4009);

        // Delayed /leave from OLD roomToken (s1) arrives AFTER s2 joined & connected!
        const delayedLeaveResp = await fetch(`${BASE_URL}/api/rooms/${sessionId}/leave`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-room-token': s1.roomToken },
          body: JSON.stringify({ roomToken: s1.roomToken, roomSessionId: s1.roomSessionId }),
        });
        assert.equal(delayedLeaveResp.status, 200);

        // Wait past the 600ms grace period to ensure NO stale grace timer from s1 evicts s2!
        await new Promise((r) => setTimeout(r, 850));

        // Verify s2 is STILL joined & online and can exchange signals with Host!
        const sigId = 'sig-after-race';
        wsHost.send('webrtc:signal', {
          targetKey: s2.participant.participantKey,
          signalId: sigId,
          signal: { type: 'sdp', pcGen: 1, description: { type: 'offer', sdp: 'v=0\nrace_safe\n' } },
        });
        const ack = await wsHost.waitFor(
          (ev) => ev.event === 'webrtc:signal_ack' && ev.payload['signalId'] === sigId,
          4000,
          'Host signal_ack to s2 after delayed s1 leave & grace window',
        );
        assert.equal(ack.payload['targetKey'], s2.participant.participantKey);

        const stateResp = await fetch(`${BASE_URL}/api/rooms/${sessionId}/state`, {
          headers: { 'x-room-token': h1.roomToken },
        });
        const stateBody = (await stateResp.json()) as {
          participants: Array<{ participantKey: string; status: string; isOnline: boolean }>;
        };
        const stuRow = stateBody.participants.find((p) => p.participantKey === s2.participant.participantKey);
        assert.equal(stuRow?.status, 'joined');
        assert.equal(stuRow?.isOnline, true);
      } finally {
        await wsS2.close();
      }
    } finally {
      await wsHost.close();
      await wsS1.close();
      closeAllRoomSockets(sessionId);
    }
  });
});
