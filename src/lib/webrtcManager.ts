import {
  attachEncodedReceiverTransform,
  attachEncodedSenderTransform,
  supportsEncodedMediaTransforms,
} from './roomCrypto.ts';

export interface IceServerDiagnostics {
  hasTurn: boolean;
  mode: 'ice_servers_json' | 'turn_rest' | 'turn_static' | 'stun_only';
  stunCount: number;
  turnCount: number;
  supportsUdpRelay: boolean;
  supportsTcpRelay: boolean;
  supportsTlsRelay: boolean;
  credentialExpiresAt: string | null;
  warnings: string[];
}

export interface RoomRtcSignal {
  type: 'sdp' | 'candidate';
  description?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit | null;
  endOfCandidates?: boolean;
  pcGen?: number;
  signalId?: string;
  fromSessionId?: string;
  toSessionId?: string;
}

export type WebRtcLifecycleEventType =
  | 'participant_join_requested'
  | 'participant_join_confirmed'
  | 'peer_session_created'
  | 'old_peer_session_invalidated'
  | 'peer_connection_created'
  | 'sdp_negotiation_started'
  | 'sdp_negotiation_completed'
  | 'ice_connected'
  | 'remote_media_received'
  | 'participant_leave_started'
  | 'participant_cleanup_completed'
  | 'participant_reconnected';

export interface WebRtcLifecycleEvent {
  seq: number;
  at: string;
  type: WebRtcLifecycleEventType;
  participantId?: string;
  roomSessionId?: string;
  pcGen?: number;
  detail?: string;
}

export interface PeerTrackDiagnostics {
  hasTrack: boolean;
  readyState: 'live' | 'ended' | 'none';
  muted: boolean;
  enabled: boolean;
}

export interface PeerDescriptionDiagnostics {
  present: boolean;
  type: RTCSdpType | null;
}

export interface TransceiverEndpointDiagnostics {
  available: boolean;
  transceiverMid: string | null;
  direction: RTCRtpTransceiverDirection | 'unavailable';
  currentDirection: RTCRtpTransceiverDirection | 'stopped' | 'unavailable' | null;
  hasTrack: boolean;
  trackState: 'live' | 'ended' | 'none';
  enabled: boolean | null;
  muted: boolean | null;
  active: boolean;
}

export type CandidateType = 'host' | 'srflx' | 'prflx' | 'relay' | 'unknown';

export interface SelectedCandidatePairDiagnostics {
  available: boolean;
  id: string | null;
  state: string | null;
  nominated: boolean | null;
  selected: boolean | null;
  protocol: string | null;
  localCandidateType: CandidateType | null;
  remoteCandidateType: CandidateType | null;
  localNetworkType: string | null;
  usingTurnRelay: boolean | null;
}

export interface PeerRtpStatsSummary {
  collectedAt: string;
  hasInboundAudioReport: boolean;
  audioInPackets: number | null;
  audioInPacketsLost: number | null;
  audioInBytes: number | null;
  audioInKbps: number | null;
  audioLevel: number | null;
  hasInboundVideoReport: boolean;
  videoInPackets: number | null;
  videoInPacketsLost: number | null;
  videoInBytes: number | null;
  videoInKbps: number | null;
  videoFramesDecoded: number | null;
  videoResolution: string | null;
  hasOutboundAudioReport: boolean;
  audioOutPackets: number | null;
  audioOutBytes: number | null;
  audioOutKbps: number | null;
  hasOutboundVideoReport: boolean;
  videoOutPackets: number | null;
  videoOutBytes: number | null;
  videoOutKbps: number | null;
  videoFramesEncoded: number | null;
  rttMs: number | null;
  packetLossPct: number | null;
  selectedCandidatePair: SelectedCandidatePairDiagnostics | null;
  localCandidateType: CandidateType | null;
  remoteCandidateType: CandidateType | null;
  transportProtocol: string | null;
  usingTurnRelay: boolean | null;
}

export interface PeerDiagnosticsSnapshot {
  targetKey: string;
  participantId: string;
  generation: number;
  remoteRoomSessionId: string | null;
  remotePcGen: number;
  role: 'initiator' | 'responder';
  polite: boolean;
  signalingState: RTCSignalingState | 'closed';
  iceGatheringState: RTCIceGatheringState | 'unavailable';
  iceConnectionState: RTCIceConnectionState | 'closed';
  connectionState: RTCPeerConnectionState | 'closed';
  localDescription: PeerDescriptionDiagnostics;
  remoteDescription: PeerDescriptionDiagnostics;
  audioSender: TransceiverEndpointDiagnostics;
  videoSender: TransceiverEndpointDiagnostics;
  audioReceiver: TransceiverEndpointDiagnostics;
  videoReceiver: TransceiverEndpointDiagnostics;
  initialOfferStarted: boolean;
  initialNegotiationComplete: boolean;
  makingOffer: boolean;
  queuedRemoteCandidatesCount: number;
  iceRestartAttempts: number;
  recreateAttempts: number;
  recoveryExhausted: boolean;
  lastError: string | null;
  lastIceCandidateError: string | null;
  remoteAudioTrack: PeerTrackDiagnostics;
  remoteVideoTrack: PeerTrackDiagnostics;
  stats: PeerRtpStatsSummary | null;
  warnings: string[];
}

export interface WebRtcEngineDiagnostics {
  myKey: string;
  localRoomSessionId: string;
  wsConnected: boolean;
  outboundQueueLength: number;
  pendingAckCount: number;
  peerCount: number;
  activePeerConnectionCount: number;
  totalCreatedPeerConnections: number;
  totalClosedPeerConnections: number;
  invalidatedSessionCount: number;
  reconnectionCount: number;
  totalDownKbps: number | null;
  avgRttMs: number | null;
  maxLossPct: number | null;
  speakingKey: string | null;
  peers: PeerDiagnosticsSnapshot[];
  lifecycleEvents: WebRtcLifecycleEvent[];
}

export interface PeerParticipantTarget {
  participantKey: string;
  breakoutRoomId: string | null;
  status: string;
  isOnline?: boolean;
  roomSessionId?: string;
  connGen?: number;
}

interface PeerNegotiationState {
  generation: number;
  remoteSessionId: string | null;
  remoteConnGen: number;
  remotePcGen: number;
  shouldInitiate: boolean;
  initialOfferStarted: boolean;
  initialNegotiationComplete: boolean;
  iceConnectedRecorded: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  isSettingRemoteAnswerPending: boolean;
  polite: boolean;
  queuedRemoteCandidates: Array<{ candidate: RTCIceCandidateInit | null; pcGen?: number; fromSessionId?: string }>;
  chain: Promise<void>;
  iceRestartAttempts: number;
  recreateAttempts: number;
  recoveryExhausted: boolean;
  lastError: string | null;
  lastIceCandidateError: string | null;
  lastStatsSnapshot: {
    at: number;
    audioInBytes: number | null;
    videoInBytes: number | null;
    audioOutBytes: number | null;
    videoOutBytes: number | null;
  } | null;
  latestStats: PeerRtpStatsSummary | null;
}

interface ManagedPeerEntry {
  targetKey: string;
  pc: RTCPeerConnection;
  state: PeerNegotiationState;
  remoteTracks: Map<string, MediaStreamTrack>;
  pendingTrackAttachPromises: Promise<unknown>[];
  disconnectTimer: ReturnType<typeof setTimeout> | null;
  recoveryTimer: ReturnType<typeof setTimeout> | null;
  stableResetTimer: ReturnType<typeof setTimeout> | null;
}

interface OutboundSignalEntry {
  signalId: string;
  targetKey: string;
  pcGen: number;
  signal: RoomRtcSignal;
  createdAt: number;
}

export type PeerConnectionFactory = (config: RTCConfiguration & { encodedInsertableStreams?: boolean }) => RTCPeerConnection;

export interface WebRtcEngineCallbacks {
  sendWsSignal: (targetKey: string, signal: RoomRtcSignal, signalId: string) => boolean;
  onRemoteStreamChange: (targetKey: string, stream: MediaStream | null) => void;
  onPeerDiagnosticsUpdated?: (snapshot: WebRtcEngineDiagnostics) => void;
  onRecoveryExhausted?: (targetKey: string) => void;
  onRefreshIceServers?: () => Promise<RTCIceServer[] | null>;
  createPeerConnection?: PeerConnectionFactory;
  createMediaStream?: (tracks?: MediaStreamTrack[]) => MediaStream;
}

const MAX_OUTBOUND_QUEUE = 200;
const MAX_PENDING_ACKS = 120;
const MAX_SEEN_SIGNALS_PER_PEER = 300;
const MAX_INVALIDATED_SESSIONS_PER_PEER = 25;
const MAX_LIFECYCLE_EVENTS = 150;
const MAX_ICE_RESTART_ATTEMPTS = 2;
const MAX_RECREATE_ATTEMPTS = 3;
const DISCONNECTED_GRACE_MS = 4000;

function defaultCreatePeerConnection(
  config: RTCConfiguration & { encodedInsertableStreams?: boolean },
): RTCPeerConnection {
  return new RTCPeerConnection(config);
}

function defaultCreateMediaStream(tracks: MediaStreamTrack[] = []): MediaStream {
  return new MediaStream(tracks);
}

export function toPrivacySafePeerId(targetKey: string): string {
  // FNV-1a 64-bit split hash -> deterministic, non-reversible privacy-safe peer ID
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < targetKey.length; i += 1) {
    const code = targetKey.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(4, '0').slice(0, 4);
  return `peer_${hex1}${hex2}`;
}

function inspectTrackState(track: MediaStreamTrack | undefined): PeerTrackDiagnostics {
  if (!track) {
    return { hasTrack: false, readyState: 'none', muted: false, enabled: false };
  }
  return {
    hasTrack: true,
    readyState: track.readyState === 'ended' ? 'ended' : 'live',
    muted: Boolean(track.muted),
    enabled: Boolean(track.enabled),
  };
}

function findTransceiverByKind(
  pc: RTCPeerConnection,
  kind: 'audio' | 'video',
): RTCRtpTransceiver | undefined {
  if (typeof pc.getTransceivers !== 'function') return undefined;
  const active = pc.getTransceivers().filter((t) => t.currentDirection !== 'stopped');
  return (
    active.find((t) => t.mid !== null && (t.sender?.track?.kind === kind || t.receiver?.track?.kind === kind)) ??
    active.find((t) => t.sender?.track?.kind === kind || t.receiver?.track?.kind === kind)
  );
}

function inspectTransceiverEndpoint(
  transceiver: RTCRtpTransceiver | undefined,
  endpoint: 'sender' | 'receiver',
): TransceiverEndpointDiagnostics {
  if (!transceiver) {
    return {
      available: false,
      transceiverMid: null,
      direction: 'unavailable',
      currentDirection: null,
      hasTrack: false,
      trackState: 'none',
      enabled: null,
      muted: null,
      active: false,
    };
  }

  const track = endpoint === 'sender' ? transceiver.sender?.track ?? null : transceiver.receiver?.track ?? null;
  const curDir = (transceiver.currentDirection ?? null) as
    | RTCRtpTransceiverDirection
    | 'stopped'
    | null;
  const directionAllows =
    endpoint === 'sender'
      ? curDir === 'sendrecv' || curDir === 'sendonly'
      : curDir === 'sendrecv' || curDir === 'recvonly';

  return {
    available: true,
    transceiverMid: transceiver.mid ?? null,
    direction: transceiver.direction ?? 'unavailable',
    currentDirection: curDir,
    hasTrack: Boolean(track),
    trackState: !track ? 'none' : track.readyState === 'ended' ? 'ended' : 'live',
    enabled: track ? Boolean(track.enabled) : null,
    muted: track ? Boolean(track.muted) : null,
    active: Boolean(track && track.readyState === 'live' && (curDir === null || directionAllows)),
  };
}

function inspectDescriptionState(
  desc: RTCSessionDescription | RTCSessionDescriptionInit | null | undefined,
): PeerDescriptionDiagnostics {
  if (!desc || !desc.type) {
    return { present: false, type: null };
  }
  return { present: true, type: desc.type };
}

export class WebRtcRoomEngine {
  private readonly callbacks: WebRtcEngineCallbacks;
  private readonly createPc: PeerConnectionFactory;
  private readonly createStream: (tracks?: MediaStreamTrack[]) => MediaStream;

  private myKey = '';
  private localRoomSessionId = '';
  private myBreakoutRoomId: string | null = null;
  private wsOpen = false;
  private iceServers: RTCIceServer[] = [];
  private e2eeKey: CryptoKey | null = null;
  private localStream: MediaStream | null = null;
  private screenStream: MediaStream | null = null;

  private peers = new Map<string, ManagedPeerEntry>();
  private generationCounters = new Map<string, number>();
  private knownRemoteSessions = new Map<string, { roomSessionId: string; connGen: number }>();
  private invalidatedRemoteSessions = new Map<string, string[]>();
  private encodedAttachedSenders = new WeakSet<RTCRtpSender>();
  private outboundQueue: OutboundSignalEntry[] = [];
  private pendingAck = new Map<string, OutboundSignalEntry>();
  private seenInboundSignals = new Map<string, string[]>();
  private lifecycleEvents: WebRtcLifecycleEvent[] = [];
  private lifecycleSeq = 0;
  private signalSeq = 0;
  private totalCreatedPeerConnections = 0;
  private totalClosedPeerConnections = 0;
  private invalidatedSessionCount = 0;
  private reconnectionCount = 0;
  private videoBitrateKbps = 1000;

  constructor(callbacks: WebRtcEngineCallbacks) {
    this.callbacks = callbacks;
    this.createPc = callbacks.createPeerConnection ?? defaultCreatePeerConnection;
    this.createStream = callbacks.createMediaStream ?? defaultCreateMediaStream;
  }

  public setIdentity(myKey: string, breakoutRoomId: string | null): void {
    const breakoutChanged = this.myBreakoutRoomId !== breakoutRoomId;
    this.myKey = myKey;
    this.myBreakoutRoomId = breakoutRoomId;
    if (breakoutChanged) {
      this.dropAllPeers();
    }
  }

  public setLocalRoomSessionId(roomSessionId: string): void {
    if (this.localRoomSessionId === roomSessionId) return;
    if (this.localRoomSessionId) {
      this.invalidatedSessionCount += 1;
      this.recordLifecycleEvent('old_peer_session_invalidated', {
        roomSessionId: this.localRoomSessionId,
        detail: 'local_room_session_replaced',
      });
      this.dropAllPeers();
      this.knownRemoteSessions.clear();
      this.invalidatedRemoteSessions.clear();
      this.seenInboundSignals.clear();
      this.generationCounters.clear();
    }
    this.localRoomSessionId = roomSessionId;
    if (roomSessionId) {
      this.recordLifecycleEvent('peer_session_created', {
        roomSessionId,
        detail: 'local_room_session_active',
      });
    }
    this.emitDiagnosticsSnapshot();
  }

  public getLocalRoomSessionId(): string {
    return this.localRoomSessionId;
  }

  public recordLifecycleEvent(
    type: WebRtcLifecycleEventType,
    info?: { targetKey?: string; roomSessionId?: string; pcGen?: number; detail?: string },
  ): void {
    if (type === 'participant_reconnected') {
      this.reconnectionCount += 1;
    }
    const event: WebRtcLifecycleEvent = {
      seq: ++this.lifecycleSeq,
      at: new Date().toISOString(),
      type,
      ...(info?.targetKey ? { participantId: toPrivacySafePeerId(info.targetKey) } : {}),
      ...(info?.roomSessionId ? { roomSessionId: info.roomSessionId } : {}),
      ...(info?.pcGen !== undefined ? { pcGen: info.pcGen } : {}),
      ...(info?.detail ? { detail: info.detail } : {}),
    };
    this.lifecycleEvents.push(event);
    if (this.lifecycleEvents.length > MAX_LIFECYCLE_EVENTS) {
      this.lifecycleEvents.shift();
    }
  }

  public setIceServers(servers: RTCIceServer[]): void {
    this.iceServers = Array.isArray(servers) && servers.length > 0 ? servers : [];
  }

  public setE2eeKey(key: CryptoKey | null): void {
    this.e2eeKey = key;
  }

  public setVideoBitrateCap(kbps: number): void {
    this.videoBitrateKbps = kbps;
    this.applyVideoBitrate(kbps);
  }

  public setStreams(localStream: MediaStream | null, screenStream: MediaStream | null): void {
    this.localStream = localStream;
    this.screenStream = screenStream;
  }

  public setWsConnected(open: boolean): void {
    this.wsOpen = open;
    if (open) {
      this.flushOutboundQueue();
    }
    this.emitDiagnosticsSnapshot();
  }

  public getPeerCount(): number {
    return this.peers.size;
  }

  public getOutboundQueueLength(): number {
    return this.outboundQueue.length;
  }

  public handleSignalAck(signalId: string): void {
    if (!signalId) return;
    this.pendingAck.delete(signalId);
  }

  public handleSignalRejected(targetKey: string, signalId: string, reason: string): void {
    if (signalId) {
      this.pendingAck.delete(signalId);
      this.outboundQueue = this.outboundQueue.filter((item) => item.signalId !== signalId);
    }
    const entry = this.peers.get(targetKey);
    if (entry) {
      entry.state.lastError = `Signal rejected (${reason})`;
    }
    if (reason === 'breakout_mismatch' || reason === 'peer_offline' || reason === 'not_joined') {
      this.purgeSignalsForPeer(targetKey);
      if (reason === 'breakout_mismatch' || !entry?.state.initialNegotiationComplete) {
        this.dropPeer(targetKey);
      }
    }
    this.emitDiagnosticsSnapshot();
  }

  public handlePeerLeft(
    targetKey: string,
    remoteRoomSessionId?: string,
    remoteConnGen?: number,
    reason?: string,
  ): void {
    if (!targetKey) return;
    const existing = this.peers.get(targetKey);
    const known = this.knownRemoteSessions.get(targetKey);

    // Compare-and-delete guard: ignore delayed peer:left from an older roomSessionId or connGen.
    if (remoteRoomSessionId) {
      const currentSessionId = existing?.state.remoteSessionId ?? known?.roomSessionId ?? '';
      if (currentSessionId && currentSessionId !== remoteRoomSessionId) {
        return;
      }
      if (typeof remoteConnGen === 'number') {
        const currentConnGen = existing?.state.remoteConnGen || known?.connGen || 0;
        if (currentConnGen > remoteConnGen && (!currentSessionId || currentSessionId === remoteRoomSessionId)) {
          return;
        }
      }
      if (reason && reason !== 'reconnecting') {
        this.markRemoteSessionInvalidated(targetKey, remoteRoomSessionId);
      }
    }

    if (reason !== 'reconnecting') {
      this.knownRemoteSessions.delete(targetKey);
    }

    if (existing) {
      this.invalidatedSessionCount += 1;
      this.recordLifecycleEvent('old_peer_session_invalidated', {
        targetKey,
        roomSessionId: remoteRoomSessionId ?? existing.state.remoteSessionId ?? undefined,
        pcGen: existing.state.generation,
        detail: reason || 'peer_left',
      });
    }

    this.dropPeer(targetKey);
    this.emitDiagnosticsSnapshot();
  }

  public handlePeerJoined(targetKey: string, remoteRoomSessionId?: string, remoteConnGen?: number): void {
    if (!targetKey || !this.myKey || targetKey === this.myKey) return;
    if (remoteRoomSessionId && this.isRemoteSessionInvalidated(targetKey, remoteRoomSessionId)) {
      return;
    }

    const existing = this.peers.get(targetKey);
    const prevKnown = this.knownRemoteSessions.get(targetKey);

    if (remoteRoomSessionId) {
      this.knownRemoteSessions.set(targetKey, {
        roomSessionId: remoteRoomSessionId,
        connGen: remoteConnGen ?? prevKnown?.connGen ?? 0,
      });
    }

    if (existing) {
      const sessionChanged = Boolean(
        remoteRoomSessionId &&
          ((existing.state.remoteSessionId && existing.state.remoteSessionId !== remoteRoomSessionId) ||
            (prevKnown?.roomSessionId && prevKnown.roomSessionId !== remoteRoomSessionId)),
      );
      const connGenIncreased = Boolean(
        typeof remoteConnGen === 'number' &&
          remoteConnGen > existing.state.remoteConnGen,
      );
      const shouldDropExisting =
        !remoteRoomSessionId ||
        sessionChanged ||
        connGenIncreased ||
        existing.state.initialNegotiationComplete ||
        existing.state.remotePcGen > 0 ||
        Boolean(existing.state.lastError?.includes('Signal rejected')) ||
        existing.pc.connectionState === 'closed' ||
        existing.pc.connectionState === 'failed';

      if (shouldDropExisting) {
        if (existing.state.remoteSessionId && remoteRoomSessionId && existing.state.remoteSessionId !== remoteRoomSessionId) {
          this.markRemoteSessionInvalidated(targetKey, existing.state.remoteSessionId);
        }
        this.invalidatedSessionCount += 1;
        this.recordLifecycleEvent('old_peer_session_invalidated', {
          targetKey,
          roomSessionId: existing.state.remoteSessionId ?? prevKnown?.roomSessionId ?? undefined,
          pcGen: existing.state.generation,
          detail: sessionChanged ? 'peer_rejoined_new_session' : 'peer_reconnected',
        });
        this.dropPeer(targetKey);
      } else if (remoteRoomSessionId) {
        existing.state.remoteSessionId = remoteRoomSessionId;
        if (typeof remoteConnGen === 'number') existing.state.remoteConnGen = remoteConnGen;
      }
    }

    if (remoteRoomSessionId && (!prevKnown || prevKnown.roomSessionId !== remoteRoomSessionId)) {
      this.recordLifecycleEvent('peer_session_created', {
        targetKey,
        roomSessionId: remoteRoomSessionId,
        detail: 'remote_peer_joined',
      });
    }
  }

  public syncPeers(targets: PeerParticipantTarget[], ready: boolean): void {
    if (!ready || !this.myKey || !this.wsOpen) return;

    const validOnlineTargets = new Map<string, PeerParticipantTarget>();
    for (const target of targets) {
      if (
        target.status === 'joined' &&
        target.isOnline &&
        target.participantKey &&
        target.participantKey !== this.myKey &&
        (target.breakoutRoomId ?? null) === (this.myBreakoutRoomId ?? null)
      ) {
        if (target.roomSessionId && this.isRemoteSessionInvalidated(target.participantKey, target.roomSessionId)) {
          continue;
        }
        validOnlineTargets.set(target.participantKey, target);
      }
    }

    for (const existingKey of Array.from(this.peers.keys())) {
      const target = validOnlineTargets.get(existingKey);
      if (!target) {
        this.dropPeer(existingKey);
        continue;
      }
      const existing = this.peers.get(existingKey);
      if (
        existing &&
        target.roomSessionId &&
        existing.state.remoteSessionId &&
        existing.state.remoteSessionId !== target.roomSessionId
      ) {
        this.markRemoteSessionInvalidated(existingKey, existing.state.remoteSessionId);
        this.invalidatedSessionCount += 1;
        this.recordLifecycleEvent('old_peer_session_invalidated', {
          targetKey: existingKey,
          roomSessionId: existing.state.remoteSessionId,
          pcGen: existing.state.generation,
          detail: 'syncPeers_session_mismatch',
        });
        this.dropPeer(existingKey);
      }
    }

    for (const [key, target] of validOnlineTargets.entries()) {
      if (target.roomSessionId) {
        const prevKnown = this.knownRemoteSessions.get(key);
        if (!prevKnown || prevKnown.roomSessionId !== target.roomSessionId || (target.connGen ?? 0) > prevKnown.connGen) {
          this.knownRemoteSessions.set(key, {
            roomSessionId: target.roomSessionId,
            connGen: target.connGen ?? prevKnown?.connGen ?? 0,
          });
        }
      }
      // Deterministic initial offer ownership: strictly smaller key initiates.
      if (this.myKey < key) {
        const existing = this.peers.get(key);
        if (!existing || existing.pc.connectionState === 'closed') {
          this.createOrGetPeer(key, {
            remoteSessionId: target.roomSessionId ?? this.knownRemoteSessions.get(key)?.roomSessionId ?? null,
            remoteConnGen: target.connGen ?? this.knownRemoteSessions.get(key)?.connGen ?? 0,
          });
        }
      }
    }
    this.emitDiagnosticsSnapshot();
  }

  public async syncOutgoingTrack(
    kind: 'audio' | 'video',
    track: MediaStreamTrack | null,
    stream: MediaStream | null,
  ): Promise<{ updatedPeers: number; errors: string[] }> {
    let updatedPeers = 0;
    const errors: string[] = [];

    for (const [targetKey, entry] of this.peers.entries()) {
      const pc = entry.pc;
      if (pc.connectionState === 'closed' || pc.signalingState === 'closed') continue;
      try {
        const transceiver = findTransceiverByKind(pc, kind);

        if (transceiver) {
          await transceiver.sender.replaceTrack(track);
          if (track && stream && typeof transceiver.sender.setStreams === 'function') {
            try {
              transceiver.sender.setStreams(stream);
            } catch {
              // Safari/older browsers may ignore setStreams when already bound
            }
          }
          if (track && (transceiver.direction === 'recvonly' || transceiver.direction === 'inactive')) {
            transceiver.direction = 'sendrecv';
          }
          this.attachEncodedSenderIfNeeded(transceiver.sender);
          updatedPeers += 1;
        } else if (track && stream) {
          const sender = pc.addTrack(track, stream);
          this.attachEncodedSenderIfNeeded(sender);
          updatedPeers += 1;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        entry.state.lastError = `syncOutgoingTrack(${kind}): ${msg}`;
        errors.push(`${targetKey}: ${msg}`);
      }
    }

    if (kind === 'video') {
      this.applyVideoBitrate(this.videoBitrateKbps);
    }
    this.emitDiagnosticsSnapshot();
    return { updatedPeers, errors };
  }

  public applyVideoBitrate(kbps: number): void {
    this.videoBitrateKbps = kbps;
    for (const entry of this.peers.values()) {
      for (const sender of entry.pc.getSenders()) {
        if (sender.track?.kind !== 'video') continue;
        try {
          const params = sender.getParameters();
          if (!params.encodings || params.encodings.length === 0) params.encodings = [{}];
          for (const enc of params.encodings) {
            enc.maxBitrate = Math.round(kbps * 1000);
          }
          void sender.setParameters(params).catch(() => {});
        } catch {
          // sender not negotiated yet
        }
      }
    }
  }

  public handleRemoteSignal(fromKey: string, signal: RoomRtcSignal): void {
    if (!fromKey || !this.myKey || fromKey === this.myKey) return;

    if (signal.toSessionId && this.localRoomSessionId && signal.toSessionId !== this.localRoomSessionId) {
      // Addressed to a previous local roomSessionId of ours.
      return;
    }

    if (signal.fromSessionId && this.isRemoteSessionInvalidated(fromKey, signal.fromSessionId)) {
      // Stale signal from an invalidated remote roomSessionId.
      return;
    }

    const dedupKey = `${fromKey}::${signal.fromSessionId ?? ''}`;
    if (signal.signalId && this.hasSeenInboundSignal(dedupKey, signal.signalId)) {
      return;
    }

    let existing = this.peers.get(fromKey);
    if (existing && signal.fromSessionId) {
      const known = this.knownRemoteSessions.get(fromKey);
      if (existing.state.remoteSessionId && existing.state.remoteSessionId !== signal.fromSessionId) {
        this.markRemoteSessionInvalidated(fromKey, existing.state.remoteSessionId);
        this.invalidatedSessionCount += 1;
        this.recordLifecycleEvent('old_peer_session_invalidated', {
          targetKey: fromKey,
          roomSessionId: existing.state.remoteSessionId,
          pcGen: existing.state.generation,
          detail: 'remote_session_id_changed_on_signal',
        });
        this.dropPeer(fromKey);
        existing = undefined;
      } else if (
        !existing.state.remoteSessionId &&
        known?.roomSessionId &&
        known.roomSessionId !== signal.fromSessionId &&
        existing.state.initialNegotiationComplete
      ) {
        this.markRemoteSessionInvalidated(fromKey, known.roomSessionId);
        this.invalidatedSessionCount += 1;
        this.dropPeer(fromKey);
        existing = undefined;
      }
    }

    if (existing && typeof signal.pcGen === 'number') {
      // Compare remote pcGen strictly against remotePcGen (NOT local state.generation, which increments locally
      // across rejoins while a newly rejoined remote client resets its local pcGen back to 1).
      if (existing.state.remotePcGen > 0 && signal.pcGen < existing.state.remotePcGen) {
        return;
      }
      if (
        signal.type === 'sdp' &&
        signal.description?.type === 'offer' &&
        (existing.pc.connectionState === 'failed' ||
          existing.pc.connectionState === 'closed' ||
          existing.pc.signalingState === 'closed' ||
          (existing.state.remotePcGen > 0 && signal.pcGen > existing.state.remotePcGen))
      ) {
        this.dropPeer(fromKey);
        existing = undefined;
      }
    } else if (
      existing &&
      signal.type === 'sdp' &&
      signal.description?.type === 'offer' &&
      (existing.pc.connectionState === 'failed' ||
        existing.pc.connectionState === 'closed' ||
        existing.pc.signalingState === 'closed')
    ) {
      this.dropPeer(fromKey);
      existing = undefined;
    }

    const knownSession = this.knownRemoteSessions.get(fromKey);
    const resolvedRemoteSessionId = signal.fromSessionId ?? knownSession?.roomSessionId ?? null;
    if (signal.fromSessionId && (!knownSession || knownSession.roomSessionId !== signal.fromSessionId)) {
      this.knownRemoteSessions.set(fromKey, {
        roomSessionId: signal.fromSessionId,
        connGen: knownSession?.connGen ?? 0,
      });
    }

    if (!existing && signal.type === 'candidate' && this.myKey < fromKey) {
      // Orphaned ICE candidate for an already-closed initiator PeerConnection.
      return;
    }

    const entry =
      existing ??
      this.createOrGetPeer(fromKey, {
        deferTransceivers: signal.type === 'sdp' && signal.description?.type === 'offer',
        remoteSessionId: resolvedRemoteSessionId,
        remoteConnGen: knownSession?.connGen ?? 0,
      });
    const { pc, state } = entry;

    if (signal.fromSessionId && !state.remoteSessionId) {
      state.remoteSessionId = signal.fromSessionId;
    }
    if (typeof signal.pcGen === 'number') {
      if (state.remotePcGen > 0 && signal.pcGen < state.remotePcGen) {
        return;
      }
      if (signal.pcGen > state.remotePcGen) {
        state.remotePcGen = signal.pcGen;
      }
    }

    state.chain = state.chain
      .then(async () => {
        if (this.peers.get(fromKey) !== entry || pc.signalingState === 'closed') return;

        if (signal.type === 'sdp' && signal.description) {
          if (entry.pendingTrackAttachPromises.length > 0) {
            await Promise.allSettled(entry.pendingTrackAttachPromises.splice(0));
          }

          const description = signal.description;
          const readyForOffer =
            !state.makingOffer &&
            (pc.signalingState === 'stable' || state.isSettingRemoteAnswerPending);
          const offerCollision = description.type === 'offer' && !readyForOffer;

          state.ignoreOffer = !state.polite && offerCollision;
          if (state.ignoreOffer) {
            return;
          }

          if (offerCollision && state.polite) {
            try {
              await pc.setLocalDescription({ type: 'rollback' });
            } catch {
              // Browsers with implicit rollback handle setRemoteDescription(offer) directly
            }
          }

          state.isSettingRemoteAnswerPending = description.type === 'answer';
          try {
            await pc.setRemoteDescription(description);
          } finally {
            state.isSettingRemoteAnswerPending = false;
          }

          await this.drainRemoteCandidates(entry);

          if (description.type === 'offer') {
            this.ensureOutgoingTracksOnTransceivers(entry);
            if (entry.pendingTrackAttachPromises.length > 0) {
              await Promise.allSettled(entry.pendingTrackAttachPromises.splice(0));
            }
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            if (pc.localDescription) {
              this.enqueueSignal(fromKey, state.generation, {
                type: 'sdp',
                description: pc.localDescription,
              });
            }
            state.initialNegotiationComplete = true;
            this.recordLifecycleEvent('sdp_negotiation_completed', {
              targetKey: fromKey,
              roomSessionId: state.remoteSessionId ?? undefined,
              pcGen: state.generation,
              detail: 'answer_sent',
            });
          } else if (description.type === 'answer') {
            state.initialNegotiationComplete = true;
            this.recordLifecycleEvent('sdp_negotiation_completed', {
              targetKey: fromKey,
              roomSessionId: state.remoteSessionId ?? undefined,
              pcGen: state.generation,
              detail: 'answer_applied',
            });
          }
          state.lastError = null;
          this.emitDiagnosticsSnapshot();
        } else if (signal.type === 'candidate') {
          if (signal.endOfCandidates || signal.candidate === null) {
            if (!pc.remoteDescription) {
              state.queuedRemoteCandidates.push({
                candidate: null,
                pcGen: signal.pcGen,
                fromSessionId: signal.fromSessionId,
              });
            } else {
              try {
                await pc.addIceCandidate(null);
              } catch {
                // End-of-candidates null marker is optional in some implementations
              }
            }
            return;
          }
          if (signal.candidate) {
            if (!pc.remoteDescription) {
              state.queuedRemoteCandidates.push({
                candidate: signal.candidate,
                pcGen: signal.pcGen,
                fromSessionId: signal.fromSessionId,
              });
            } else {
              try {
                await pc.addIceCandidate(signal.candidate);
              } catch (err) {
                if (!state.ignoreOffer) {
                  const msg = err instanceof Error ? err.message : String(err);
                  state.lastError = `ICE candidate rejected: ${msg}`;
                }
              }
            }
          }
        }
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        state.lastError = `Signaling error: ${msg}`;
        this.emitDiagnosticsSnapshot();
      });
  }

  public dropPeer(targetKey: string): void {
    const entry = this.peers.get(targetKey);
    if (entry) {
      if (entry.disconnectTimer) clearTimeout(entry.disconnectTimer);
      if (entry.recoveryTimer) clearTimeout(entry.recoveryTimer);
      if (entry.stableResetTimer) clearTimeout(entry.stableResetTimer);
      entry.pc.onicecandidate = null;
      entry.pc.oniceconnectionstatechange = null;
      entry.pc.onicegatheringstatechange = null;
      entry.pc.onicecandidateerror = null;
      entry.pc.onsignalingstatechange = null;
      entry.pc.onconnectionstatechange = null;
      entry.pc.onnegotiationneeded = null;
      entry.pc.ontrack = null;
      try {
        entry.pc.close();
      } catch {
        // already closed
      }
      for (const tr of entry.remoteTracks.values()) {
        tr.onmute = null;
        tr.onunmute = null;
        tr.onended = null;
      }
      entry.remoteTracks.clear();
      entry.state.queuedRemoteCandidates = [];
      this.peers.delete(targetKey);
      this.totalClosedPeerConnections += 1;
      this.recordLifecycleEvent('participant_cleanup_completed', {
        targetKey,
        roomSessionId: entry.state.remoteSessionId ?? undefined,
        pcGen: entry.state.generation,
        detail: 'peer_connection_closed',
      });
    }
    this.clearInboundDedupForPeer(targetKey);
    this.purgeSignalsForPeer(targetKey);
    this.callbacks.onRemoteStreamChange(targetKey, null);
  }

  public dropAllPeers(): void {
    for (const key of Array.from(this.peers.keys())) {
      this.dropPeer(key);
    }
    this.outboundQueue = [];
    this.pendingAck.clear();
  }

  public async collectDiagnostics(): Promise<WebRtcEngineDiagnostics> {
    const peersArray = Array.from(this.peers.entries());
    let downKbpsTotal = 0;
    let hasAnyDownBitrate = false;
    let rttSum = 0;
    let rttCount = 0;
    let maxLossPct: number | null = null;
    let speakingKey: string | null = null;
    let maxAudioLevel = 0;

    const peerSnapshots = await Promise.all(
      peersArray.map(async ([targetKey, entry]) => {
        const statsSummary = await this.collectPeerStats(entry);
        if (statsSummary) {
          if (statsSummary.audioInKbps !== null || statsSummary.videoInKbps !== null) {
            downKbpsTotal += (statsSummary.audioInKbps ?? 0) + (statsSummary.videoInKbps ?? 0);
            hasAnyDownBitrate = true;
          }
          if (statsSummary.rttMs !== null && statsSummary.rttMs >= 0) {
            rttSum += statsSummary.rttMs;
            rttCount += 1;
          }
          if (statsSummary.packetLossPct !== null) {
            maxLossPct = maxLossPct === null ? statsSummary.packetLossPct : Math.max(maxLossPct, statsSummary.packetLossPct);
          }
          if (
            statsSummary.audioLevel !== null &&
            statsSummary.audioLevel > 0.02 &&
            statsSummary.audioLevel > maxAudioLevel
          ) {
            maxAudioLevel = statsSummary.audioLevel;
            speakingKey = targetKey;
          }
        }
        return this.buildPeerDiagnosticsSnapshot(entry);
      }),
    );

    const activePeerConnectionCount = peerSnapshots.filter((p) => p.connectionState !== 'closed').length;

    const snapshot: WebRtcEngineDiagnostics = {
      myKey: this.myKey,
      localRoomSessionId: this.localRoomSessionId,
      wsConnected: this.wsOpen,
      outboundQueueLength: this.outboundQueue.length,
      pendingAckCount: this.pendingAck.size,
      peerCount: peerSnapshots.length,
      activePeerConnectionCount,
      totalCreatedPeerConnections: this.totalCreatedPeerConnections,
      totalClosedPeerConnections: this.totalClosedPeerConnections,
      invalidatedSessionCount: this.invalidatedSessionCount,
      reconnectionCount: this.reconnectionCount,
      totalDownKbps: hasAnyDownBitrate ? downKbpsTotal : null,
      avgRttMs: rttCount > 0 ? Math.round(rttSum / rttCount) : null,
      maxLossPct: maxLossPct !== null ? Math.round(maxLossPct * 10) / 10 : null,
      speakingKey,
      peers: peerSnapshots,
      lifecycleEvents: [...this.lifecycleEvents],
    };

    this.callbacks.onPeerDiagnosticsUpdated?.(snapshot);
    return snapshot;
  }

  public getDiagnosticsSnapshotSync(): WebRtcEngineDiagnostics {
    const peers = Array.from(this.peers.values()).map((entry) => this.buildPeerDiagnosticsSnapshot(entry));
    let downKbpsTotal = 0;
    let hasAnyDownBitrate = false;
    let rttSum = 0;
    let rttCount = 0;
    let maxLossPct: number | null = null;

    for (const p of peers) {
      if (!p.stats) continue;
      if (p.stats.audioInKbps !== null || p.stats.videoInKbps !== null) {
        downKbpsTotal += (p.stats.audioInKbps ?? 0) + (p.stats.videoInKbps ?? 0);
        hasAnyDownBitrate = true;
      }
      if (p.stats.rttMs !== null) {
        rttSum += p.stats.rttMs;
        rttCount += 1;
      }
      if (p.stats.packetLossPct !== null) {
        maxLossPct = maxLossPct === null ? p.stats.packetLossPct : Math.max(maxLossPct, p.stats.packetLossPct);
      }
    }

    const activePeerConnectionCount = peers.filter((p) => p.connectionState !== 'closed').length;

    return {
      myKey: this.myKey,
      localRoomSessionId: this.localRoomSessionId,
      wsConnected: this.wsOpen,
      outboundQueueLength: this.outboundQueue.length,
      pendingAckCount: this.pendingAck.size,
      peerCount: peers.length,
      activePeerConnectionCount,
      totalCreatedPeerConnections: this.totalCreatedPeerConnections,
      totalClosedPeerConnections: this.totalClosedPeerConnections,
      invalidatedSessionCount: this.invalidatedSessionCount,
      reconnectionCount: this.reconnectionCount,
      totalDownKbps: hasAnyDownBitrate ? downKbpsTotal : null,
      avgRttMs: rttCount > 0 ? Math.round(rttSum / rttCount) : null,
      maxLossPct: maxLossPct !== null ? Math.round(maxLossPct * 10) / 10 : null,
      speakingKey: null,
      peers,
      lifecycleEvents: [...this.lifecycleEvents],
    };
  }

  private ensureOutgoingTracksOnTransceivers(entry: ManagedPeerEntry): void {
    const { pc } = entry;
    const outgoingVideo =
      this.screenStream?.getVideoTracks().find((t) => t.readyState === 'live') ??
      this.localStream?.getVideoTracks().find((t) => t.readyState === 'live') ??
      null;
    const outgoingAudio =
      this.localStream?.getAudioTracks().find((t) => t.readyState === 'live') ?? null;

    for (const kind of ['audio', 'video'] as const) {
      const track = kind === 'audio' ? outgoingAudio : outgoingVideo;
      if (!track) continue;
      const transceiver = findTransceiverByKind(pc, kind);
      if (!transceiver) continue;
      if (transceiver.sender.track !== track) {
        const streamForKind =
          kind === 'video' && this.screenStream?.getVideoTracks().length
            ? this.screenStream
            : this.localStream;
        const p = transceiver.sender.replaceTrack(track).catch(() => {});
        entry.pendingTrackAttachPromises.push(p);
        if (streamForKind && typeof transceiver.sender.setStreams === 'function') {
          try {
            transceiver.sender.setStreams(streamForKind);
          } catch {
            // ignore
          }
        }
      }
      if (transceiver.direction === 'recvonly' || transceiver.direction === 'inactive') {
        transceiver.direction = 'sendrecv';
      }
      this.attachEncodedSenderIfNeeded(transceiver.sender);
    }
  }

  private attachEncodedSenderIfNeeded(sender: RTCRtpSender): void {
    if (!this.e2eeKey || !supportsEncodedMediaTransforms()) return;
    if (this.encodedAttachedSenders.has(sender)) return;
    this.encodedAttachedSenders.add(sender);
    attachEncodedSenderTransform(sender, this.e2eeKey);
  }

  private createOrGetPeer(
    targetKey: string,
    options?: { deferTransceivers?: boolean; remoteSessionId?: string | null; remoteConnGen?: number },
  ): ManagedPeerEntry {
    const existing = this.peers.get(targetKey);
    if (existing && existing.pc.connectionState !== 'closed' && existing.pc.signalingState !== 'closed') {
      if (options?.remoteSessionId && !existing.state.remoteSessionId) {
        existing.state.remoteSessionId = options.remoteSessionId;
      }
      if (options?.remoteConnGen && !existing.state.remoteConnGen) {
        existing.state.remoteConnGen = options.remoteConnGen;
      }
      return existing;
    }

    const generation = (this.generationCounters.get(targetKey) ?? 0) + 1;
    this.generationCounters.set(targetKey, generation);

    const useEncodedFrames = Boolean(this.e2eeKey && supportsEncodedMediaTransforms());
    const rtcConfig: RTCConfiguration & { encodedInsertableStreams?: boolean } = {
      iceServers: this.iceServers,
      ...(useEncodedFrames ? { encodedInsertableStreams: true } : {}),
    };
    const pc = this.createPc(rtcConfig);
    this.totalCreatedPeerConnections += 1;

    const shouldInitiate = Boolean(this.myKey && this.myKey < targetKey);
    const known = this.knownRemoteSessions.get(targetKey);
    const remoteSessionId = options?.remoteSessionId ?? known?.roomSessionId ?? null;
    const remoteConnGen = options?.remoteConnGen ?? known?.connGen ?? 0;

    const state: PeerNegotiationState = {
      generation,
      remoteSessionId,
      remoteConnGen,
      remotePcGen: 0,
      shouldInitiate,
      initialOfferStarted: false,
      initialNegotiationComplete: false,
      iceConnectedRecorded: false,
      makingOffer: false,
      ignoreOffer: false,
      isSettingRemoteAnswerPending: false,
      polite: !shouldInitiate,
      queuedRemoteCandidates: [],
      chain: Promise.resolve(),
      iceRestartAttempts: 0,
      recreateAttempts: existing ? existing.state.recreateAttempts : 0,
      recoveryExhausted: false,
      lastError: null,
      lastIceCandidateError: null,
      lastStatsSnapshot: null,
      latestStats: null,
    };

    const entry: ManagedPeerEntry = {
      targetKey,
      pc,
      state,
      remoteTracks: new Map(),
      pendingTrackAttachPromises: [],
      disconnectTimer: null,
      recoveryTimer: null,
      stableResetTimer: null,
    };
    this.peers.set(targetKey, entry);
    this.recordLifecycleEvent('peer_connection_created', {
      targetKey,
      roomSessionId: remoteSessionId ?? undefined,
      pcGen: generation,
      detail: shouldInitiate ? 'initiator' : 'responder',
    });

    // Attach all RTCPeerConnection event handlers BEFORE creating transceivers so no event is ever missed.
    let offerQueued = false;

    pc.onicecandidate = (ev) => {
      if (this.peers.get(targetKey) !== entry) return;
      if (ev.candidate) {
        const candidateInit =
          typeof ev.candidate.toJSON === 'function' ? ev.candidate.toJSON() : ev.candidate;
        this.enqueueSignal(targetKey, generation, {
          type: 'candidate',
          candidate: candidateInit,
        });
      } else {
        this.enqueueSignal(targetKey, generation, {
          type: 'candidate',
          candidate: null,
          endOfCandidates: true,
        });
      }
    };

    pc.onicegatheringstatechange = () => {
      if (this.peers.get(targetKey) !== entry) return;
      this.emitDiagnosticsSnapshot();
    };

    pc.onsignalingstatechange = () => {
      if (this.peers.get(targetKey) !== entry) return;
      this.emitDiagnosticsSnapshot();
    };

    pc.onicecandidateerror = (ev) => {
      if (this.peers.get(targetKey) !== entry) return;
      const e = ev as RTCPeerConnectionIceErrorEvent;
      state.lastIceCandidateError = `${e.errorCode || 'ICE_ERR'}: ${e.errorText || 'Candidate error'}`;
      this.emitDiagnosticsSnapshot();
    };

    pc.onnegotiationneeded = () => {
      if (this.peers.get(targetKey) !== entry || pc.signalingState === 'closed') return;
      if (!state.shouldInitiate && !state.initialNegotiationComplete) {
        // Deterministic ownership: non-initiating peer waits for the initial remote offer.
        return;
      }
      offerQueued = true;
      this.enqueueOfferNegotiation(entry, false);
    };

    pc.oniceconnectionstatechange = () => {
      if (this.peers.get(targetKey) !== entry) return;
      const iceState = pc.iceConnectionState;

      if (iceState === 'connected' || iceState === 'completed') {
        if (entry.disconnectTimer) {
          clearTimeout(entry.disconnectTimer);
          entry.disconnectTimer = null;
        }
        if (entry.recoveryTimer) {
          clearTimeout(entry.recoveryTimer);
          entry.recoveryTimer = null;
        }
        state.lastError = null;
        if (!state.iceConnectedRecorded) {
          state.iceConnectedRecorded = true;
          this.recordLifecycleEvent('ice_connected', {
            targetKey,
            roomSessionId: state.remoteSessionId ?? undefined,
            pcGen: state.generation,
            detail: iceState,
          });
        }
        this.scheduleStableReset(entry);
      } else if (iceState === 'disconnected') {
        if (!entry.disconnectTimer) {
          entry.disconnectTimer = setTimeout(() => {
            entry.disconnectTimer = null;
            if (this.peers.get(targetKey) !== entry) return;
            if (pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed') {
              this.triggerRecovery(entry, 'ice_disconnected_timeout');
            }
          }, DISCONNECTED_GRACE_MS);
        }
      } else if (iceState === 'failed') {
        if (entry.disconnectTimer) {
          clearTimeout(entry.disconnectTimer);
          entry.disconnectTimer = null;
        }
        this.triggerRecovery(entry, 'ice_failed');
      }
      this.emitDiagnosticsSnapshot();
    };

    pc.onconnectionstatechange = () => {
      if (this.peers.get(targetKey) !== entry) return;
      const connState = pc.connectionState;
      if (connState === 'connected') {
        state.lastError = null;
        if (!state.iceConnectedRecorded) {
          state.iceConnectedRecorded = true;
          this.recordLifecycleEvent('ice_connected', {
            targetKey,
            roomSessionId: state.remoteSessionId ?? undefined,
            pcGen: state.generation,
            detail: 'pc_connected',
          });
        }
        this.scheduleStableReset(entry);
      } else if (connState === 'failed') {
        this.triggerRecovery(entry, 'connection_failed');
      }
      this.emitDiagnosticsSnapshot();
    };

    pc.ontrack = (ev) => {
      if (this.peers.get(targetKey) !== entry) return;
      if (useEncodedFrames && this.e2eeKey && ev.receiver) {
        attachEncodedReceiverTransform(ev.receiver, this.e2eeKey);
      }

      const track = ev.track;
      const midKey = ev.transceiver?.mid ? `${track.kind}:${ev.transceiver.mid}` : track.kind;
      // Remove any ended or earlier track of the same kind from a superseded transceiver so freshStream stays current.
      for (const [existingTrackKey, existingTrack] of Array.from(entry.remoteTracks.entries())) {
        if (existingTrack.kind === track.kind && (existingTrack.readyState === 'ended' || existingTrackKey === midKey)) {
          entry.remoteTracks.delete(existingTrackKey);
        }
      }
      entry.remoteTracks.set(midKey, track);
      this.recordLifecycleEvent('remote_media_received', {
        targetKey,
        roomSessionId: state.remoteSessionId ?? undefined,
        pcGen: state.generation,
        detail: `${track.kind}:${track.readyState}`,
      });

      const notifyStreamUpdate = () => {
        if (this.peers.get(targetKey) !== entry) return;
        const liveTracks = Array.from(entry.remoteTracks.values()).filter(
          (tr) => tr.readyState !== 'ended',
        );
        const freshStream = this.createStream(liveTracks);
        this.callbacks.onRemoteStreamChange(targetKey, freshStream);
        this.emitDiagnosticsSnapshot();
      };

      track.onmute = () => notifyStreamUpdate();
      track.onunmute = () => notifyStreamUpdate();
      track.onended = () => {
        entry.remoteTracks.delete(midKey);
        notifyStreamUpdate();
      };

      notifyStreamUpdate();
    };

    const outgoingVideo =
      this.screenStream?.getVideoTracks().find((t) => t.readyState === 'live') ??
      this.localStream?.getVideoTracks().find((t) => t.readyState === 'live') ??
      null;
    const outgoingAudio =
      this.localStream?.getAudioTracks().find((t) => t.readyState === 'live') ?? null;

    // Only the initial offerer pre-creates transceivers before negotiation.
    // The responder creates transceivers via setRemoteDescription(offer) and attaches tracks in handleRemoteSignal
    // so remote m-lines are matched cleanly instead of creating orphaned extra transceivers.
    const createInitialTransceivers = shouldInitiate && !options?.deferTransceivers;
    if (createInitialTransceivers) {
      for (const kind of ['audio', 'video'] as const) {
        const streamForKind =
          kind === 'video' && this.screenStream?.getVideoTracks().length
            ? this.screenStream
            : this.localStream;
        const transceiver = pc.addTransceiver(kind, {
          direction: 'sendrecv',
          streams: streamForKind ? [streamForKind] : [],
        });
        const track = kind === 'audio' ? outgoingAudio : outgoingVideo;
        if (track) {
          const attachPromise = transceiver.sender.replaceTrack(track).catch(() => {});
          entry.pendingTrackAttachPromises.push(attachPromise);
          if (streamForKind && typeof transceiver.sender.setStreams === 'function') {
            try {
              transceiver.sender.setStreams(streamForKind);
            } catch {
              // ignore
            }
          }
        }
        if (useEncodedFrames && this.e2eeKey) {
          this.attachEncodedSenderIfNeeded(transceiver.sender);
        }
      }

      queueMicrotask(() => {
        if (this.peers.get(targetKey) !== entry || pc.signalingState === 'closed') return;
        if (!offerQueued && !state.initialOfferStarted && !state.makingOffer && pc.signalingState === 'stable') {
          this.enqueueOfferNegotiation(entry, false);
        }
      });
    }

    return entry;
  }

  private enqueueOfferNegotiation(entry: ManagedPeerEntry, iceRestart: boolean): void {
    const { targetKey, pc, state } = entry;
    state.chain = state.chain
      .then(async () => {
        if (this.peers.get(targetKey) !== entry || pc.signalingState === 'closed') return;
        if (!iceRestart && !state.shouldInitiate && !state.initialNegotiationComplete) return;
        if (pc.signalingState !== 'stable') return;

        if (entry.pendingTrackAttachPromises.length > 0) {
          await Promise.allSettled(entry.pendingTrackAttachPromises.splice(0));
        }

        try {
          state.makingOffer = true;
          if (state.shouldInitiate && !state.initialOfferStarted) {
            state.initialOfferStarted = true;
          }
          this.recordLifecycleEvent('sdp_negotiation_started', {
            targetKey,
            roomSessionId: state.remoteSessionId ?? undefined,
            pcGen: state.generation,
            detail: iceRestart ? 'ice_restart_offer' : 'offer',
          });
          if (iceRestart && typeof pc.restartIce === 'function') {
            pc.restartIce();
          }
          const offer = await pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
          if (pc.signalingState !== 'stable') return;
          await pc.setLocalDescription(offer);
          if (pc.localDescription) {
            this.enqueueSignal(targetKey, state.generation, {
              type: 'sdp',
              description: pc.localDescription,
            });
          }
          this.emitDiagnosticsSnapshot();
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          state.lastError = `Offer failed: ${msg}`;
          this.emitDiagnosticsSnapshot();
        } finally {
          state.makingOffer = false;
        }
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        state.lastError = `Negotiation chain failed: ${msg}`;
        this.emitDiagnosticsSnapshot();
      });
  }

  private async drainRemoteCandidates(entry: ManagedPeerEntry): Promise<void> {
    const { pc, state } = entry;
    const pending = state.queuedRemoteCandidates.splice(0);
    for (const item of pending) {
      if (item.fromSessionId && state.remoteSessionId && item.fromSessionId !== state.remoteSessionId) continue;
      if (typeof item.pcGen === 'number' && state.remotePcGen > 0 && item.pcGen < state.remotePcGen) continue;
      if (item.candidate === null) {
        try {
          await pc.addIceCandidate(null);
        } catch {
          // optional
        }
      } else {
        try {
          await pc.addIceCandidate(item.candidate);
        } catch (err) {
          if (!state.ignoreOffer) {
            const msg = err instanceof Error ? err.message : String(err);
            state.lastError = `Queued ICE candidate rejected: ${msg}`;
          }
        }
      }
    }
  }

  private scheduleStableReset(entry: ManagedPeerEntry): void {
    if (entry.stableResetTimer) clearTimeout(entry.stableResetTimer);
    entry.stableResetTimer = setTimeout(() => {
      entry.stableResetTimer = null;
      if (this.peers.get(entry.targetKey) !== entry) return;
      if (entry.pc.iceConnectionState === 'connected' || entry.pc.iceConnectionState === 'completed') {
        entry.state.iceRestartAttempts = 0;
        entry.state.recreateAttempts = 0;
        entry.state.recoveryExhausted = false;
      }
    }, 15_000);
  }

  private triggerRecovery(entry: ManagedPeerEntry, reason: string): void {
    const { targetKey, pc, state } = entry;
    if (this.peers.get(targetKey) !== entry || pc.connectionState === 'closed') return;
    if (entry.recoveryTimer || state.recoveryExhausted) return;

    if (entry.stableResetTimer) {
      clearTimeout(entry.stableResetTimer);
      entry.stableResetTimer = null;
    }

    if (state.iceRestartAttempts < MAX_ICE_RESTART_ATTEMPTS && pc.signalingState !== 'closed') {
      state.iceRestartAttempts += 1;
      const attempt = state.iceRestartAttempts;
      // Initiator restarts right away; responder waits 1500ms so initiator's restart offer takes precedence.
      const delayMs = state.shouldInitiate ? 350 * attempt : 1500 + 350 * attempt;
      state.lastError = `Attempting ICE restart (${attempt}/${MAX_ICE_RESTART_ATTEMPTS}) due to ${reason}`;
      entry.recoveryTimer = setTimeout(() => {
        entry.recoveryTimer = null;
        if (this.peers.get(targetKey) !== entry) return;
        if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') return;
        this.enqueueOfferNegotiation(entry, true);
      }, delayMs);
      return;
    }

    if (state.recreateAttempts < MAX_RECREATE_ATTEMPTS) {
      const nextAttempt = state.recreateAttempts + 1;
      const delayMs = Math.min(8000, 1500 * 2 ** (nextAttempt - 1));
      state.lastError = `Scheduling PeerConnection recovery (${nextAttempt}/${MAX_RECREATE_ATTEMPTS})`;
      entry.recoveryTimer = setTimeout(() => {
        entry.recoveryTimer = null;
        if (this.peers.get(targetKey) !== entry) return;
        void (async () => {
          try {
            const refreshed = await this.callbacks.onRefreshIceServers?.();
            if (refreshed && refreshed.length > 0) {
              this.setIceServers(refreshed);
            }
          } catch {
            // keep existing ICE servers
          }
          if (this.peers.get(targetKey) !== entry) return;
          this.dropPeer(targetKey);
          if (state.shouldInitiate && this.wsOpen) {
            const recreated = this.createOrGetPeer(targetKey);
            recreated.state.recreateAttempts = nextAttempt;
          } else {
            this.generationCounters.set(targetKey, this.generationCounters.get(targetKey) ?? 0);
          }
          this.emitDiagnosticsSnapshot();
        })();
      }, delayMs);
      return;
    }

    state.recoveryExhausted = true;
    state.lastError = `Connection recovery exhausted after ${MAX_RECREATE_ATTEMPTS} retries (${reason})`;
    this.callbacks.onRecoveryExhausted?.(targetKey);
    this.emitDiagnosticsSnapshot();
  }

  private enqueueSignal(targetKey: string, pcGen: number, signal: RoomRtcSignal): void {
    const signalId = `${pcGen}-${++this.signalSeq}-${Math.random().toString(36).slice(2, 8)}`;
    const peer = this.peers.get(targetKey);
    const toSessionId = peer?.state.remoteSessionId ?? this.knownRemoteSessions.get(targetKey)?.roomSessionId;
    const enriched: RoomRtcSignal = {
      ...signal,
      pcGen,
      signalId,
      ...(this.localRoomSessionId ? { fromSessionId: this.localRoomSessionId } : {}),
      ...(toSessionId ? { toSessionId } : {}),
    };
    const item: OutboundSignalEntry = {
      signalId,
      targetKey,
      pcGen,
      signal: enriched,
      createdAt: Date.now(),
    };

    if (this.wsOpen) {
      const sent = this.callbacks.sendWsSignal(targetKey, enriched, signalId);
      if (sent) {
        if (enriched.type === 'sdp') {
          this.trackPendingAck(item);
        }
        return;
      }
    }

    this.pushToOutboundQueue(item);
  }

  private trackPendingAck(item: OutboundSignalEntry): void {
    if (this.pendingAck.size >= MAX_PENDING_ACKS) {
      const oldestKey = this.pendingAck.keys().next().value;
      if (oldestKey) this.pendingAck.delete(oldestKey);
    }
    this.pendingAck.set(item.signalId, item);
  }

  private pushToOutboundQueue(item: OutboundSignalEntry): void {
    if (this.outboundQueue.length >= MAX_OUTBOUND_QUEUE) {
      // Never drop an SDP offer/answer if an older ICE candidate can be evicted instead.
      const candidateIdx = this.outboundQueue.findIndex((q) => q.signal.type === 'candidate');
      if (candidateIdx >= 0) {
        this.outboundQueue.splice(candidateIdx, 1);
      } else {
        this.outboundQueue.shift();
      }
    }
    this.outboundQueue.push(item);
  }

  private flushOutboundQueue(): void {
    if (!this.wsOpen) return;

    // Re-queue unacknowledged critical SDP messages from the active generation on reconnect.
    if (this.pendingAck.size > 0) {
      const pending = Array.from(this.pendingAck.values());
      this.pendingAck.clear();
      for (const item of pending) {
        const peer = this.peers.get(item.targetKey);
        if (peer && peer.state.generation === item.pcGen) {
          this.outboundQueue.unshift(item);
        }
      }
    }

    const items = this.outboundQueue.splice(0);
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      const peer = this.peers.get(item.targetKey);
      if (!peer || peer.state.generation !== item.pcGen || peer.pc.connectionState === 'closed') {
        // Stale signal belonging to a closed or replaced PeerConnection: discard safely.
        continue;
      }
      const sent = this.callbacks.sendWsSignal(item.targetKey, item.signal, item.signalId);
      if (!sent) {
        // WS dropped mid-flush; preserve remaining order.
        this.outboundQueue.unshift(...items.slice(i));
        break;
      }
      if (item.signal.type === 'sdp') {
        this.trackPendingAck(item);
      }
    }
  }

  private purgeSignalsForPeer(targetKey: string): void {
    this.outboundQueue = this.outboundQueue.filter((item) => item.targetKey !== targetKey);
    for (const [id, item] of this.pendingAck.entries()) {
      if (item.targetKey === targetKey) this.pendingAck.delete(id);
    }
  }

  private markRemoteSessionInvalidated(targetKey: string, roomSessionId: string): void {
    if (!roomSessionId) return;
    let list = this.invalidatedRemoteSessions.get(targetKey);
    if (!list) {
      list = [];
      this.invalidatedRemoteSessions.set(targetKey, list);
    }
    if (!list.includes(roomSessionId)) {
      list.push(roomSessionId);
      if (list.length > MAX_INVALIDATED_SESSIONS_PER_PEER) {
        list.shift();
      }
    }
  }

  private isRemoteSessionInvalidated(targetKey: string, roomSessionId: string): boolean {
    const list = this.invalidatedRemoteSessions.get(targetKey);
    return Boolean(list && list.includes(roomSessionId));
  }

  private clearInboundDedupForPeer(fromKey: string): void {
    const prefix = `${fromKey}::`;
    for (const key of Array.from(this.seenInboundSignals.keys())) {
      if (key === fromKey || key.startsWith(prefix)) {
        this.seenInboundSignals.delete(key);
      }
    }
  }

  private hasSeenInboundSignal(dedupKey: string, signalId: string): boolean {
    let list = this.seenInboundSignals.get(dedupKey);
    if (!list) {
      list = [];
      this.seenInboundSignals.set(dedupKey, list);
    }
    if (list.includes(signalId)) return true;
    list.push(signalId);
    if (list.length > MAX_SEEN_SIGNALS_PER_PEER) {
      list.shift();
    }
    return false;
  }

  private async collectPeerStats(entry: ManagedPeerEntry): Promise<PeerRtpStatsSummary | null> {
    if (entry.pc.connectionState === 'closed' || typeof entry.pc.getStats !== 'function') {
      return null;
    }
    try {
      const reportMap = await entry.pc.getStats();

      let hasInboundAudioReport = false;
      let audioInPackets = 0;
      let audioInPacketsLost = 0;
      let audioInBytes = 0;
      let audioLevel: number | null = null;

      let hasInboundVideoReport = false;
      let videoInPackets = 0;
      let videoInPacketsLost = 0;
      let videoInBytes = 0;
      let videoFramesDecoded = 0;
      let videoWidth = 0;
      let videoHeight = 0;

      let hasOutboundAudioReport = false;
      let audioOutPackets = 0;
      let audioOutBytes = 0;

      let hasOutboundVideoReport = false;
      let videoOutPackets = 0;
      let videoOutBytes = 0;
      let videoFramesEncoded = 0;

      let transportSelectedPairId = '';
      const candidatePairs = new Map<string, Record<string, unknown>>();
      const candidates = new Map<string, { candidateType: string; protocol: string; networkType: string | null }>();

      reportMap.forEach((rawReport) => {
        const r = rawReport as unknown as Record<string, unknown>;
        const id = String(rawReport.id || r['id'] || '');
        const type = String(rawReport.type || r['type'] || '');

        if (type === 'transport') {
          if (typeof r['selectedCandidatePairId'] === 'string' && r['selectedCandidatePairId']) {
            transportSelectedPairId = r['selectedCandidatePairId'];
          }
        } else if (type === 'local-candidate' || type === 'remote-candidate') {
          if (id) {
            candidates.set(id, {
              candidateType: String(r['candidateType'] || 'unknown'),
              protocol: String(r['protocol'] || 'unknown'),
              networkType: typeof r['networkType'] === 'string' ? r['networkType'] : null,
            });
          }
        } else if (type === 'candidate-pair') {
          if (id) {
            candidatePairs.set(id, r);
          }
        } else if (type === 'inbound-rtp') {
          const kind = String(r['kind'] || r['mediaType'] || '');
          if (kind === 'audio') {
            hasInboundAudioReport = true;
            audioInPackets += Number(r['packetsReceived'] || 0);
            audioInPacketsLost += Number(r['packetsLost'] || 0);
            audioInBytes += Number(r['bytesReceived'] || 0);
            if (typeof r['audioLevel'] === 'number' && Number.isFinite(r['audioLevel'])) {
              audioLevel = Math.max(audioLevel ?? 0, Number(r['audioLevel']));
            }
          } else if (kind === 'video') {
            hasInboundVideoReport = true;
            videoInPackets += Number(r['packetsReceived'] || 0);
            videoInPacketsLost += Number(r['packetsLost'] || 0);
            videoInBytes += Number(r['bytesReceived'] || 0);
            videoFramesDecoded += Number(r['framesDecoded'] || 0);
            videoWidth = Math.max(videoWidth, Number(r['frameWidth'] || 0));
            videoHeight = Math.max(videoHeight, Number(r['frameHeight'] || 0));
          }
        } else if (type === 'outbound-rtp') {
          const kind = String(r['kind'] || r['mediaType'] || '');
          if (kind === 'audio') {
            hasOutboundAudioReport = true;
            audioOutPackets += Number(r['packetsSent'] || 0);
            audioOutBytes += Number(r['bytesSent'] || 0);
          } else if (kind === 'video') {
            hasOutboundVideoReport = true;
            videoOutPackets += Number(r['packetsSent'] || 0);
            videoOutBytes += Number(r['bytesSent'] || 0);
            videoFramesEncoded += Number(r['framesEncoded'] || 0);
          }
        }
      });

      // Resolve selected candidate pair using WebRTC stats priority:
      // 1) transport.selectedCandidatePairId
      // 2) candidate-pair with selected === true
      // 3) candidate-pair with nominated === true && state === 'succeeded'
      let selectedPairId: string | null = null;
      let selectedPair: Record<string, unknown> | null = null;
      if (transportSelectedPairId && candidatePairs.has(transportSelectedPairId)) {
        selectedPairId = transportSelectedPairId;
        selectedPair = candidatePairs.get(transportSelectedPairId) ?? null;
      } else {
        for (const [id, pair] of candidatePairs.entries()) {
          if (pair['selected'] === true) {
            selectedPairId = id;
            selectedPair = pair;
            break;
          }
        }
        if (!selectedPair) {
          for (const [id, pair] of candidatePairs.entries()) {
            if (pair['nominated'] === true && pair['state'] === 'succeeded') {
              selectedPairId = id;
              selectedPair = pair;
              break;
            }
          }
        }
      }

      let rttMs: number | null = null;
      let localCandidateType: CandidateType | null = null;
      let remoteCandidateType: CandidateType | null = null;
      let transportProtocol: string | null = null;
      let usingTurnRelay: boolean | null = null;
      let selectedCandidatePair: SelectedCandidatePairDiagnostics | null = null;

      if (selectedPair) {
        const localCand = candidates.get(String(selectedPair['localCandidateId'] || ''));
        const remoteCand = candidates.get(String(selectedPair['remoteCandidateId'] || ''));
        if (localCand) {
          localCandidateType = normalizeCandidateType(localCand.candidateType);
          transportProtocol = localCand.protocol !== 'unknown' ? localCand.protocol : null;
        }
        if (remoteCand) {
          remoteCandidateType = normalizeCandidateType(remoteCand.candidateType);
        }
        if (localCandidateType !== null || remoteCandidateType !== null) {
          usingTurnRelay = localCandidateType === 'relay' || remoteCandidateType === 'relay';
        }
        if (
          typeof selectedPair['currentRoundTripTime'] === 'number' &&
          Number.isFinite(selectedPair['currentRoundTripTime'])
        ) {
          rttMs = Math.round(Number(selectedPair['currentRoundTripTime']) * 1000);
        }
        selectedCandidatePair = {
          available: true,
          id: selectedPairId,
          state: typeof selectedPair['state'] === 'string' ? selectedPair['state'] : null,
          nominated: typeof selectedPair['nominated'] === 'boolean' ? selectedPair['nominated'] : null,
          selected: typeof selectedPair['selected'] === 'boolean' ? selectedPair['selected'] : null,
          protocol: transportProtocol,
          localCandidateType,
          remoteCandidateType,
          localNetworkType: localCand?.networkType ?? null,
          usingTurnRelay,
        };
      }

      const now = Date.now();
      const prev = entry.state.lastStatsSnapshot;
      const dtMs = prev && now > prev.at ? now - prev.at : 0;
      const computeKbps = (hasReport: boolean, curBytes: number, oldBytes: number | null): number | null => {
        if (!hasReport || oldBytes === null || dtMs <= 0) return null;
        return Math.max(0, Math.round(((curBytes - oldBytes) * 8) / dtMs));
      };

      const totalRx = (hasInboundAudioReport ? audioInPackets : 0) + (hasInboundVideoReport ? videoInPackets : 0);
      const totalLost =
        (hasInboundAudioReport ? audioInPacketsLost : 0) + (hasInboundVideoReport ? videoInPacketsLost : 0);
      const packetLossPct =
        (hasInboundAudioReport || hasInboundVideoReport) && totalRx + totalLost > 0
          ? Math.round((Math.max(0, totalLost) / (totalRx + Math.max(0, totalLost))) * 1000) / 10
          : null;

      const summary: PeerRtpStatsSummary = {
        collectedAt: new Date(now).toISOString(),
        hasInboundAudioReport,
        audioInPackets: hasInboundAudioReport ? audioInPackets : null,
        audioInPacketsLost: hasInboundAudioReport ? audioInPacketsLost : null,
        audioInBytes: hasInboundAudioReport ? audioInBytes : null,
        audioInKbps: computeKbps(hasInboundAudioReport, audioInBytes, prev?.audioInBytes ?? null),
        audioLevel,
        hasInboundVideoReport,
        videoInPackets: hasInboundVideoReport ? videoInPackets : null,
        videoInPacketsLost: hasInboundVideoReport ? videoInPacketsLost : null,
        videoInBytes: hasInboundVideoReport ? videoInBytes : null,
        videoInKbps: computeKbps(hasInboundVideoReport, videoInBytes, prev?.videoInBytes ?? null),
        videoFramesDecoded: hasInboundVideoReport ? videoFramesDecoded : null,
        videoResolution: hasInboundVideoReport && videoWidth > 0 && videoHeight > 0 ? `${videoWidth}x${videoHeight}` : null,
        hasOutboundAudioReport,
        audioOutPackets: hasOutboundAudioReport ? audioOutPackets : null,
        audioOutBytes: hasOutboundAudioReport ? audioOutBytes : null,
        audioOutKbps: computeKbps(hasOutboundAudioReport, audioOutBytes, prev?.audioOutBytes ?? null),
        hasOutboundVideoReport,
        videoOutPackets: hasOutboundVideoReport ? videoOutPackets : null,
        videoOutBytes: hasOutboundVideoReport ? videoOutBytes : null,
        videoOutKbps: computeKbps(hasOutboundVideoReport, videoOutBytes, prev?.videoOutBytes ?? null),
        videoFramesEncoded: hasOutboundVideoReport ? videoFramesEncoded : null,
        rttMs,
        packetLossPct,
        selectedCandidatePair,
        localCandidateType,
        remoteCandidateType,
        transportProtocol,
        usingTurnRelay,
      };

      entry.state.lastStatsSnapshot = {
        at: now,
        audioInBytes: hasInboundAudioReport ? audioInBytes : null,
        videoInBytes: hasInboundVideoReport ? videoInBytes : null,
        audioOutBytes: hasOutboundAudioReport ? audioOutBytes : null,
        videoOutBytes: hasOutboundVideoReport ? videoOutBytes : null,
      };
      entry.state.latestStats = summary;
      return summary;
    } catch {
      return entry.state.latestStats;
    }
  }

  private buildPeerDiagnosticsSnapshot(entry: ManagedPeerEntry): PeerDiagnosticsSnapshot {
    const { pc, state, targetKey, remoteTracks } = entry;
    const tracks = Array.from(remoteTracks.values());
    const audioTransceiver = findTransceiverByKind(pc, 'audio');
    const videoTransceiver = findTransceiverByKind(pc, 'video');
    const audioTrack = tracks.find((t) => t.kind === 'audio') ?? audioTransceiver?.receiver?.track;
    const videoTrack = tracks.find((t) => t.kind === 'video') ?? videoTransceiver?.receiver?.track;
    const remoteAudioTrack = inspectTrackState(audioTrack);
    const remoteVideoTrack = inspectTrackState(videoTrack);

    const warnings: string[] = [];
    if (pc.iceConnectionState === 'failed' || pc.connectionState === 'failed') {
      warnings.push('ICE/Peer connection failed; TURN relay or network recovery needed.');
    }
    if (
      (pc.connectionState === 'connected' || pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') &&
      state.latestStats &&
      (state.latestStats.audioInPackets === 0 || !state.latestStats.hasInboundAudioReport) &&
      remoteAudioTrack.hasTrack
    ) {
      warnings.push('Remote audio track exists, but 0 inbound RTP audio packets were received.');
    }
    if (remoteAudioTrack.hasTrack && remoteAudioTrack.muted) {
      warnings.push('Remote audio track is currently muted (no incoming RTP frames or sender muted).');
    }
    if (state.lastIceCandidateError) {
      warnings.push(state.lastIceCandidateError);
    }

    return {
      targetKey,
      participantId: toPrivacySafePeerId(targetKey),
      generation: state.generation,
      remoteRoomSessionId: state.remoteSessionId,
      remotePcGen: state.remotePcGen,
      role: state.shouldInitiate ? 'initiator' : 'responder',
      polite: state.polite,
      signalingState: pc.signalingState ?? 'closed',
      iceGatheringState: pc.iceGatheringState ?? 'unavailable',
      iceConnectionState: pc.iceConnectionState ?? 'closed',
      connectionState: pc.connectionState ?? 'closed',
      localDescription: inspectDescriptionState(pc.localDescription),
      remoteDescription: inspectDescriptionState(pc.remoteDescription),
      audioSender: inspectTransceiverEndpoint(audioTransceiver, 'sender'),
      videoSender: inspectTransceiverEndpoint(videoTransceiver, 'sender'),
      audioReceiver: inspectTransceiverEndpoint(audioTransceiver, 'receiver'),
      videoReceiver: inspectTransceiverEndpoint(videoTransceiver, 'receiver'),
      initialOfferStarted: state.initialOfferStarted,
      initialNegotiationComplete: state.initialNegotiationComplete,
      makingOffer: state.makingOffer,
      queuedRemoteCandidatesCount: state.queuedRemoteCandidates.length,
      iceRestartAttempts: state.iceRestartAttempts,
      recreateAttempts: state.recreateAttempts,
      recoveryExhausted: state.recoveryExhausted,
      lastError: state.lastError,
      lastIceCandidateError: state.lastIceCandidateError,
      remoteAudioTrack,
      remoteVideoTrack,
      stats: state.latestStats,
      warnings,
    };
  }

  private emitDiagnosticsSnapshot(): void {
    if (!this.callbacks.onPeerDiagnosticsUpdated) return;
    this.callbacks.onPeerDiagnosticsUpdated(this.getDiagnosticsSnapshotSync());
  }
}

function normalizeCandidateType(raw: string): CandidateType {
  if (raw === 'host' || raw === 'srflx' || raw === 'prflx' || raw === 'relay') return raw;
  return 'unknown';
}

export interface MediaCaptureErrorDetail {
  code: string;
  userMessageFa: string;
  userMessageEn: string;
}

export function classifyMediaError(err: unknown, target: 'audio' | 'video' | 'both' = 'both'): MediaCaptureErrorDetail {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return {
      code: 'INSECURE_CONTEXT',
      userMessageFa: 'دسترسی به دوربین و میکروفون نیازمند اتصال امن HTTPS است.',
      userMessageEn: 'Camera and microphone access requires a secure HTTPS context.',
    };
  }
  const name = err instanceof Error ? err.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return {
      code: 'NotAllowedError',
      userMessageFa:
        target === 'audio'
          ? 'دسترسی میکروفون مسدود است. مجوز مرورگر را فعال کنید.'
          : 'دسترسی دوربین یا میکروفون مسدود است. می‌توانید بدون تصویر وارد شوید یا مجوز مرورگر را باز کنید.',
      userMessageEn:
        target === 'audio'
          ? 'Microphone permission was denied. Enable browser mic access to speak.'
          : 'Camera or microphone permission was denied. You can still join or allow access in browser settings.',
    };
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      code: 'NotFoundError',
      userMessageFa:
        target === 'audio'
          ? 'هیچ میکروفونی شناسایی نشد.'
          : target === 'video'
            ? 'هیچ دوربینی شناسایی نشد؛ حالت صدا فعال است.'
            : 'دوربین یا میکروفونی شناسایی نشد؛ در حالت شنونده متصل می‌شوید.',
      userMessageEn:
        target === 'audio'
          ? 'No microphone device was detected.'
          : target === 'video'
            ? 'No camera was found; audio-only remains available.'
            : 'No active camera or microphone detected; joining in listener mode.',
    };
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return {
      code: 'NotReadableError',
      userMessageFa: 'دوربین یا میکروفون توسط برنامه دیگری در حال استفاده است.',
      userMessageEn: 'Camera or microphone is currently busy or locked by another application.',
    };
  }
  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
    return {
      code: 'OverconstrainedError',
      userMessageFa: 'دستگاه انتخاب‌شده با کیفیت فعلی سازگار نیست؛ دستگاه پیش‌فرض بررسی می‌شود.',
      userMessageEn: 'Selected media device does not satisfy constraints; falling back to default.',
    };
  }
  if (name === 'SecurityError') {
    return {
      code: 'SecurityError',
      userMessageFa: 'محدودیت امنیتی مرورگر مانع دسترسی به رسانه شد.',
      userMessageEn: 'Browser security policy blocked media device capture.',
    };
  }
  return {
    code: name || 'MEDIA_ERROR',
    userMessageFa: 'عدم دسترسی به دوربین یا میکروفون؛ امکان ادامه جلسه وجود دارد.',
    userMessageEn: 'Unable to access media devices; you can still continue in the session.',
  };
}
