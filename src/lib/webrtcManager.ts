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
}

export interface PeerTrackDiagnostics {
  hasTrack: boolean;
  readyState: 'live' | 'ended' | 'none';
  muted: boolean;
  enabled: boolean;
}

export interface PeerRtpStatsSummary {
  collectedAt: string;
  audioInPackets: number;
  audioInPacketsLost: number;
  audioInKbps: number;
  audioLevel: number;
  videoInPackets: number;
  videoInPacketsLost: number;
  videoInKbps: number;
  videoFramesDecoded: number;
  videoResolution: string | null;
  audioOutPackets: number;
  audioOutKbps: number;
  videoOutPackets: number;
  videoOutKbps: number;
  rttMs: number;
  packetLossPct: number;
  localCandidateType: 'host' | 'srflx' | 'prflx' | 'relay' | 'unknown';
  remoteCandidateType: 'host' | 'srflx' | 'prflx' | 'relay' | 'unknown';
  transportProtocol: string;
  usingTurnRelay: boolean;
}

export interface PeerDiagnosticsSnapshot {
  targetKey: string;
  generation: number;
  role: 'initiator' | 'responder';
  polite: boolean;
  signalingState: RTCSignalingState | 'closed';
  iceGatheringState: RTCIceGatheringState | 'unknown';
  iceConnectionState: RTCIceConnectionState | 'closed';
  connectionState: RTCPeerConnectionState | 'closed';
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
  wsConnected: boolean;
  outboundQueueLength: number;
  pendingAckCount: number;
  peerCount: number;
  totalDownKbps: number;
  avgRttMs: number;
  maxLossPct: number;
  speakingKey: string | null;
  peers: PeerDiagnosticsSnapshot[];
}

export interface PeerParticipantTarget {
  participantKey: string;
  breakoutRoomId: string | null;
  status: string;
  isOnline?: boolean;
}

interface PeerNegotiationState {
  generation: number;
  shouldInitiate: boolean;
  initialOfferStarted: boolean;
  initialNegotiationComplete: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  isSettingRemoteAnswerPending: boolean;
  polite: boolean;
  queuedRemoteCandidates: Array<{ candidate: RTCIceCandidateInit | null; pcGen?: number }>;
  chain: Promise<void>;
  iceRestartAttempts: number;
  recreateAttempts: number;
  recoveryExhausted: boolean;
  lastError: string | null;
  lastIceCandidateError: string | null;
  lastStatsSnapshot: {
    at: number;
    audioInBytes: number;
    videoInBytes: number;
    audioOutBytes: number;
    videoOutBytes: number;
  } | null;
  latestStats: PeerRtpStatsSummary | null;
}

interface ManagedPeerEntry {
  targetKey: string;
  pc: RTCPeerConnection;
  state: PeerNegotiationState;
  remoteTracks: Map<string, MediaStreamTrack>;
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

export class WebRtcRoomEngine {
  private readonly callbacks: WebRtcEngineCallbacks;
  private readonly createPc: PeerConnectionFactory;
  private readonly createStream: (tracks?: MediaStreamTrack[]) => MediaStream;

  private myKey = '';
  private myBreakoutRoomId: string | null = null;
  private wsOpen = false;
  private iceServers: RTCIceServer[] = [];
  private e2eeKey: CryptoKey | null = null;
  private localStream: MediaStream | null = null;
  private screenStream: MediaStream | null = null;

  private peers = new Map<string, ManagedPeerEntry>();
  private generationCounters = new Map<string, number>();
  private outboundQueue: OutboundSignalEntry[] = [];
  private pendingAck = new Map<string, OutboundSignalEntry>();
  private seenInboundSignals = new Map<string, string[]>();
  private signalSeq = 0;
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
      if (reason === 'breakout_mismatch') {
        this.dropPeer(targetKey);
      }
    }
    this.emitDiagnosticsSnapshot();
  }

  public handlePeerLeft(targetKey: string): void {
    if (!targetKey) return;
    this.dropPeer(targetKey);
    this.emitDiagnosticsSnapshot();
  }

  public handlePeerJoined(targetKey: string): void {
    if (!targetKey || !this.myKey || targetKey === this.myKey) return;
    const existing = this.peers.get(targetKey);
    if (existing) {
      // Peer refreshed tab/rejoined cleanly; drop old PC so fresh negotiation proceeds without stale ICE state.
      this.dropPeer(targetKey);
    }
  }

  public syncPeers(targets: PeerParticipantTarget[], ready: boolean): void {
    if (!ready || !this.myKey || !this.wsOpen) return;

    const validOnlineKeys = new Set<string>();
    for (const target of targets) {
      if (
        target.status === 'joined' &&
        target.isOnline &&
        target.participantKey &&
        target.participantKey !== this.myKey &&
        (target.breakoutRoomId ?? null) === (this.myBreakoutRoomId ?? null)
      ) {
        validOnlineKeys.add(target.participantKey);
      }
    }

    for (const existingKey of Array.from(this.peers.keys())) {
      if (!validOnlineKeys.has(existingKey)) {
        this.dropPeer(existingKey);
      }
    }

    for (const key of validOnlineKeys) {
      // Deterministic initial offer ownership: strictly smaller key initiates.
      if (this.myKey < key) {
        const existing = this.peers.get(key);
        if (!existing || existing.pc.connectionState === 'closed') {
          this.createOrGetPeer(key);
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
        const transceiver = pc.getTransceivers().find((t) => {
          const senderKind = t.sender?.track?.kind;
          const receiverKind = t.receiver?.track?.kind;
          return senderKind === kind || receiverKind === kind;
        });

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
          updatedPeers += 1;
        } else if (track && stream) {
          pc.addTrack(track, stream);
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

    if (signal.signalId && this.hasSeenInboundSignal(fromKey, signal.signalId)) {
      return;
    }

    let existing = this.peers.get(fromKey);
    if (
      existing &&
      signal.type === 'sdp' &&
      signal.description?.type === 'offer' &&
      (existing.pc.connectionState === 'failed' ||
        existing.pc.connectionState === 'closed' ||
        existing.pc.signalingState === 'closed' ||
        (typeof signal.pcGen === 'number' && signal.pcGen > existing.state.generation))
    ) {
      this.dropPeer(fromKey);
      existing = undefined;
    }

    const entry = existing ?? this.createOrGetPeer(fromKey);
    const { pc, state } = entry;

    if (typeof signal.pcGen === 'number' && signal.pcGen < state.generation) {
      // Stale signal from an earlier closed PeerConnection generation.
      return;
    }

    state.chain = state.chain
      .then(async () => {
        if (this.peers.get(fromKey) !== entry || pc.signalingState === 'closed') return;

        if (signal.type === 'sdp' && signal.description) {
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
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            if (pc.localDescription) {
              this.enqueueSignal(fromKey, state.generation, {
                type: 'sdp',
                description: pc.localDescription,
              });
            }
            state.initialNegotiationComplete = true;
          } else if (description.type === 'answer') {
            state.initialNegotiationComplete = true;
          }
          state.lastError = null;
        } else if (signal.type === 'candidate') {
          if (signal.endOfCandidates || signal.candidate === null) {
            if (!pc.remoteDescription) {
              state.queuedRemoteCandidates.push({ candidate: null, pcGen: signal.pcGen });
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
              state.queuedRemoteCandidates.push({ candidate: signal.candidate, pcGen: signal.pcGen });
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
      entry.pc.onconnectionstatechange = null;
      entry.pc.onnegotiationneeded = null;
      entry.pc.ontrack = null;
      try {
        entry.pc.close();
      } catch {
        // already closed
      }
      entry.remoteTracks.clear();
      this.peers.delete(targetKey);
    }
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
    let totalDownKbps = 0;
    let rttSum = 0;
    let rttCount = 0;
    let maxLossPct = 0;
    let speakingKey: string | null = null;
    let maxAudioLevel = 0;

    const peerSnapshots = await Promise.all(
      peersArray.map(async ([targetKey, entry]) => {
        const statsSummary = await this.collectPeerStats(entry);
        if (statsSummary) {
          totalDownKbps += statsSummary.audioInKbps + statsSummary.videoInKbps;
          if (statsSummary.rttMs > 0) {
            rttSum += statsSummary.rttMs;
            rttCount += 1;
          }
          if (statsSummary.packetLossPct > maxLossPct) {
            maxLossPct = statsSummary.packetLossPct;
          }
          if (statsSummary.audioLevel > 0.02 && statsSummary.audioLevel > maxAudioLevel) {
            maxAudioLevel = statsSummary.audioLevel;
            speakingKey = targetKey;
          }
        }
        return this.buildPeerDiagnosticsSnapshot(entry);
      }),
    );

    const snapshot: WebRtcEngineDiagnostics = {
      myKey: this.myKey,
      wsConnected: this.wsOpen,
      outboundQueueLength: this.outboundQueue.length,
      pendingAckCount: this.pendingAck.size,
      peerCount: peerSnapshots.length,
      totalDownKbps,
      avgRttMs: rttCount > 0 ? Math.round(rttSum / rttCount) : 0,
      maxLossPct: Math.round(maxLossPct * 10) / 10,
      speakingKey,
      peers: peerSnapshots,
    };

    this.callbacks.onPeerDiagnosticsUpdated?.(snapshot);
    return snapshot;
  }

  public getDiagnosticsSnapshotSync(): WebRtcEngineDiagnostics {
    const peers = Array.from(this.peers.values()).map((entry) => this.buildPeerDiagnosticsSnapshot(entry));
    return {
      myKey: this.myKey,
      wsConnected: this.wsOpen,
      outboundQueueLength: this.outboundQueue.length,
      pendingAckCount: this.pendingAck.size,
      peerCount: peers.length,
      totalDownKbps: peers.reduce(
        (acc, p) => acc + (p.stats ? p.stats.audioInKbps + p.stats.videoInKbps : 0),
        0,
      ),
      avgRttMs: 0,
      maxLossPct: 0,
      speakingKey: null,
      peers,
    };
  }

  private createOrGetPeer(targetKey: string): ManagedPeerEntry {
    const existing = this.peers.get(targetKey);
    if (existing && existing.pc.connectionState !== 'closed' && existing.pc.signalingState !== 'closed') {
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

    const shouldInitiate = Boolean(this.myKey && this.myKey < targetKey);
    const state: PeerNegotiationState = {
      generation,
      shouldInitiate,
      initialOfferStarted: false,
      initialNegotiationComplete: false,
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
      disconnectTimer: null,
      recoveryTimer: null,
      stableResetTimer: null,
    };
    this.peers.set(targetKey, entry);

    const outgoingVideo =
      this.screenStream?.getVideoTracks().find((t) => t.readyState === 'live') ??
      this.localStream?.getVideoTracks().find((t) => t.readyState === 'live') ??
      null;
    const outgoingAudio =
      this.localStream?.getAudioTracks().find((t) => t.readyState === 'live') ?? null;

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
        void transceiver.sender.replaceTrack(track).catch(() => {});
        if (streamForKind && typeof transceiver.sender.setStreams === 'function') {
          try {
            transceiver.sender.setStreams(streamForKind);
          } catch {
            // ignore
          }
        }
      }
      if (useEncodedFrames && this.e2eeKey) {
        attachEncodedSenderTransform(transceiver.sender, this.e2eeKey);
      }
    }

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

    pc.onicecandidateerror = (ev) => {
      if (this.peers.get(targetKey) !== entry) return;
      const e = ev as RTCPeerConnectionIceErrorEvent;
      state.lastIceCandidateError = `${e.errorCode || 'ICE_ERR'}: ${e.errorText || 'Candidate error'}`;
    };

    pc.onnegotiationneeded = () => {
      if (this.peers.get(targetKey) !== entry || pc.signalingState === 'closed') return;
      if (!state.shouldInitiate && !state.initialNegotiationComplete) {
        // Deterministic ownership: non-initiating peer waits for the initial remote offer.
        return;
      }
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
    };

    pc.onconnectionstatechange = () => {
      if (this.peers.get(targetKey) !== entry) return;
      const connState = pc.connectionState;
      if (connState === 'connected') {
        state.lastError = null;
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
      entry.remoteTracks.set(track.id || track.kind, track);

      const notifyStreamUpdate = () => {
        if (this.peers.get(targetKey) !== entry) return;
        const liveTracks = Array.from(entry.remoteTracks.values()).filter(
          (tr) => tr.readyState !== 'ended',
        );
        const freshStream = this.createStream(liveTracks);
        this.callbacks.onRemoteStreamChange(targetKey, freshStream);
      };

      track.onmute = () => notifyStreamUpdate();
      track.onunmute = () => notifyStreamUpdate();
      track.onended = () => {
        entry.remoteTracks.delete(track.id || track.kind);
        notifyStreamUpdate();
      };

      notifyStreamUpdate();
    };

    return entry;
  }

  private enqueueOfferNegotiation(entry: ManagedPeerEntry, iceRestart: boolean): void {
    const { targetKey, pc, state } = entry;
    state.chain = state.chain
      .then(async () => {
        if (this.peers.get(targetKey) !== entry || pc.signalingState === 'closed') return;
        if (!iceRestart && !state.shouldInitiate && !state.initialNegotiationComplete) return;
        if (pc.signalingState !== 'stable') return;

        try {
          state.makingOffer = true;
          if (state.shouldInitiate && !state.initialOfferStarted) {
            state.initialOfferStarted = true;
          }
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
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          state.lastError = `Offer failed: ${msg}`;
        } finally {
          state.makingOffer = false;
        }
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        state.lastError = `Negotiation chain failed: ${msg}`;
      });
  }

  private async drainRemoteCandidates(entry: ManagedPeerEntry): Promise<void> {
    const { pc, state } = entry;
    const pending = state.queuedRemoteCandidates.splice(0);
    for (const item of pending) {
      if (typeof item.pcGen === 'number' && item.pcGen < state.generation) continue;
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
            // Non-initiator waits for refreshed offer or can nudge by setting counter
            this.generationCounters.set(targetKey, (this.generationCounters.get(targetKey) ?? 0));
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
    const enriched: RoomRtcSignal = {
      ...signal,
      pcGen,
      signalId,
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

  private hasSeenInboundSignal(fromKey: string, signalId: string): boolean {
    let list = this.seenInboundSignals.get(fromKey);
    if (!list) {
      list = [];
      this.seenInboundSignals.set(fromKey, list);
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
      let audioInPackets = 0;
      let audioInPacketsLost = 0;
      let audioInBytes = 0;
      let audioLevel = 0;
      let videoInPackets = 0;
      let videoInPacketsLost = 0;
      let videoInBytes = 0;
      let videoFramesDecoded = 0;
      let videoWidth = 0;
      let videoHeight = 0;
      let audioOutPackets = 0;
      let audioOutBytes = 0;
      let videoOutPackets = 0;
      let videoOutBytes = 0;
      let rttMs = 0;
      let localCandidateType: PeerRtpStatsSummary['localCandidateType'] = 'unknown';
      let remoteCandidateType: PeerRtpStatsSummary['remoteCandidateType'] = 'unknown';
      let transportProtocol = 'unknown';
      let selectedPairLocalId = '';
      let selectedPairRemoteId = '';
      const candidateTypes = new Map<string, { candidateType: string; protocol: string }>();

      reportMap.forEach((rawReport) => {
        const r = rawReport as unknown as Record<string, unknown>;
        const type = String(rawReport.type || r['type'] || '');

        if (type === 'local-candidate' || type === 'remote-candidate') {
          const id = String(rawReport.id || r['id'] || '');
          if (id) {
            candidateTypes.set(id, {
              candidateType: String(r['candidateType'] || 'unknown'),
              protocol: String(r['protocol'] || 'unknown'),
            });
          }
        } else if (type === 'candidate-pair') {
          if ((r['selected'] === true || r['nominated'] === true) && r['state'] === 'succeeded') {
            rttMs = Math.max(rttMs, Math.round(Number(r['currentRoundTripTime'] || 0) * 1000));
            selectedPairLocalId = String(r['localCandidateId'] || '');
            selectedPairRemoteId = String(r['remoteCandidateId'] || '');
          }
        } else if (type === 'inbound-rtp') {
          const kind = String(r['kind'] || r['mediaType'] || '');
          if (kind === 'audio') {
            audioInPackets += Number(r['packetsReceived'] || 0);
            audioInPacketsLost += Number(r['packetsLost'] || 0);
            audioInBytes += Number(r['bytesReceived'] || 0);
            audioLevel = Math.max(audioLevel, Number(r['audioLevel'] || 0));
          } else if (kind === 'video') {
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
            audioOutPackets += Number(r['packetsSent'] || 0);
            audioOutBytes += Number(r['bytesSent'] || 0);
          } else if (kind === 'video') {
            videoOutPackets += Number(r['packetsSent'] || 0);
            videoOutBytes += Number(r['bytesSent'] || 0);
          }
        }
      });

      const localCand = selectedPairLocalId ? candidateTypes.get(selectedPairLocalId) : undefined;
      const remoteCand = selectedPairRemoteId ? candidateTypes.get(selectedPairRemoteId) : undefined;
      if (localCand) {
        localCandidateType = normalizeCandidateType(localCand.candidateType);
        transportProtocol = localCand.protocol || transportProtocol;
      }
      if (remoteCand) {
        remoteCandidateType = normalizeCandidateType(remoteCand.candidateType);
      }

      const now = Date.now();
      const prev = entry.state.lastStatsSnapshot;
      const dtMs = prev && now > prev.at ? now - prev.at : 0;
      const kbps = (cur: number, old: number) =>
        dtMs > 0 ? Math.max(0, Math.round(((cur - old) * 8) / dtMs)) : 0;

      const totalRx = audioInPackets + videoInPackets;
      const totalLost = audioInPacketsLost + videoInPacketsLost;
      const lossPct = totalRx + totalLost > 0 ? Math.round((totalLost / (totalRx + totalLost)) * 1000) / 10 : 0;

      const summary: PeerRtpStatsSummary = {
        collectedAt: new Date(now).toISOString(),
        audioInPackets,
        audioInPacketsLost,
        audioInKbps: prev ? kbps(audioInBytes, prev.audioInBytes) : 0,
        audioLevel,
        videoInPackets,
        videoInPacketsLost,
        videoInKbps: prev ? kbps(videoInBytes, prev.videoInBytes) : 0,
        videoFramesDecoded,
        videoResolution: videoWidth > 0 && videoHeight > 0 ? `${videoWidth}x${videoHeight}` : null,
        audioOutPackets,
        audioOutKbps: prev ? kbps(audioOutBytes, prev.audioOutBytes) : 0,
        videoOutPackets,
        videoOutKbps: prev ? kbps(videoOutBytes, prev.videoOutBytes) : 0,
        rttMs,
        packetLossPct: lossPct,
        localCandidateType,
        remoteCandidateType,
        transportProtocol,
        usingTurnRelay: localCandidateType === 'relay' || remoteCandidateType === 'relay',
      };

      entry.state.lastStatsSnapshot = {
        at: now,
        audioInBytes,
        videoInBytes,
        audioOutBytes,
        videoOutBytes,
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
    const audioTrack = tracks.find((t) => t.kind === 'audio');
    const videoTrack = tracks.find((t) => t.kind === 'video');
    const remoteAudioTrack = inspectTrackState(audioTrack);
    const remoteVideoTrack = inspectTrackState(videoTrack);

    const warnings: string[] = [];
    if (pc.iceConnectionState === 'failed' || pc.connectionState === 'failed') {
      warnings.push('ICE/Peer connection failed; TURN relay or network recovery needed.');
    }
    if (
      (pc.connectionState === 'connected' || pc.iceConnectionState === 'connected') &&
      state.latestStats &&
      state.latestStats.audioInPackets === 0 &&
      remoteAudioTrack.hasTrack
    ) {
      warnings.push('Remote audio track exists, but 0 inbound RTP audio packets were received.');
    }
    if (remoteAudioTrack.hasTrack && remoteAudioTrack.muted) {
      warnings.push('Remote audio track is currently muted (sender silent or paused).');
    }
    if (state.lastIceCandidateError) {
      warnings.push(state.lastIceCandidateError);
    }

    return {
      targetKey,
      generation: state.generation,
      role: state.shouldInitiate ? 'initiator' : 'responder',
      polite: state.polite,
      signalingState: pc.signalingState ?? 'closed',
      iceGatheringState: pc.iceGatheringState ?? 'unknown',
      iceConnectionState: pc.iceConnectionState ?? 'closed',
      connectionState: pc.connectionState ?? 'closed',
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

function normalizeCandidateType(raw: string): PeerRtpStatsSummary['localCandidateType'] {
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
