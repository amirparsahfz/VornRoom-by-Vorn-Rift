import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart2,
  Check,
  CheckCircle2,
  Clipboard,
  Download,
  FileText,
  Globe,
  Hand,
  HelpCircle,
  KeyRound,
  LayoutGrid,
  Lock,
  LogOut,
  MessageSquare,
  Mic,
  MicOff,
  Monitor,
  MonitorUp,
  Moon,
  PenTool,
  PhoneOff,
  Radio,
  Send,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Smile,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  UserMinus,
  Users,
  Video,
  VideoOff,
  Volume2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { getPerformanceTier } from '../lib/performance.ts';
import {
  attachEncodedReceiverTransform,
  attachEncodedSenderTransform,
  computeSessionTransportCode,
  decryptRoomText,
  deriveRoomSecurityKey,
  encryptRoomText,
  isEncryptedPayload,
  supportsEncodedMediaTransforms,
} from '../lib/roomCrypto.ts';
import { COPY, formatDuration, formatNumber } from '../shared/i18n.ts';
import type {
  BreakoutRoomItem,
  ChatMsg,
  PollItem,
  QaItem,
  RoomParticipant,
  SessionRecord,
  WhiteboardDraftState,
  WhiteboardLaserState,
  WhiteboardOp,
} from '../shared/types.ts';
import { type BoardShape, WhiteboardCanvas } from './WhiteboardCanvas.tsx';
import { VornLogoIcon } from './VornLogoIcon.tsx';
import { PerformanceModeSelect } from './PerformanceModeSelect.tsx';
import { PdfPresentation } from './PdfPresentation.tsx';

function pickRecorderMime(candidates: string[]): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return undefined;
  return candidates.find((m) => MediaRecorder.isTypeSupported(m));
}

function computeAdaptiveGrid(width: number, height: number, count: number): { cols: number; rows: number } {
  if (count <= 1) return { cols: 1, rows: 1 };
  const safeW = Math.max(200, width);
  const safeH = Math.max(150, height);
  const gap = 8;
  let bestCols = 1;
  let bestRows = count;
  let bestArea = -1;

  for (let cols = 1; cols <= count; cols += 1) {
    const rows = Math.ceil(count / cols);
    const cellW = (safeW - gap * (cols - 1)) / cols;
    const cellH = (safeH - gap * (rows - 1)) / rows;
    if (cellW < 44 || cellH < 44) continue;
    const tileW = Math.min(cellW, cellH * (16 / 10));
    const tileH = Math.min(cellH, cellW / (16 / 10));
    const area = tileW * tileH;
    if (area > bestArea) {
      bestArea = area;
      bestCols = cols;
      bestRows = rows;
    }
  }
  return { cols: bestCols, rows: bestRows };
}

interface LiveRoomProps {
  sessionId: string;
  onOpenAuth: () => void;
}

type SidePanel = 'participants' | 'chat' | 'qa' | 'polls' | 'files' | 'breakouts' | 'ai' | null;
type StageTab = 'video' | 'whiteboard' | 'file';

interface RoomInfo {
  id: string;
  title: string;
  description: string;
  template: 'class' | 'webinar' | 'meeting' | 'hybrid';
  joinPolicy: string;
  maxParticipants: number;
  guestEnabled: boolean;
  publicRegistrationEnabled: boolean;
  waitingRoomEnabled: boolean;
  status: string;
  orgName: string;
  orgLogoUrl: string | null;
  orgDisabled: boolean;
}

interface RoomAsset {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  visibility: string;
  allowDownload: boolean;
}

interface AiArtifactRecord {
  id: string;
  artifactType: string;
  modelId: string;
  status: string;
  contentJson: Record<string, unknown>;
  createdAt: string;
}

interface FloatingReaction {
  id: string;
  senderName: string;
  emoji: string;
}

/** Used until the server hands over its own list (which may include a TURN relay). */
const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
];

interface PeerNegotiationState {
  makingOffer: boolean;
  ignoreOffer: boolean;
  /** The polite side yields when both peers send an offer at the same moment. */
  polite: boolean;
  queued: RTCIceCandidateInit[];
  chain: Promise<void>;
}

type RoomRtcSignal = {
  type: string;
  description?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
};

/**
 * Device-adaptive capture budget. A P2P mesh multiplies every sender by the number of
 * peers, so capping resolution/frame-rate on weak hardware is the single biggest win
 * for encode CPU and uplink. The high profile keeps 720p30; the low profiles send a
 * smaller, cheaper stream instead of dropping the call entirely.
 */
function cameraConstraintsForDevice(deviceId?: string): MediaTrackConstraints {
  const tier = getPerformanceTier();
  const preset =
    tier === 'ultra'
      ? { width: 480, height: 360, frameRate: 12 }
      : tier === 'low'
        ? { width: 640, height: 360, frameRate: 15 }
        : tier === 'balanced'
          ? { width: 960, height: 540, frameRate: 24 }
          : { width: 1280, height: 720, frameRate: 30 };
  const constraints: MediaTrackConstraints = {
    width: { ideal: preset.width },
    height: { ideal: preset.height },
    frameRate: { ideal: preset.frameRate, max: preset.frameRate },
  };
  if (deviceId) constraints.deviceId = { exact: deviceId };
  return constraints;
}

function audioConstraintsForDevice(deviceId?: string): MediaTrackConstraints {
  const tier = getPerformanceTier();
  const constraints: MediaTrackConstraints = {
    echoCancellation: true,
    noiseSuppression: tier !== 'ultra',
    autoGainControl: true,
  };
  if (deviceId) constraints.deviceId = { exact: deviceId };
  return constraints;
}

/** Upper bound for the video sender, per device profile. */
function videoBitrateCapForDevice(): number {
  const tier = getPerformanceTier();
  return tier === 'ultra' ? 250 : tier === 'low' ? 450 : tier === 'balanced' ? 1000 : 1500;
}

const DuskAmbientOrbs: React.FC = () => (
  <div className="pointer-events-none fixed inset-0 overflow-hidden z-0" aria-hidden="true">
    <div
      className="vd-orb-a absolute -top-24 start-[12%] w-[440px] h-[440px] rounded-full blur-[110px] opacity-40 dark:opacity-30"
      style={{ background: 'radial-gradient(circle, #935073 0%, transparent 72%)' }}
    />
    <div
      className="vd-orb-b absolute -bottom-24 end-[8%] w-[520px] h-[520px] rounded-full blur-[130px] opacity-35 dark:opacity-28"
      style={{ background: 'radial-gradient(circle, #502D55 0%, transparent 74%)' }}
    />
    <div
      className="vd-orb-c hidden lg:block absolute top-[40%] start-[45%] w-[340px] h-[340px] rounded-full blur-[115px] opacity-25 dark:opacity-15"
      style={{ background: 'radial-gradient(circle, #F6DBC0 0%, transparent 72%)' }}
    />
  </div>
);

export const LiveRoom: React.FC<LiveRoomProps> = ({ sessionId, onOpenAuth }) => {
  const { locale, setLocale, theme, setTheme, firebaseUser, isGuest, profile, navigate } = useApp();
  const isFa = locale === 'fa';
  const t = COPY[locale];

  // Pre-join state
  const [roomInfo, setRoomInfo] = useState<RoomInfo & { hasTickets?: boolean } | null>(null);
  const [infoLoading, setInfoLoading] = useState(true);
  const [infoError, setInfoError] = useState('');
  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [passcode, setPasscode] = useState('');
  const [ticketCodeInput, setTicketCodeInput] = useState(() =>
    new URLSearchParams(window.location.search).get('ticket') || '',
  );
  const [joinError, setJoinError] = useState('');
  const [joining, setJoining] = useState(false);

  // Media devices & preview
  const [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([]);
  const [videoInputs, setVideoInputs] = useState<MediaDeviceInfo[]>([]);
  const [audioOutputs, setAudioOutputs] = useState<MediaDeviceInfo[]>([]);
  const [selectedMicId, setSelectedMicId] = useState('');
  const [selectedCamId, setSelectedCamId] = useState('');
  const [selectedSpeakerId, setSelectedSpeakerId] = useState('');
  const [audioPlaybackBlocked, setAudioPlaybackBlocked] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [netQuality, setNetQuality] = useState<{ downKbps: number; rttMs: number; lossPct: number } | null>(null);
  const [speakingKey, setSpeakingKey] = useState<string | null>(null);
  const [deviceWarning, setDeviceWarning] = useState('');
  const [audioOnly, setAudioOnly] = useState(false);

  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);

  // Active room state
  const [roomToken, setRoomToken] = useState<string | null>(null);
  const [waitingInLobby, setWaitingInLobby] = useState(false);
  const [session, setSession] = useState<SessionRecord | null>(null);
  const [orgMeta, setOrgMeta] = useState<{ id: string; name: string; logoUrl: string | null } | null>(null);
  const [me, setMe] = useState<RoomParticipant | null>(null);
  const [participants, setParticipants] = useState<RoomParticipant[]>([]);
  const [wbOps, setWbOps] = useState<WhiteboardOp[]>([]);
  const [remoteDrafts, setRemoteDrafts] = useState<Record<string, WhiteboardDraftState>>({});
  const [remoteLasers, setRemoteLasers] = useState<Record<string, WhiteboardLaserState>>({});
  const [syncedWbPage, setSyncedWbPage] = useState<number | null>(null);
  const [chatMsgs, setChatMsgs] = useState<ChatMsg[]>([]);
  const [qaList, setQaList] = useState<QaItem[]>([]);
  const [pollsList, setPollsList] = useState<PollItem[]>([]);
  const [breakouts, setBreakouts] = useState<BreakoutRoomItem[]>([]);
  const [assets, setAssets] = useState<RoomAsset[]>([]);
  const [activeRecording, setActiveRecording] = useState<{ id: string; captureMode: string } | null>(null);
  const [aiArtifacts, setAiArtifacts] = useState<AiArtifactRecord[]>([]);

  // UI & controls
  const [wsStatus, setWsStatus] = useState<'connecting' | 'connected' | 'reconnecting' | 'disconnected'>('disconnected');
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [stageTab, setStageTab] = useState<StageTab>('video');
  const [layoutMode, setLayoutMode] = useState<'speaker' | 'grid'>('grid');
  const [sidePanel, setSidePanel] = useState<SidePanel>('participants');
  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(true);
  const [screenSharing, setScreenSharing] = useState(false);
  const [showReactionsMenu, setShowReactionsMenu] = useState(false);
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [roomNotice, setRoomNotice] = useState('');
  const [breakoutBanner, setBreakoutBanner] = useState('');
  const [confirmEndModal, setConfirmEndModal] = useState(false);
  const [kickedMessage, setKickedMessage] = useState('');

  // Active stage shared file
  const [activeFilePreview, setActiveFilePreview] = useState<{ asset: RoomAsset; url: string } | null>(null);
  const [presentationUrl, setPresentationUrl] = useState<string | null>(null);
  const [presentationUrlError, setPresentationUrlError] = useState('');
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const [uploadProgress, setUploadProgress] = useState({ completed: 0, total: 0 });
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [fitWidth, setFitWidth] = useState(true);

  // Panel local form states
  const [chatInput, setChatInput] = useState('');
  const [chatRecipientKey, setChatRecipientKey] = useState('');
  const [qaInput, setQaInput] = useState('');
  const [qaAnonymous, setQaAnonymous] = useState(false);
  const [qaAnswerDrafts, setQaAnswerDrafts] = useState<Record<string, string>>({});

  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptionsText, setPollOptionsText] = useState('');
  const [pollAllowMulti, setPollAllowMulti] = useState(false);
  const [pollIsQuiz, setPollIsQuiz] = useState(false);
  const [pollCorrectIdx, setPollCorrectIdx] = useState(0);
  const [pollTimer, setPollTimer] = useState('');

  const [uploadVisibility, setUploadVisibility] = useState<'room_shared' | 'private'>('room_shared');
  const [uploadAllowDownload, setUploadAllowDownload] = useState(true);
  const [fileError, setFileError] = useState('');

  const [breakoutNamesText, setBreakoutNamesText] = useState(
    isFa ? 'گروه ۱\nگروه ۲' : 'Group 1\nGroup 2',
  );
  const [breakoutAutoAssign, setBreakoutAutoAssign] = useState(true);
  const [broadcastText, setBroadcastText] = useState('');

  // Recording & AI capture refs
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordingFallbackStreamRef = useRef<MediaStream | null>(null);
  const recordingStartTimeRef = useRef<number>(0);
  const [recordingBusy, setRecordingBusy] = useState(false);
  const [recordingMsg, setRecordingMsg] = useState('');

  const [aiClipRecording, setAiClipRecording] = useState(false);
  const aiRecorderRef = useRef<MediaRecorder | null>(null);
  const aiStandaloneStreamRef = useRef<MediaStream | null>(null);
  const aiChunksRef = useRef<Blob[]>([]);
  const [aiNotesOverride, setAiNotesOverride] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState('');
  const [pollFormError, setPollFormError] = useState('');

  // WebRTC peers & WS ref
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectAttemptRef = useRef(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const peerConnectionsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const peerStateRef = useRef<Map<string, PeerNegotiationState>>(new Map());
  // One stable MediaStream per remote peer: tracks (audio, video, later re-added video) join it.
  const remoteMediaRef = useRef<Map<string, MediaStream>>(new Map());
  const remoteAudioElementsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const blockedRemoteAudioRef = useRef<Set<string>>(new Set());
  const iceServersRef = useRef<RTCIceServer[]>(DEFAULT_ICE_SERVERS);
  const iceServersReadyRef = useRef(false);
  const pendingRemoteSignalsRef = useRef<Array<{ fromKey: string; signal: RoomRtcSignal }>>([]);
  const [iceServersReady, setIceServersReady] = useState(false);
  const meKeyRef = useRef('');
  const [peerEpoch, setPeerEpoch] = useState(0);
  const stateRefreshTimerRef = useRef<number | null>(null);
  const targetVideoKbpsRef = useRef(videoBitrateCapForDevice());
  const lastStatsRef = useRef<{ bytes: number; at: number } | null>(null);
  const healthyStatsRef = useRef(0);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const roomNoticeTimerRef = useRef<number | null>(null);
  const latestMediaRef = useRef({ micEnabled: true, camEnabled: true, audioOnly: false, screenSharing: false });

  // Adaptive non-scrolling video frame measurement
  const cameraGridHostRef = useRef<HTMLDivElement | null>(null);
  const [cameraBoxSize, setCameraBoxSize] = useState({ width: 960, height: 540 });

  // Session E2EE Lock & Cryptographic Verification State
  const [securityModalOpen, setSecurityModalOpen] = useState(false);
  const [e2eePassphrase, setE2eePassphrase] = useState('');
  const [e2eeKey, setE2eeKey] = useState<CryptoKey | null>(null);
  const e2eeKeyRef = useRef<CryptoKey | null>(null);
  const [e2eeSasCode, setE2eeSasCode] = useState<string | null>(null);
  const [transportSasCode, setTransportSasCode] = useState('---');
  const [e2eeBusy, setE2eeBusy] = useState(false);
  const [decryptedChatMap, setDecryptedChatMap] = useState<Record<string, { text: string; encrypted: boolean; locked: boolean }>>({});

  useEffect(() => {
    void computeSessionTransportCode(sessionId).then(setTransportSasCode);
  }, [sessionId]);

  useEffect(() => {
    e2eeKeyRef.current = e2eeKey;
  }, [e2eeKey]);

  // Incremental decryption cache: a 500-message room must not re-decrypt 500 messages
  // when one new message arrives. Entries are keyed by id + body so edits re-decode.
  const decodedCacheRef = useRef<
    Map<string, { body: string; result: { text: string; encrypted: boolean; locked: boolean } }>
  >(new Map());

  useEffect(() => {
    decodedCacheRef.current.clear();
  }, [e2eeKey, locale]);

  useEffect(() => {
    let active = true;
    const decode = async () => {
      const cache = decodedCacheRef.current;
      const next: Record<string, { text: string; encrypted: boolean; locked: boolean }> = {};
      const missing: ChatMsg[] = [];

      for (const m of chatMsgs) {
        if (m.deleted) {
          next[m.id] = { text: '', encrypted: false, locked: false };
          continue;
        }
        const cached = cache.get(m.id);
        if (cached && cached.body === m.body) {
          next[m.id] = cached.result;
        } else {
          missing.push(m);
        }
      }

      const decodedMissing = await Promise.all(
        missing.map(async (m) => {
          const result = await decryptRoomText(e2eeKey, m.body, locale);
          return [m.id, { body: m.body, result }] as const;
        }),
      );

      if (!active) return;
      for (const [id, entry] of decodedMissing) {
        cache.set(id, entry);
        next[id] = entry.result;
      }

      // Drop cache entries for messages no longer present, so long rooms do not grow.
      if (cache.size > chatMsgs.length * 2 + 50) {
        const liveIds = new Set(chatMsgs.map((m) => m.id));
        for (const id of cache.keys()) if (!liveIds.has(id)) cache.delete(id);
      }

      setDecryptedChatMap(next);
    };
    void decode();
    return () => {
      active = false;
    };
  }, [chatMsgs, e2eeKey, locale]);

  useEffect(() => {
    const el = cameraGridHostRef.current;
    if (!el || stageTab !== 'video' || !roomToken || waitingInLobby) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setCameraBoxSize({ width: rect.width, height: rect.height });
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [stageTab, roomToken, waitingInLobby, screenSharing, sidePanel, participants.length]);

  const showNotice = useCallback((msg: string) => {
    setRoomNotice(msg);
    if (roomNoticeTimerRef.current) window.clearTimeout(roomNoticeTimerRef.current);
    roomNoticeTimerRef.current = window.setTimeout(() => setRoomNotice(''), 4500);
  }, []);

  const registerRemoteAudioElement = useCallback((participantKey: string, element: HTMLAudioElement | null) => {
    if (element) remoteAudioElementsRef.current.set(participantKey, element);
    else remoteAudioElementsRef.current.delete(participantKey);
  }, []);

  const updateRemoteAudioPlaybackState = useCallback((participantKey: string, blocked: boolean) => {
    if (blocked) blockedRemoteAudioRef.current.add(participantKey);
    else blockedRemoteAudioRef.current.delete(participantKey);
    setAudioPlaybackBlocked(blockedRemoteAudioRef.current.size > 0);
  }, []);

  const resumeRemoteAudio = useCallback(async () => {
    const entries = Array.from(remoteAudioElementsRef.current.entries());
    const results = await Promise.allSettled(entries.map(([, element]) => element.play()));
    results.forEach((result, index) => {
      const participantKey = entries[index]?.[0];
      if (!participantKey) return;
      updateRemoteAudioPlaybackState(participantKey, result.status === 'rejected');
    });
  }, [updateRemoteAudioPlaybackState]);

  useEffect(() => {
    latestMediaRef.current = { micEnabled, camEnabled, audioOnly, screenSharing };
  }, [micEnabled, camEnabled, audioOnly, screenSharing]);

  useEffect(() => {
    if (profile?.displayName && !displayName) {
      setDisplayName(profile.displayName);
    }
  }, [profile, displayName]);

  // Cleanup all local media & WebRTC peers on unmount
  useEffect(() => {
    return () => {
      if (roomNoticeTimerRef.current) window.clearTimeout(roomNoticeTimerRef.current);
      localStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      screenStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      recordingFallbackStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      aiStandaloneStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      peerConnectionsRef.current.forEach((pc) => pc.close());
      peerConnectionsRef.current.clear();
      remoteAudioElementsRef.current.clear();
      blockedRemoteAudioRef.current.clear();
      pendingRemoteSignalsRef.current = [];
    };
  }, []);

  // Fetch room info
  useEffect(() => {
    setInfoLoading(true);
    setInfoError('');
    fetch(`/api/rooms/${sessionId}/info`)
      .then(async (r) => {
        if (!r.ok) {
          const d = await r.json().catch(() => ({}));
          throw new Error(d.error || 'Session not found');
        }
        return r.json();
      })
      .then((d) => setRoomInfo(d.room))
      .catch((err: unknown) => setInfoError(err instanceof Error ? err.message : 'Unable to load room'))
      .finally(() => setInfoLoading(false));
  }, [sessionId]);

  // Pre-join media preview & mic level meter
  useEffect(() => {
    if (roomToken) return;
    let active = true;
    let audioCtx: AudioContext | null = null;
    let rafId = 0;

    const startPreview = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setDeviceWarning(
          isFa
            ? 'مرورگرت اجازه‌ی دسترسی مستقیم به دوربین و میکروفون رو نمی‌ده.'
            : 'Browser media capture API is unavailable in this environment.',
        );
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: audioConstraintsForDevice(selectedMicId),
          video: audioOnly ? false : cameraConstraintsForDevice(selectedCamId),
        });
        if (!active) {
          stream.getTracks().forEach((tr) => tr.stop());
          return;
        }
        localStreamRef.current?.getTracks().forEach((tr) => tr.stop());
        localStreamRef.current = stream;
        if (previewVideoRef.current) {
          previewVideoRef.current.srcObject = stream;
        }
        setDeviceWarning('');

        const devs = await navigator.mediaDevices.enumerateDevices();
        if (active) {
          setAudioInputs(devs.filter((d) => d.kind === 'audioinput'));
          setVideoInputs(devs.filter((d) => d.kind === 'videoinput'));
          setAudioOutputs(devs.filter((d) => d.kind === 'audiooutput'));
        }

        if (stream.getAudioTracks().length > 0) {
          audioCtx = new AudioContext();
          const source = audioCtx.createMediaStreamSource(stream);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          const dataArray = new Uint8Array(analyser.frequencyBinCount);
          let lastPaint = 0;
          const tick = () => {
            if (!active) return;
            const now = performance.now();
            // 60 Hz React updates on a pre-join screen are pure waste; ~10 Hz is enough
            // for a level meter and keeps weak devices responsive.
            if (now - lastPaint > 100) {
              lastPaint = now;
              analyser.getByteFrequencyData(dataArray);
              const avg = dataArray.reduce((a, b) => a + b, 0) / dataArray.length;
              setMicLevel(Math.min(100, Math.round((avg / 90) * 100)));
            }
            rafId = requestAnimationFrame(tick);
          };
          tick();
        }
      } catch (err: unknown) {
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setDeviceWarning(
            isFa
              ? 'دسترسی دوربین یا میکروفون بسته‌ست؛ مشکلی نیست، بدون تصویر هم می‌تونی بیای تو.'
              : 'Camera or microphone permission was denied. You can join in listener mode.',
          );
        } else {
          setDeviceWarning(
            isFa
              ? 'دوربین یا میکروفونی پیدا نکردم؛ بازم می‌تونی وارد اتاق بشی.'
              : 'No active camera/microphone detected; you can still join.',
          );
        }
      }
    };

    void startPreview();

    return () => {
      active = false;
      if (rafId) cancelAnimationFrame(rafId);
      if (audioCtx) void audioCtx.close();
    };
  }, [roomToken, selectedMicId, selectedCamId, audioOnly, isFa]);

  // Attach local & screen streams safely across stage tab toggles
  useEffect(() => {
    if (roomToken && localVideoRef.current && localStreamRef.current) {
      if (localVideoRef.current.srcObject !== localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
    }
  }, [roomToken, stageTab, camEnabled, audioOnly, participants.length]);

  useEffect(() => {
    if (roomToken && screenSharing && stageTab === 'video' && screenVideoRef.current && screenStreamRef.current) {
      if (screenVideoRef.current.srcObject !== screenStreamRef.current) {
        screenVideoRef.current.srcObject = screenStreamRef.current;
      }
    }
  }, [roomToken, screenSharing, stageTab]);

  // Auto-scroll chat when new messages arrive
  useEffect(() => {
    if (sidePanel === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatMsgs.length, sidePanel]);

  // Session elapsed clock
  useEffect(() => {
    if (!session?.startedAt) return;
    const updateClock = () => {
      const startMs = new Date(session.startedAt).getTime();
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
    };
    updateClock();
    const id = window.setInterval(updateClock, 1000);
    return () => window.clearInterval(id);
  }, [session?.startedAt]);

  const roomFetch = useCallback(
    async (url: string, init: RequestInit = {}) => {
      if (!roomToken) throw new Error('Missing room token');
      const headers = new Headers(init.headers);
      headers.set('x-room-token', roomToken);
      if (typeof init.body === 'string' && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      return fetch(url, { ...init, headers });
    },
    [roomToken],
  );

  const loadRoomState = useCallback(async () => {
    if (!roomToken) return;
    try {
      const resp = await roomFetch(`/api/rooms/${sessionId}/state`);
      if (resp.status === 403) {
        setKickedMessage(isFa ? 'میزبان دسترسی‌ت به این اتاق رو بسته.' : 'Your access to this room was revoked.');
        return;
      }
      if (!resp.ok) return;
      const data = await resp.json();
      if (data.waiting) {
        setWaitingInLobby(true);
        setSession(data.session);
        setOrgMeta(data.organization);
        setMe(data.me);
        return;
      }
      setWaitingInLobby(false);
      setSession(data.session);
      setOrgMeta(data.organization);
      setMe(data.me);
      setParticipants(data.participants || []);
      setWbOps(data.whiteboardOps || []);
      setChatMsgs(data.chat || []);
      setQaList(data.qa || []);
      setPollsList(data.polls || []);
      setBreakouts(data.breakouts || []);
      setAssets(data.assets || []);
      setActiveRecording(data.activeRecording || null);
      setAiArtifacts(data.aiArtifacts || []);
    } catch (err) {
      console.error('loadRoomState error:', err);
    }
  }, [roomToken, roomFetch, sessionId, isFa]);

  const activePresentationAsset = useMemo(
    () => assets.find((asset) => asset.id === session?.activeDocumentAssetId && asset.mimeType === 'application/pdf') ?? null,
    [assets, session?.activeDocumentAssetId],
  );

  useEffect(() => {
    let cancelled = false;
    const assetId = session?.activeDocumentAssetId;
    if (!assetId || !activePresentationAsset || activePresentationAsset.visibility !== 'room_shared') {
      setPresentationUrl(null);
      setPresentationUrlError('');
      return;
    }
    setPresentationUrl(null);
    setPresentationUrlError('');
    void roomFetch(`/api/rooms/${sessionId}/files/${assetId}/view-url`)
      .then(async (response) => {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload.url) throw new Error(payload.error || (isFa ? 'دریافت فایل ارائه ناموفق بود.' : 'Unable to load presentation file.'));
        if (!cancelled) setPresentationUrl(String(payload.url));
      })
      .catch((error) => {
        if (!cancelled) setPresentationUrlError(error instanceof Error ? error.message : 'Unable to load PDF.');
      });
    return () => { cancelled = true; };
  }, [session?.activeDocumentAssetId, activePresentationAsset, roomFetch, sessionId, isFa]);

  useEffect(() => {
    meKeyRef.current = me?.participantKey ?? '';
  }, [me?.participantKey]);

  const sendSignal = useCallback((targetKey: string, signal: Record<string, unknown>) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ event: 'webrtc:signal', payload: { targetKey, signal } }));
    }
  }, []);

  const dropPeer = useCallback((key: string) => {
    const pc = peerConnectionsRef.current.get(key);
    if (pc) {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.onnegotiationneeded = null;
      pc.onconnectionstatechange = null;
      pc.close();
    }
    peerConnectionsRef.current.delete(key);
    peerStateRef.current.delete(key);
    remoteMediaRef.current.delete(key);
    setRemoteStreams((prev) => {
      if (!prev[key]) return prev;
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
  }, []);

  /**
   * WebRTC peer helper ("perfect negotiation").
   *
   * - One audio and one video transceiver always exist, so the very first offer carries both
   *   m-lines even when the camera or mic is off. Turning a device on later is a plain
   *   replaceTrack() with no renegotiation, which is what used to leave people seeing only
   *   themselves.
   * - Offers from both sides at once (glare) are resolved by the polite/impolite rule.
   * - ICE candidates that arrive early are queued until the remote description exists.
   */
  const createOrGetPeer = useCallback(
    (targetKey: string) => {
      const existing = peerConnectionsRef.current.get(targetKey);
      if (existing) return existing;
      const useEncodedFrames = Boolean(e2eeKeyRef.current && supportsEncodedMediaTransforms());
      const rtcConfig: RTCConfiguration & { encodedInsertableStreams?: boolean } = {
        iceServers: iceServersRef.current,
        ...(useEncodedFrames ? { encodedInsertableStreams: true } : {}),
      };
      const pc = new RTCPeerConnection(rtcConfig);
      const state: PeerNegotiationState = {
        makingOffer: false,
        ignoreOffer: false,
        polite: meKeyRef.current > targetKey,
        queued: [],
        chain: Promise.resolve(),
      };
      peerConnectionsRef.current.set(targetKey, pc);
      peerStateRef.current.set(targetKey, state);

      const local = localStreamRef.current;
      const outgoingVideo = screenStreamRef.current?.getVideoTracks()[0] ?? local?.getVideoTracks()[0] ?? null;
      const outgoingAudio = local?.getAudioTracks()[0] ?? null;
      for (const kind of ['audio', 'video'] as const) {
        const transceiver = pc.addTransceiver(kind, { direction: 'sendrecv', streams: local ? [local] : [] });
        const track = kind === 'audio' ? outgoingAudio : outgoingVideo;
        if (track) void transceiver.sender.replaceTrack(track).catch(() => {});
        if (useEncodedFrames && e2eeKeyRef.current) {
          attachEncodedSenderTransform(transceiver.sender, e2eeKeyRef.current);
        }
      }

      pc.onicecandidate = (e) => {
        if (e.candidate) sendSignal(targetKey, { type: 'candidate', candidate: e.candidate });
      };

      pc.onnegotiationneeded = async () => {
        try {
          state.makingOffer = true;
          await pc.setLocalDescription();
          sendSignal(targetKey, { type: 'sdp', description: pc.localDescription });
        } catch (err) {
          console.error('WebRTC negotiation error:', err);
        } finally {
          state.makingOffer = false;
        }
      };

      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === 'failed') {
          try {
            pc.restartIce();
          } catch {
            /* closed */
          }
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'closed') return;
        if (pc.connectionState === 'failed' && peerConnectionsRef.current.get(targetKey) === pc) {
          // Rebuild from scratch; the effect below re-offers if this side owns the offer.
          dropPeer(targetKey);
          setPeerEpoch((n) => n + 1);
        }
      };

      pc.ontrack = (e) => {
        if (useEncodedFrames && e2eeKeyRef.current && e.receiver) {
          attachEncodedReceiverTransform(e.receiver, e2eeKeyRef.current);
        }
        let stream = remoteMediaRef.current.get(targetKey);
        if (!stream) {
          stream = new MediaStream();
          remoteMediaRef.current.set(targetKey, stream);
        }
        if (!stream.getTracks().includes(e.track)) stream.addTrack(e.track);
        const ready = stream;
        setRemoteStreams((prev) => ({ ...prev, [targetKey]: ready }));
      };

      return pc;
    },
    [sendSignal, dropPeer],
  );

  const handleSignal = useCallback(
    (fromKey: string, sig: { type: string; description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }) => {
      // A fresh offer for a connection that already died means the other side restarted.
      const stale = peerConnectionsRef.current.get(fromKey);
      if (
        stale &&
        sig.type === 'sdp' &&
        sig.description?.type === 'offer' &&
        (stale.connectionState === 'failed' || stale.connectionState === 'closed')
      ) {
        dropPeer(fromKey);
      }
      const pc = createOrGetPeer(fromKey);
      const state = peerStateRef.current.get(fromKey);
      if (!state) return;

      // Strictly one signal at a time per peer, in arrival order.
      state.chain = state.chain
        .then(async () => {
          if (sig.type === 'sdp' && sig.description) {
            const description = sig.description;
            const offerCollision = description.type === 'offer' && (state.makingOffer || pc.signalingState !== 'stable');
            state.ignoreOffer = !state.polite && offerCollision;
            if (state.ignoreOffer) return;
            await pc.setRemoteDescription(description);
            for (const queued of state.queued.splice(0)) {
              await pc.addIceCandidate(queued).catch(() => {});
            }
            if (description.type === 'offer') {
              await pc.setLocalDescription();
              sendSignal(fromKey, { type: 'sdp', description: pc.localDescription });
            }
          } else if (sig.type === 'candidate' && sig.candidate) {
            if (!pc.remoteDescription) {
              state.queued.push(sig.candidate);
            } else {
              try {
                await pc.addIceCandidate(sig.candidate);
              } catch (err) {
                if (!state.ignoreOffer) console.warn('ICE candidate rejected:', err);
              }
            }
          }
        })
        .catch((err) => console.error('WebRTC signal error:', err));
    },
    [createOrGetPeer, dropPeer, sendSignal],
  );

  // WebSocket lifecycle with bounded exponential retry
  useEffect(() => {
    if (!roomToken) return;
    let closedByUser = false;

    const connectWs = () => {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws?token=${encodeURIComponent(roomToken)}`;
      setWsStatus(reconnectAttemptRef.current > 0 ? 'reconnecting' : 'connecting');
      const ws = new WebSocket(url);
      wsRef.current = ws;
      let hasReconciledMediaState = false;

      ws.onopen = () => {
        reconnectAttemptRef.current = 0;
        setWsStatus('connected');
        const currentMedia = latestMediaRef.current;
        ws.send(
          JSON.stringify({
            event: 'media:state',
            payload: {
              audioEnabled: currentMedia.micEnabled,
              videoEnabled: currentMedia.camEnabled && !currentMedia.audioOnly,
              screenSharing: currentMedia.screenSharing,
            },
          }),
        );
        void loadRoomState();
      };

      ws.onmessage = async (ev) => {
        try {
          const msg = JSON.parse(ev.data) as { event: string; payload: Record<string, unknown> };
          switch (msg.event) {
            case 'presence:update': {
              // The server authorizes a WebSocket asynchronously. Its first media:state
              // packet can arrive before the server attaches the message listener, so
              // reconcile once after the server confirms this socket is in the room.
              if (!hasReconciledMediaState && ws.readyState === WebSocket.OPEN) {
                hasReconciledMediaState = true;
                const currentMedia = latestMediaRef.current;
                ws.send(JSON.stringify({
                  event: 'media:state',
                  payload: {
                    audioEnabled: currentMedia.micEnabled,
                    videoEnabled: currentMedia.camEnabled && !currentMedia.audioOnly,
                    screenSharing: currentMedia.screenSharing,
                  },
                }));
              }
              const states = (msg.payload['mediaStates'] || {}) as Record<
                string,
                { isOnline: boolean; audioEnabled: boolean; videoEnabled: boolean; screenSharing: boolean }
              >;
              setParticipants((prev) =>
                prev.map((p) => {
                  const s = states[p.participantKey];
                  return s ? { ...p, ...s } : { ...p, isOnline: false };
                }),
              );
              break;
            }
            case 'participants:changed':
            case 'qa:changed':
            case 'polls:changed':
            case 'breakouts:changed':
            case 'assets:changed': {
              // A burst of these events (e.g. host edits a poll) is coalesced into one
              // state fetch instead of one full fetch per event.
              if (stateRefreshTimerRef.current === null) {
                stateRefreshTimerRef.current = window.setTimeout(() => {
                  stateRefreshTimerRef.current = null;
                  void loadRoomState();
                }, 250);
              }
              break;
            }
            case 'session:updated': {
              const template = msg.payload['template'] as SessionRecord['template'] | undefined;
              if (template) {
                setSession((prev) => (prev ? { ...prev, template } : prev));
              }
              break;
            }
            case 'chat:message': {
              const newMsg = msg.payload as unknown as ChatMsg;
              setChatMsgs((prev) => (prev.some((m) => m.id === newMsg.id) ? prev : [...prev, newMsg]));
              break;
            }
            case 'chat:deleted': {
              const id = String(msg.payload['messageId'] || '');
              setChatMsgs((prev) => prev.map((m) => (m.id === id ? { ...m, deleted: true, body: '' } : m)));
              break;
            }
            case 'presentation:changed': {
              const assetId = typeof msg.payload['assetId'] === 'string' ? msg.payload['assetId'] : null;
              const pageIndex = Math.max(0, Math.min(499, Number(msg.payload['pageIndex'] ?? 0) || 0));
              setSession((prev) => prev ? { ...prev, activeDocumentAssetId: assetId, activeDocumentPage: pageIndex } : prev);
              setActiveFilePreview(null);
              if (assetId) setStageTab('file');
              else setStageTab('video');
              break;
            }
            case 'presentation:page': {
              const assetId = String(msg.payload['assetId'] || '');
              const pageIndex = Math.max(0, Math.min(499, Number(msg.payload['pageIndex'] ?? 0) || 0));
              setSession((prev) => prev?.activeDocumentAssetId === assetId ? { ...prev, activeDocumentPage: pageIndex } : prev);
              break;
            }
            case 'wb:op': {
              const op = msg.payload as unknown as WhiteboardOp;
              setWbOps((prev) => (prev.some((o) => o.id === op.id) ? prev : [...prev, op]));
              setRemoteDrafts((prev) => {
                if (!prev[op.authorKey]) return prev;
                const copy = { ...prev };
                delete copy[op.authorKey];
                return copy;
              });
              break;
            }
            case 'wb:draft': {
              const draft = msg.payload as unknown as WhiteboardDraftState;
              setRemoteDrafts((prev) => {
                const next = { ...prev };
                if (!draft.shape) {
                  delete next[draft.authorKey];
                } else {
                  next[draft.authorKey] = draft;
                }
                return next;
              });
              break;
            }
            case 'wb:laser': {
              const laser = msg.payload as unknown as WhiteboardLaserState;
              setRemoteLasers((prev) => {
                const next = { ...prev };
                if (!laser.active) {
                  delete next[laser.authorKey];
                } else {
                  next[laser.authorKey] = laser;
                }
                return next;
              });
              break;
            }
            case 'wb:page': {
              const idx = Number(msg.payload['pageIndex'] ?? 0);
              setSyncedWbPage(idx);
              break;
            }
            case 'reaction:received': {
              const r = msg.payload as unknown as FloatingReaction;
              setReactions((prev) => [...prev.slice(-10), r]);
              window.setTimeout(() => {
                setReactions((prev) => prev.filter((item) => item.id !== r.id));
              }, 3500);
              break;
            }
            case 'recording:changed': {
              const rec = msg.payload['activeRecording'] as { id: string; captureMode: string } | null;
              setActiveRecording(rec);
              break;
            }
            case 'ai:consent_changed': {
              const enabled = Boolean(msg.payload['enabled']);
              setSession((prev) => (prev ? { ...prev, aiConsentEnabled: enabled } : prev));
              break;
            }
            case 'breakout:announcement': {
              const message = String(msg.payload['message'] || '');
              setBreakoutBanner(message);
              break;
            }
            case 'moderation:mute_all':
            case 'moderation:force_mute': {
              const muted = msg.event === 'moderation:mute_all' ? true : Boolean(msg.payload['muted']);
              if (muted) {
                localStreamRef.current?.getAudioTracks().forEach((tr) => {
                  tr.enabled = false;
                });
                setMicEnabled(false);
                setRoomNotice(isFa ? 'میزبان میکروفونت رو بست.' : 'Your microphone was muted by the host.');
              }
              void loadRoomState();
              break;
            }
            case 'moderation:force_cam': {
              const disabled = Boolean(msg.payload['disabled']);
              if (disabled) {
                localStreamRef.current?.getVideoTracks().forEach((tr) => {
                  tr.enabled = false;
                });
                setCamEnabled(false);
                setRoomNotice(isFa ? 'میزبان دوربینت رو بست.' : 'Your camera was disabled by the host.');
              }
              void loadRoomState();
              break;
            }
            case 'room:kicked':
            case 'room:closed': {
              closedByUser = true;
              setKickedMessage(
                msg.event === 'room:closed'
                  ? isFa
                    ? 'جلسه تموم شد. مرسی که بودی!'
                    : 'The session has ended.'
                  : isFa
                    ? 'از اتاق خارج شدی.'
                    : 'You were removed from this room.',
              );
              break;
            }
            case 'webrtc:signal': {
              const fromKey = String(msg.payload['fromKey'] || '');
              const sig = msg.payload['signal'] as RoomRtcSignal;
              if (!fromKey || !sig) break;
              if (!iceServersReadyRef.current) {
                pendingRemoteSignalsRef.current.push({ fromKey, signal: sig });
              } else {
                handleSignal(fromKey, sig);
              }
              break;
            }
            case 'peer:joined': {
              // The other side opened a new page/socket, so our old connection to them is dead.
              const joinedKey = String(msg.payload['participantKey'] || '');
              if (joinedKey && peerConnectionsRef.current.has(joinedKey)) {
                dropPeer(joinedKey);
                setPeerEpoch((n) => n + 1);
              }
              break;
            }
          }
        } catch (err) {
          console.error('WS client message parse error:', err);
        }
      };

      ws.onclose = () => {
        if (closedByUser) {
          setWsStatus('disconnected');
          return;
        }
        if (reconnectAttemptRef.current < 12) {
          reconnectAttemptRef.current += 1;
          setWsStatus('reconnecting');
          const delay = Math.min(10_000, 1000 * 2 ** (reconnectAttemptRef.current - 1));
          reconnectTimerRef.current = window.setTimeout(connectWs, delay);
        } else {
          setWsStatus('disconnected');
        }
      };
    };

    connectWs();

    return () => {
      closedByUser = true;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (stateRefreshTimerRef.current) {
        window.clearTimeout(stateRefreshTimerRef.current);
        stateRefreshTimerRef.current = null;
      }
      wsRef.current?.close();
    };
  }, [roomToken, loadRoomState, handleSignal, dropPeer, isFa]);

  // Initiate WebRTC peer connections and prune disconnected participants cleanly
  useEffect(() => {
    const myKey = me?.participantKey;
    if (!roomToken || waitingInLobby || !me || !myKey || !iceServersReady || wsStatus !== 'connected') return;
    const sameBreakout = (p: RoomParticipant) => (p.breakoutRoomId ?? null) === (me.breakoutRoomId ?? null);
    const activeOnlineKeys = new Set(
      participants
        .filter((p) => p.status === 'joined' && p.isOnline && p.participantKey !== myKey && sameBreakout(p))
        .map((p) => p.participantKey),
    );

    for (const key of Array.from(peerConnectionsRef.current.keys())) {
      if (!activeOnlineKeys.has(key)) dropPeer(key);
    }

    for (const p of participants) {
      if (
        p.status === 'joined' &&
        p.isOnline &&
        p.participantKey &&
        p.participantKey !== myKey &&
        sameBreakout(p) &&
        myKey < p.participantKey
      ) {
        // Only the lexicographically smaller stable participant key creates the first offer.
        createOrGetPeer(p.participantKey);
      }
    }
  }, [roomToken, waitingInLobby, me, iceServersReady, wsStatus, participants, createOrGetPeer, dropPeer, peerEpoch]);

  // Fetch STUN/TURN before allowing any peer connection to be created. If the server
  // is temporarily unreachable, fall back to STUN rather than deadlocking the room.
  useEffect(() => {
    if (!roomToken) {
      iceServersReadyRef.current = false;
      setIceServersReady(false);
      pendingRemoteSignalsRef.current = [];
      return;
    }
    let cancelled = false;
    iceServersReadyRef.current = false;
    setIceServersReady(false);
    iceServersRef.current = DEFAULT_ICE_SERVERS;

    void roomFetch(`/api/rooms/${sessionId}/ice-servers`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d && Array.isArray(d.iceServers) && d.iceServers.length > 0) {
          iceServersRef.current = d.iceServers as RTCIceServer[];
        }
      })
      .catch((err) => {
        console.warn('Unable to load TURN configuration; using default STUN servers.', err);
      })
      .finally(() => {
        if (cancelled) return;
        iceServersReadyRef.current = true;
        setIceServersReady(true);
        const queued = pendingRemoteSignalsRef.current.splice(0);
        for (const item of queued) handleSignal(item.fromKey, item.signal);
      });

    return () => {
      cancelled = true;
      iceServersReadyRef.current = false;
    };
  }, [roomToken, roomFetch, sessionId, handleSignal]);

  // WebRTC quality monitoring + adaptive sender bitrate.
  // Runs every 5 s over the existing peer connections: reads inbound bitrate / RTT /
  // packet loss from getStats(), detects the loudest remote speaker for the tile ring,
  // and lowers the video sender cap when the link degrades (with hysteresis on recovery).
  useEffect(() => {
    if (!roomToken) return;
    let cancelled = false;
    const cap = videoBitrateCapForDevice();

    const applyVideoBitrate = (kbps: number) => {
      peerConnectionsRef.current.forEach((pc) => {
        for (const sender of pc.getSenders()) {
          if (sender.track?.kind !== 'video') continue;
          try {
            const params = sender.getParameters();
            if (!params.encodings || params.encodings.length === 0) params.encodings = [{}];
            for (const encoding of params.encodings) encoding.maxBitrate = Math.round(kbps * 1000);
            void sender.setParameters(params).catch(() => {});
          } catch {
            /* sender not negotiated yet */
          }
        }
      });
    };

    const sample = async () => {
      const peers = Array.from(peerConnectionsRef.current.entries());
      if (peers.length === 0) return;
      const results = await Promise.all(
        peers.map(async ([key, pc]) => {
          try {
            return [key, await pc.getStats()] as const;
          } catch {
            return [key, null] as const;
          }
        }),
      );
      if (cancelled) return;

      let bytes = 0;
      let packetsLost = 0;
      let packetsReceived = 0;
      let rttMs = 0;
      let speaking: string | null = null;
      let maxAudioLevel = 0;

      for (const [key, stats] of results) {
        if (!stats) continue;
        let peerAudioLevel = 0;
        stats.forEach((report) => {
          const r = report as unknown as Record<string, number | string | boolean>;
          if (report.type === 'inbound-rtp') {
            bytes += Number(r['bytesReceived'] || 0);
            packetsReceived += Number(r['packetsReceived'] || 0);
            packetsLost += Number(r['packetsLost'] || 0);
            if (r['kind'] === 'audio') {
              peerAudioLevel = Math.max(peerAudioLevel, Number(r['audioLevel'] || 0));
            }
          } else if (
            report.type === 'candidate-pair' &&
            (r['selected'] === true || r['nominated'] === true) &&
            r['state'] === 'succeeded'
          ) {
            rttMs = Math.max(rttMs, Number(r['currentRoundTripTime'] || 0) * 1000);
          }
        });
        if (peerAudioLevel > 0.02 && peerAudioLevel > maxAudioLevel) {
          maxAudioLevel = peerAudioLevel;
          speaking = key;
        }
      }

      const now = performance.now();
      const previous = lastStatsRef.current;
      const downKbps =
        previous && now > previous.at
          ? Math.max(0, Math.round(((bytes - previous.bytes) * 8) / (now - previous.at)))
          : 0;
      lastStatsRef.current = { bytes, at: now };

      const lossPct =
        packetsReceived + packetsLost > 0 ? (packetsLost / (packetsReceived + packetsLost)) * 100 : 0;

      setNetQuality({ downKbps, rttMs: Math.round(rttMs), lossPct: Math.round(lossPct * 10) / 10 });
      setSpeakingKey(speaking);

      let target = targetVideoKbpsRef.current;
      if (lossPct > 5 || rttMs > 400) {
        target = Math.max(150, Math.round(target * 0.75));
        healthyStatsRef.current = 0;
      } else if (lossPct < 1 && rttMs > 0 && rttMs < 180) {
        healthyStatsRef.current += 1;
        if (healthyStatsRef.current >= 3) {
          target = Math.min(cap, Math.round(target * 1.15 + 50));
          healthyStatsRef.current = 0;
        }
      } else {
        healthyStatsRef.current = 0;
      }
      if (target !== targetVideoKbpsRef.current) {
        targetVideoKbpsRef.current = target;
      }
      applyVideoBitrate(target);
    };

    const id = window.setInterval(() => void sample(), 5000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [roomToken]);

  // Lobby auto-poll fallback while waiting
  useEffect(() => {
    if (!roomToken || !waitingInLobby) return;
    const id = window.setInterval(() => void loadRoomState(), 4000);
    return () => window.clearInterval(id);
  }, [roomToken, waitingInLobby, loadRoomState]);

  const emitWs = (event: string, payload: Record<string, unknown>) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ event, payload }));
    }
  };

  /** Swap the outgoing track on every peer. No renegotiation needed: the transceivers already exist. */
  const syncTrackToPeers = async (track: MediaStreamTrack | null, stream: MediaStream | null, kind?: 'audio' | 'video') => {
    const wanted = track?.kind ?? kind;
    if (!wanted) return;
    for (const pc of peerConnectionsRef.current.values()) {
      const transceiver = pc.getTransceivers().find((t) => t.receiver.track.kind === wanted);
      if (transceiver) {
        await transceiver.sender.replaceTrack(track).catch(() => {});
        if (track && (transceiver.direction === 'recvonly' || transceiver.direction === 'inactive')) {
          transceiver.direction = 'sendrecv';
        }
      } else if (track && stream) {
        pc.addTrack(track, stream);
      }
    }
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoinError('');
    setJoining(true);
    try {
      const inviteToken = new URLSearchParams(window.location.search).get('invite') || '';
      const body = JSON.stringify({
        displayName: displayName.trim(),
        password: passcode.trim(),
        inviteToken,
        ticketCode: ticketCodeInput.trim(),
      });

      const resp = firebaseUser
        ? await authFetch(`/api/rooms/${sessionId}/join`, { method: 'POST', body })
        : await fetch(`/api/rooms/${sessionId}/join`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
          });

      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data.error || 'Unable to join session');
      }

      if (audioOnly) {
        setCamEnabled(false);
        localStreamRef.current?.getVideoTracks().forEach((tr) => {
          tr.enabled = false;
        });
      }

      setRoomToken(data.roomToken);
      setSession(data.session);
      setOrgMeta(data.organization);
      setMe(data.participant);
      setWaitingInLobby(data.participant.status === 'waiting');
    } catch (err: unknown) {
      setJoinError(err instanceof Error ? err.message : 'Unable to enter room');
    } finally {
      setJoining(false);
    }
  };

  const toggleMic = async () => {
    if (me?.micMutedByHost) {
      showNotice(isFa ? 'میزبان میکروفون رو بسته.' : 'Microphone locked by host.');
      return;
    }
    const next = !micEnabled;
    if (next && (!localStreamRef.current || localStreamRef.current.getAudioTracks().length === 0)) {
      try {
        const audioStream = await navigator.mediaDevices.getUserMedia({
          audio: audioConstraintsForDevice(selectedMicId),
        });
        const track = audioStream.getAudioTracks()[0];
        if (track) {
          if (!localStreamRef.current) localStreamRef.current = new MediaStream();
          localStreamRef.current.addTrack(track);
          await syncTrackToPeers(track, localStreamRef.current);
        }
      } catch {
        showNotice(isFa ? 'به میکروفون دسترسی نداریم. اجازه‌ش رو تو مرورگر چک کن.' : 'Unable to access microphone.');
        return;
      }
    }
    localStreamRef.current?.getAudioTracks().forEach((tr) => {
      tr.enabled = next;
    });
    setMicEnabled(next);
    emitWs('media:state', { audioEnabled: next, videoEnabled: camEnabled && !audioOnly, screenSharing });
  };

  const toggleCam = async () => {
    if (me?.camDisabledByHost) {
      showNotice(isFa ? 'میزبان دوربین رو بسته.' : 'Camera disabled by host.');
      return;
    }
    const next = audioOnly ? true : !camEnabled;
    if (audioOnly) {
      setAudioOnly(false);
      Object.values(remoteStreams).forEach((s) => {
        s.getVideoTracks().forEach((tr) => {
          tr.enabled = true;
        });
      });
    }
    if (next && (!localStreamRef.current || localStreamRef.current.getVideoTracks().length === 0)) {
      try {
        const camStream = await navigator.mediaDevices.getUserMedia({
          video: cameraConstraintsForDevice(selectedCamId),
        });
        const vTrack = camStream.getVideoTracks()[0];
        if (vTrack) {
          if (!localStreamRef.current) localStreamRef.current = new MediaStream();
          localStreamRef.current.addTrack(vTrack);
          if (localVideoRef.current) localVideoRef.current.srcObject = localStreamRef.current;
          await syncTrackToPeers(vTrack, localStreamRef.current);
        }
      } catch {
        showNotice(isFa ? 'به دوربین دسترسی نداریم. اجازه‌ش رو تو مرورگر چک کن.' : 'Unable to access camera.');
        return;
      }
    }
    localStreamRef.current?.getVideoTracks().forEach((tr) => {
      tr.enabled = next;
    });
    setCamEnabled(next);
    emitWs('media:state', { audioEnabled: micEnabled, videoEnabled: next, screenSharing });
  };

  const toggleAudioOnly = () => {
    const next = !audioOnly;
    setAudioOnly(next);
    if (next) {
      localStreamRef.current?.getVideoTracks().forEach((tr) => {
        tr.enabled = false;
      });
      setCamEnabled(false);
    }
    Object.values(remoteStreams).forEach((s) => {
      s.getVideoTracks().forEach((tr) => {
        tr.enabled = !next;
      });
    });
    emitWs('media:state', { audioEnabled: micEnabled, videoEnabled: !next && camEnabled, screenSharing });
  };

  const toggleScreenShare = async () => {
    if (screenSharing) {
      screenStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      screenStreamRef.current = null;
      setScreenSharing(false);
      // Restore camera track to peers if enabled
      void syncTrackToPeers(localStreamRef.current?.getVideoTracks()[0] ?? null, localStreamRef.current, 'video');
      emitWs('media:state', { audioEnabled: micEnabled, videoEnabled: camEnabled && !audioOnly, screenSharing: false });
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      showNotice(isFa ? 'این مرورگر اشتراک صفحه رو پشتیبانی نمی‌کنه.' : 'Screen sharing is unavailable in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      screenStreamRef.current = stream;
      setScreenSharing(true);
      setStageTab('video');
      if (screenVideoRef.current) {
        screenVideoRef.current.srcObject = stream;
      }
      const screenTrack = stream.getVideoTracks()[0];
      if (screenTrack) {
        void syncTrackToPeers(screenTrack, stream);
        screenTrack.onended = () => {
          setScreenSharing(false);
          screenStreamRef.current = null;
          void syncTrackToPeers(localStreamRef.current?.getVideoTracks()[0] ?? null, localStreamRef.current, 'video');
          emitWs('media:state', { audioEnabled: micEnabled, videoEnabled: camEnabled && !audioOnly, screenSharing: false });
        };
      }
      emitWs('media:state', { audioEnabled: micEnabled, videoEnabled: camEnabled && !audioOnly, screenSharing: true });
    } catch {
      showNotice(isFa ? 'اشتراک صفحه لغو شد.' : 'Screen sharing canceled or blocked.');
    }
  };

  const handleLeaveRoom = () => {
    localStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    screenStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    recordingFallbackStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    aiStandaloneStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    peerConnectionsRef.current.forEach((pc) => pc.close());
    peerConnectionsRef.current.clear();
    peerStateRef.current.clear();
    remoteMediaRef.current.clear();
    wsRef.current?.close();
    navigate(firebaseUser ? '/dashboard' : '/');
  };

  const handleEndSessionForAll = async () => {
    if (!session) return;
    try {
      const resp = await authFetch(`/api/orgs/${session.organizationId}/sessions/${session.id}/close`, {
        method: 'POST',
      });
      if (resp.ok) {
        setConfirmEndModal(false);
        handleLeaveRoom();
      } else {
        const d = await resp.json().catch(() => ({}));
        showNotice(d.error || (isFa ? 'جلسه بسته نشد. دوباره امتحان کن.' : 'Failed to close session.'));
      }
    } catch {
      showNotice(isFa ? 'ارتباط با سرور قطع شد. اینترنتت رو چک کن.' : 'Network error ending session.');
    }
  };

  const isHostOrMod = me?.role === 'host' || me?.role === 'moderator';

  const handleModerate = async (action: string, participantId?: string, extra?: Record<string, unknown>) => {
    const resp = await roomFetch(`/api/rooms/${sessionId}/moderate`, {
      method: 'POST',
      body: JSON.stringify({ action, participantId, ...extra }),
    });
    if (!resp.ok) {
      const d = await resp.json().catch(() => ({}));
      showNotice(d.error || (isFa ? 'این کار انجام نشد. دوباره امتحان کن.' : 'Moderation action failed.'));
      return;
    }
    void loadRoomState();
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawText = chatInput.trim();
    if (!rawText) return;
    if (wsRef.current?.readyState !== WebSocket.OPEN) {
      showNotice(isFa ? 'اتصال قطعه؛ پیامت نرفت. چند لحظه صبر کن.' : 'Reconnecting — message not sent.');
      return;
    }
    let bodyToSend = rawText;
    if (e2eeKeyRef.current) {
      try {
        bodyToSend = await encryptRoomText(e2eeKeyRef.current, rawText);
      } catch {
        showNotice(isFa ? 'پیام رمز نشد؛ دوباره بفرست.' : 'Encryption error.');
        return;
      }
    }
    emitWs('chat:send', {
      body: bodyToSend,
      recipientKey: chatRecipientKey || null,
    });
    setChatInput('');
  };

  const handleSubmitQa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qaInput.trim()) return;
    const resp = await roomFetch(`/api/rooms/${sessionId}/qa`, {
      method: 'POST',
      body: JSON.stringify({ questionText: qaInput.trim(), isAnonymous: qaAnonymous }),
    });
    if (!resp.ok) {
      const d = await resp.json().catch(() => ({}));
      showNotice(d.error || (isFa ? 'سؤالت ارسال نشد.' : 'Unable to submit question.'));
      return;
    }
    setQaInput('');
    void loadRoomState();
  };

  const handleUpdateQa = async (qaId: string, payload: Record<string, unknown>) => {
    const resp = await roomFetch(`/api/rooms/${sessionId}/qa/${qaId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    if (!resp.ok) {
      const d = await resp.json().catch(() => ({}));
      showNotice(d.error || (isFa ? 'سؤال به‌روز نشد.' : 'Unable to update question.'));
      return;
    }
    if (payload.status === 'answered') {
      setQaAnswerDrafts((prev) => ({ ...prev, [qaId]: '' }));
    }
    void loadRoomState();
  };

  const handleCreatePoll = async (e: React.FormEvent) => {
    e.preventDefault();
    setPollFormError('');
    const opts = pollOptionsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!pollQuestion.trim() || opts.length < 2) {
      setPollFormError(isFa ? 'یه سؤال بنویس و حداقل دو تا گزینه بذار.' : 'Enter a question and at least 2 options.');
      return;
    }
    const safeCorrectIdx = pollIsQuiz ? Math.min(Math.max(0, pollCorrectIdx), opts.length - 1) : null;
    const resp = await roomFetch(`/api/rooms/${sessionId}/polls`, {
      method: 'POST',
      body: JSON.stringify({
        question: pollQuestion.trim(),
        options: opts,
        allowMultiple: pollAllowMulti,
        isQuiz: pollIsQuiz,
        correctOptionIndex: safeCorrectIdx,
        timerSeconds: pollTimer ? Number(pollTimer) : null,
      }),
    });
    if (!resp.ok) {
      const d = await resp.json().catch(() => ({}));
      setPollFormError(d.error || (isFa ? 'نظرسنجی ساخته نشد.' : 'Unable to create poll.'));
      return;
    }
    setPollQuestion('');
    setPollOptionsText('');
    setPollAllowMulti(false);
    setPollIsQuiz(false);
    setPollCorrectIdx(0);
    setPollTimer('');
    void loadRoomState();
  };

  const handleVotePoll = async (poll: PollItem, optIdx: number) => {
    const current = poll.mySelection || [];
    const next = poll.allowMultiple
      ? current.includes(optIdx)
        ? current.filter((i) => i !== optIdx)
        : [...current, optIdx]
      : [optIdx];
    if (next.length === 0) return;
    const resp = await roomFetch(`/api/rooms/${sessionId}/polls/${poll.id}/vote`, {
      method: 'POST',
      body: JSON.stringify({ selectedIndexes: next }),
    });
    if (!resp.ok) {
      const d = await resp.json().catch(() => ({}));
      showNotice(d.error || (isFa ? 'رأیت ثبت نشد.' : 'Unable to submit vote.'));
      return;
    }
    void loadRoomState();
  };

  const handleUploadFiles = async (files: FileList | File[]) => {
    const queue = Array.from(files);
    if (!queue.length) return;
    setFileError('');
    const maxBytes = 25 * 1024 * 1024;
    const allowed = /\.(pdf|png|jpe?g|webp)$/i;
    const invalid = queue.filter((file) => !allowed.test(file.name) || file.size > maxBytes || file.size === 0);
    if (invalid.length) {
      setFileError(isFa
        ? `این فایل‌ها قابل آپلود نیستند (فرمت نامعتبر یا بیش از ۲۵ مگابایت): ${invalid.map((file) => file.name).join('، ')}`
        : `These files are unsupported, empty, or larger than 25 MB: ${invalid.map((file) => file.name).join(', ')}`);
    }
    const valid = queue.filter((file) => allowed.test(file.name) && file.size > 0 && file.size <= maxBytes);
    if (!valid.length) return;
    setUploadingFiles(true);
    setUploadProgress({ completed: 0, total: valid.length });
    const failures: string[] = [];
    try {
      for (let index = 0; index < valid.length; index += 1) {
        const file = valid[index];
        const fd = new FormData();
        fd.append('file', file);
        fd.append('visibility', uploadVisibility);
        fd.append('allowDownload', String(uploadAllowDownload));
        try {
          const response = await roomFetch(`/api/rooms/${sessionId}/files`, { method: 'POST', body: fd });
          const data = await response.json().catch(() => ({}));
          if (!response.ok) failures.push(`${file.name}: ${data.error || 'Upload failed.'}`);
        } catch {
          failures.push(`${file.name}: ${isFa ? 'خطای ارتباط با سرور' : 'Network error'}`);
        }
        setUploadProgress({ completed: index + 1, total: valid.length });
      }
      if (failures.length) setFileError((current) => [current, ...failures].filter(Boolean).join('\n'));
      void loadRoomState();
    } finally {
      setUploadingFiles(false);
    }
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.currentTarget.files ?? []);
    e.currentTarget.value = '';
    if (files.length) await handleUploadFiles(files);
  };

  const handleOpenAsset = async (asset: RoomAsset) => {
    if (asset.mimeType === 'application/pdf') {
      if (asset.visibility !== 'room_shared') {
        const resp = await roomFetch(`/api/rooms/${sessionId}/files/${asset.id}/view-url`);
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || !data.url) {
          showNotice(data.error || (isFa ? 'فایل باز نشد.' : 'Unable to open file.'));
          return;
        }
        setActiveFilePreview({ asset, url: data.url });
        setStageTab('file');
        return;
      }
      if (!isHostOrMod) {
        if (session?.activeDocumentAssetId === asset.id) setStageTab('file');
        else showNotice(isFa ? 'مدرس باید این فایل را برای کلاس ارائه کند.' : 'The presenter must start this PDF for the room.');
        return;
      }
      if (wsRef.current?.readyState !== WebSocket.OPEN) {
        showNotice(isFa ? 'اتصال کلاس برقرار نیست؛ دوباره تلاش کن.' : 'Class connection is not ready. Please retry.');
        return;
      }
      setActiveFilePreview(null);
      emitWs('presentation:open', { assetId: asset.id });
      setStageTab('file');
      return;
    }

    const resp = await roomFetch(`/api/rooms/${sessionId}/files/${asset.id}/view-url`);
    if (!resp.ok) {
      const d = await resp.json().catch(() => ({}));
      showNotice(d.error || (isFa ? 'فایل باز نشد.' : 'Unable to open file.'));
      return;
    }
    const data = await resp.json();
    setActiveFilePreview({ asset, url: data.url });
    setStageTab('file');
  };

  const handleUploadWhiteboardBackdrop = async (file: File): Promise<string | null> => {
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('visibility', 'room_shared');
      fd.append('allowDownload', 'true');
      const uploadResp = await roomFetch(`/api/rooms/${sessionId}/files`, { method: 'POST', body: fd });
      if (!uploadResp.ok) return null;
      const uploadData = await uploadResp.json();
      const assetId = uploadData.asset?.id;
      if (!assetId) return null;
      const urlResp = await roomFetch(`/api/rooms/${sessionId}/files/${assetId}/signed-url`);
      if (!urlResp.ok) return null;
      const urlData = await urlResp.json();
      void loadRoomState();
      return urlData.url || null;
    } catch {
      return null;
    }
  };

  const handleCreateBreakouts = async (e: React.FormEvent) => {
    e.preventDefault();
    const names = breakoutNamesText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if (names.length === 0) {
      showNotice(isFa ? 'حداقل یه اسم برای گروه‌ها بنویس.' : 'Enter at least one breakout room name.');
      return;
    }
    const resp = await roomFetch(`/api/rooms/${sessionId}/breakouts`, {
      method: 'POST',
      body: JSON.stringify({ names, autoAssign: breakoutAutoAssign }),
    });
    if (!resp.ok) {
      const d = await resp.json().catch(() => ({}));
      showNotice(d.error || 'Unable to create breakouts.');
    } else {
      void loadRoomState();
    }
  };

  // Manual Recording start/stop -> always produces MP4
  const handleToggleRecording = async () => {
    setRecordingMsg('');
    if (activeRecording) {
      setRecordingBusy(true);
      try {
        const rec = mediaRecorderRef.current;
        const mimeUsed = rec?.mimeType || 'video/webm';
        let blob: Blob | null = null;
        if (rec && rec.state !== 'inactive') {
          blob = await new Promise<Blob>((resolve) => {
            rec.onstop = () => resolve(new Blob(recordedChunksRef.current, { type: mimeUsed }));
            rec.stop();
          });
        } else if (recordedChunksRef.current.length > 0) {
          blob = new Blob(recordedChunksRef.current, { type: mimeUsed });
        }

        recordingFallbackStreamRef.current?.getTracks().forEach((tr) => tr.stop());
        recordingFallbackStreamRef.current = null;

        const fd = new FormData();
        fd.append('recordingId', activeRecording.id);
        fd.append(
          'durationSeconds',
          String(Math.max(1, Math.round((Date.now() - recordingStartTimeRef.current) / 1000))),
        );
        if (blob && blob.size > 0) {
          const uploadExt = mimeUsed.includes('mp4') ? 'mp4' : 'webm';
          fd.append('media', blob, `session-${sessionId}.${uploadExt}`);
        }

        const resp = await roomFetch(`/api/rooms/${sessionId}/recording/stop`, { method: 'POST', body: fd });
        const d = await resp.json().catch(() => ({}));
        if (resp.ok && d.recording?.status === 'ready') {
          setRecordingMsg(
            isFa ? 'ضبط شد و فیلم MP4 تو داشبوردت ذخیره شد.' : 'MP4 recording saved to dashboard library.',
          );
        } else {
          setRecordingMsg(d.recording?.failureReason || d.error || 'Recording incomplete.');
        }
        setActiveRecording(null);
      } finally {
        setRecordingBusy(false);
      }
      return;
    }

    setRecordingBusy(true);
    try {
      const resp = await roomFetch(`/api/rooms/${sessionId}/recording/start`, {
        method: 'POST',
        body: JSON.stringify({ captureMode: screenSharing ? 'screen_plus_audio' : 'stage_audio_video' }),
      });
      const d = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setRecordingMsg(d.error || 'Recording unavailable on current plan.');
        return;
      }

      let captureStream: MediaStream | null = null;
      if (screenStreamRef.current && screenStreamRef.current.getVideoTracks().length > 0) {
        const mergedTracks: MediaStreamTrack[] = [...screenStreamRef.current.getVideoTracks()];
        const screenAudio = screenStreamRef.current.getAudioTracks();
        const micAudio = localStreamRef.current?.getAudioTracks() ?? [];
        if (screenAudio.length > 0) mergedTracks.push(...screenAudio);
        else if (micAudio.length > 0) mergedTracks.push(...micAudio);
        captureStream = new MediaStream(mergedTracks);
      } else if (localStreamRef.current && localStreamRef.current.getTracks().length > 0) {
        captureStream = localStreamRef.current;
      }

      if (!captureStream || captureStream.getTracks().length === 0) {
        const canvas = document.createElement('canvas');
        canvas.width = 640;
        canvas.height = 360;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#160A1A';
          ctx.fillRect(0, 0, 640, 360);
          ctx.fillStyle = '#F6DBC0';
          ctx.font = '20px sans-serif';
          ctx.fillText(session?.title || 'VornRoom Session', 40, 180);
        }
        captureStream = canvas.captureStream(5);
        recordingFallbackStreamRef.current = captureStream;
      }
      const mimeType = pickRecorderMime([
        'video/mp4;codecs=avc1,mp4a.40.2',
        'video/mp4;codecs=avc1',
        'video/mp4',
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm',
      ]);
      const recorder = mimeType ? new MediaRecorder(captureStream, { mimeType }) : new MediaRecorder(captureStream);
      recordedChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };
      recorder.start(1000);
      mediaRecorderRef.current = recorder;
      recordingStartTimeRef.current = Date.now();
      setActiveRecording(d.recording);
    } catch (err) {
      setRecordingMsg(err instanceof Error ? err.message : 'Unable to start browser recorder.');
    } finally {
      setRecordingBusy(false);
    }
  };

  // AI Clip & Summary
  const handleToggleAiAudioClip = async () => {
    setAiError('');
    if (aiClipRecording && aiRecorderRef.current) {
      setAiBusy(true);
      try {
        const rec = aiRecorderRef.current;
        const mimeUsed = rec.mimeType || 'audio/webm';
        const blob = await new Promise<Blob>((resolve) => {
          rec.onstop = () => resolve(new Blob(aiChunksRef.current, { type: mimeUsed }));
          rec.stop();
        });
        aiStandaloneStreamRef.current?.getTracks().forEach((tr) => tr.stop());
        aiStandaloneStreamRef.current = null;
        setAiClipRecording(false);
        const fd = new FormData();
        fd.append('audio', blob, 'speech-clip.webm');
        fd.append('locale', locale);
        const resp = await roomFetch(`/api/rooms/${sessionId}/ai/transcribe`, { method: 'POST', body: fd });
        const d = await resp.json().catch(() => ({}));
        if (!resp.ok) throw new Error(d.error || 'Transcription failed');
        await loadRoomState();
      } catch (err: unknown) {
        setAiError(err instanceof Error ? err.message : 'Transcription error');
      } finally {
        setAiBusy(false);
      }
      return;
    }

    try {
      let audioStream: MediaStream;
      if (localStreamRef.current && localStreamRef.current.getAudioTracks().length > 0) {
        audioStream = new MediaStream(localStreamRef.current.getAudioTracks());
      } else {
        audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        aiStandaloneStreamRef.current = audioStream;
      }
      const mimeType = pickRecorderMime(['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']);
      const rec = mimeType ? new MediaRecorder(audioStream, { mimeType }) : new MediaRecorder(audioStream);
      aiChunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) aiChunksRef.current.push(ev.data);
      };
      rec.start(500);
      aiRecorderRef.current = rec;
      setAiClipRecording(true);
    } catch (err: unknown) {
      setAiError(
        err instanceof Error
          ? err.message
          : isFa
            ? 'برای ضبط صدا، دسترسی میکروفون لازمه.'
            : 'Microphone unavailable for recording clip.',
      );
    }
  };

  const handleUploadAudioForTranscribe = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setAiBusy(true);
    setAiError('');
    try {
      const fd = new FormData();
      fd.append('audio', file);
      fd.append('locale', locale);
      const resp = await roomFetch(`/api/rooms/${sessionId}/ai/transcribe`, { method: 'POST', body: fd });
      const d = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(d.error || 'Transcription provider failed');
      await loadRoomState();
    } catch (err: unknown) {
      setAiError(err instanceof Error ? err.message : 'Unable to transcribe audio');
    } finally {
      setAiBusy(false);
    }
  };

  const handleRunAiAnalysis = async () => {
    setAiBusy(true);
    setAiError('');
    try {
      const resp = await roomFetch(`/api/rooms/${sessionId}/ai/analyze`, {
        method: 'POST',
        body: JSON.stringify({ transcriptOverride: aiNotesOverride.trim(), locale }),
      });
      const d = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(d.error || 'AI analysis failed');
      await loadRoomState();
    } catch (err: unknown) {
      setAiError(err instanceof Error ? err.message : 'AI analysis error');
    } finally {
      setAiBusy(false);
    }
  };

  const joinedParticipants = useMemo(
    () => participants.filter((p) => p.status === 'joined'),
    [participants],
  );
  const waitingParticipants = useMemo(
    () => participants.filter((p) => p.status === 'waiting'),
    [participants],
  );
  const raisedHands = useMemo(
    () => joinedParticipants.filter((p) => p.handRaised),
    [joinedParticipants],
  );

  // Loading / Error screens
  if (infoLoading) {
    return (
      <div className="relative min-h-screen bg-[var(--fv-canvas)] flex items-center justify-center p-6 overflow-hidden">
        <DuskAmbientOrbs />
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          className="relative z-10 fv-glass rounded-[22px] p-8 text-sm text-[var(--fv-muted)] flex flex-col items-center gap-3"
        >
          <span dir="ltr" className="font-vorn-wordmark text-3xl">{t.brand}</span>
          <span>{isFa ? 'دارم اتاق رو آماده می‌کنم…' : 'Loading room details...'}</span>
        </motion.div>
      </div>
    );
  }

  if (infoError || !roomInfo || roomInfo.status !== 'active' || roomInfo.orgDisabled) {
    return (
      <div className="relative min-h-screen bg-[var(--fv-canvas)] flex items-center justify-center p-6 overflow-hidden">
        <DuskAmbientOrbs />
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="relative z-10 fv-glass max-w-md w-full rounded-[26px] p-8 text-center space-y-4"
        >
          <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
          <h1 className="text-xl font-bold">
            {isFa ? 'این اتاق الان باز نیست' : 'Session Unavailable'}
          </h1>
          <p className="text-sm text-[var(--fv-muted)]">
            {infoError ||
              (roomInfo?.status === 'closed'
                ? isFa
                  ? 'این جلسه تموم شده و لینکش دیگه کار نمی‌کنه.'
                  : 'This session has ended.'
                : isFa
                  ? 'فعلاً نمی‌شه وارد این اتاق شد.'
                  : 'Room access is currently disabled.')}
          </p>
          <button
            type="button"
            onClick={() => navigate(firebaseUser ? '/dashboard' : '/')}
            className="h-11 px-6 rounded-[12px] vd-btn-primary text-sm font-semibold cursor-pointer"
          >
            {isFa ? 'برگرد' : 'Go Back'}
          </button>
        </motion.div>
      </div>
    );
  }

  if (kickedMessage) {
    return (
      <div className="relative min-h-screen bg-[var(--fv-canvas)] flex items-center justify-center p-6 overflow-hidden">
        <DuskAmbientOrbs />
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="relative z-10 fv-glass max-w-md w-full rounded-[26px] p-8 text-center space-y-4"
        >
          <PhoneOff className="w-10 h-10 text-[#935073] dark:text-[#F6DBC0] mx-auto" />
          <h1 className="text-xl font-bold">{kickedMessage}</h1>
          <button
            type="button"
            onClick={() => navigate(firebaseUser ? '/dashboard' : '/')}
            className="h-11 px-6 rounded-[12px] vd-btn-primary text-sm font-semibold cursor-pointer"
          >
            {firebaseUser ? t.dashboard : t.navHome}
          </button>
        </motion.div>
      </div>
    );
  }

  // PRE-JOIN LOBBY / DEVICE TEST
  if (!roomToken) {
    const needsAuthFirst =
      (!firebaseUser || isGuest) && (roomInfo.joinPolicy === 'authenticated' || !roomInfo.guestEnabled);

    return (
      <div className="relative min-h-screen bg-[var(--fv-canvas)] text-[var(--fv-ink)] flex flex-col overflow-x-clip">
        <DuskAmbientOrbs />
        <header className="relative z-10 px-6 py-4 flex items-center justify-between border-b border-[var(--fv-border)] fv-glass">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate('/')}
              dir="ltr"
              className="inline-flex items-center gap-2 cursor-pointer"
            >
              <VornLogoIcon size="xs" />
              <span className="font-vorn-wordmark text-[26px] leading-none">{t.brand}</span>
            </button>
            <span className="text-[var(--fv-border-strong)]">·</span>
            {roomInfo.orgLogoUrl && (
              <img
                src={roomInfo.orgLogoUrl}
                alt={roomInfo.orgName}
                className="h-7 w-7 rounded-[8px] object-cover border border-[var(--fv-border)]"
              />
            )}
            <span className="font-semibold text-sm truncate">{roomInfo.orgName}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setLocale(locale === 'fa' ? 'en' : 'fa')}
              className="h-9 px-3 rounded-[10px] fv-glass-blue text-xs inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{locale === 'fa' ? 'EN' : 'فا'}</span>
            </button>
            <button
              type="button"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              className="h-9 w-9 rounded-[10px] fv-glass-blue inline-flex items-center justify-center cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main className="relative z-10 flex-1 max-w-5xl w-full mx-auto px-4 py-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          {/* Device preview card */}
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
            className="lg:col-span-7 space-y-4"
          >
            <div className="relative aspect-video rounded-[26px] overflow-hidden bg-[#1C0E21] border border-[var(--fv-border-strong)] shadow-2xl flex items-center justify-center">
              {!audioOnly && camEnabled ? (
                <video
                  ref={(el) => {
                    previewVideoRef.current = el;
                    if (el && localStreamRef.current && el.srcObject !== localStreamRef.current) {
                      el.srcObject = localStreamRef.current;
                    }
                  }}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover scale-x-[-1]"
                />
              ) : (
                <div className="text-center text-[#F8F4E9] space-y-2 p-6">
                  {audioOnly ? (
                    <Volume2 className="w-10 h-10 mx-auto text-[#F6DBC0]" />
                  ) : (
                    <VideoOff className="w-10 h-10 mx-auto text-[#F6DBC0]" />
                  )}
                  <div className="text-sm font-medium">
                    {audioOnly
                      ? isFa
                        ? 'حالت «فقط صدا» روشنه'
                        : 'Audio-Only Mode Active'
                      : isFa
                        ? 'دوربین خاموشه'
                        : 'Camera Preview Off'}
                  </div>
                </div>
              )}

              <div className="absolute bottom-3 start-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const next = !micEnabled;
                    localStreamRef.current?.getAudioTracks().forEach((tr) => {
                      tr.enabled = next;
                    });
                    setMicEnabled(next);
                  }}
                  className={`h-9 px-3 rounded-[10px] text-xs font-medium inline-flex items-center gap-1.5 backdrop-blur-md cursor-pointer ${
                    micEnabled ? 'bg-black/55 text-white border border-white/15' : 'bg-rose-600 text-white'
                  }`}
                >
                  {micEnabled ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                  <span>{micEnabled ? (isFa ? 'میکروفون روشن' : 'Mic On') : isFa ? 'بی‌صدا' : 'Muted'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (audioOnly) setAudioOnly(false);
                    const next = audioOnly ? true : !camEnabled;
                    localStreamRef.current?.getVideoTracks().forEach((tr) => {
                      tr.enabled = next;
                    });
                    setCamEnabled(next);
                  }}
                  className={`h-9 px-3 rounded-[10px] text-xs font-medium inline-flex items-center gap-1.5 backdrop-blur-md cursor-pointer ${
                    camEnabled && !audioOnly ? 'bg-black/55 text-white border border-white/15' : 'bg-rose-600 text-white'
                  }`}
                >
                  {camEnabled && !audioOnly ? <Video className="w-3.5 h-3.5" /> : <VideoOff className="w-3.5 h-3.5" />}
                  <span>{camEnabled && !audioOnly ? (isFa ? 'دوربین روشن' : 'Cam On') : isFa ? 'دوربین خاموش' : 'Cam Off'}</span>
                </button>
              </div>
            </div>

            {deviceWarning && (
              <div className="rounded-[14px] p-3 fv-glass-blue border border-amber-400/40 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{deviceWarning}</span>
              </div>
            )}

            {/* Live Mic Level & Selectors */}
            <div className="fv-glass rounded-[22px] p-5 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-2 text-xs font-medium">
                  <Mic className="w-4 h-4 text-[#935073] dark:text-[#F6DBC0]" />
                  <span>{isFa ? 'تست میکروفون' : 'Live Microphone Meter'}</span>
                </div>
                <span className="text-xs font-mono-tabular text-[var(--fv-muted)]">
                  {formatNumber(micLevel, locale)}%
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#502D55] via-[#935073] to-[#F6DBC0] transition-all duration-100"
                  style={{ width: `${micLevel}%` }}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <select
                  aria-label="Microphone"
                  value={selectedMicId}
                  onChange={(e) => setSelectedMicId(e.target.value)}
                  className="h-10 px-3 rounded-[10px] vd-surface-input"
                >
                  <option value="">{isFa ? 'میکروفون پیش‌فرض' : 'Default Mic'}</option>
                  {audioInputs.map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId}>
                      {d.label || `Mic ${i + 1}`}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Camera"
                  value={selectedCamId}
                  onChange={(e) => setSelectedCamId(e.target.value)}
                  className="h-10 px-3 rounded-[10px] vd-surface-input"
                >
                  <option value="">{isFa ? 'دوربین پیش‌فرض' : 'Default Camera'}</option>
                  {videoInputs.map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId}>
                      {d.label || `Cam ${i + 1}`}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Speaker"
                  value={selectedSpeakerId}
                  onChange={(e) => setSelectedSpeakerId(e.target.value)}
                  className="h-10 px-3 rounded-[10px] vd-surface-input"
                >
                  <option value="">{isFa ? 'بلندگوی پیش‌فرض' : 'Default Speaker'}</option>
                  {audioOutputs.map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId}>
                      {d.label || `Speaker ${i + 1}`}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-between gap-3 pt-1 border-t border-[var(--fv-border)]">
                <span className="text-[11px] text-[var(--fv-muted)]">
                  {isFa ? 'لپ‌تاپت قدیمیه یا اینترنتت ضعیفه؟ حالت کم‌مصرف رو انتخاب کن.' : 'On older laptops or weak networks, pick Low power.'}
                </span>
                <PerformanceModeSelect compact />
              </div>
            </div>
          </motion.div>

          {/* Join form card */}
          <motion.form
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, delay: 0.05 }}
            onSubmit={handleJoinRoom}
            className="lg:col-span-5 fv-glass rounded-[26px] p-7 space-y-5"
          >
            <div className="space-y-1.5">
              <div className="text-xs text-[#935073] dark:text-[#F6DBC0] font-semibold">
                {roomInfo.template} · {isFa ? `ظرفیت ${formatNumber(roomInfo.maxParticipants, 'fa')} نفر` : `${roomInfo.maxParticipants} seats`}
              </div>
              <h1 className="text-2xl font-bold">{roomInfo.title}</h1>
              {roomInfo.description && (
                <p className="text-sm text-[var(--fv-muted)]">{roomInfo.description}</p>
              )}
            </div>

            {needsAuthFirst && !ticketCodeInput ? (
              <div className="space-y-4 pt-2">
                <div className="rounded-[12px] p-3.5 fv-glass-blue text-xs leading-relaxed">
                  {isFa
                    ? 'برای ورود به این اتاق، اول باید وارد حسابت بشی.'
                    : 'Please sign in to join this session.'}
                </div>
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="w-full h-12 rounded-[12px] vd-btn-primary font-semibold text-sm cursor-pointer"
                >
                  {t.signIn}
                </button>
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium">
                    {isFa ? 'اسمی که تو اتاق دیده می‌شه' : 'Your display name'}
                  </label>
                  <input
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={isFa ? 'اسم و فامیلی' : 'Your name...'}
                    className="w-full h-11 px-4 rounded-[12px] vd-surface-input text-sm"
                  />
                </div>

                {roomInfo.joinPolicy === 'password' && !ticketCodeInput && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium">
                      {isFa ? 'رمز اتاق' : 'Room Passcode'}
                    </label>
                    <input
                      required
                      type="password"
                      value={passcode}
                      onChange={(e) => setPasscode(e.target.value)}
                      className="w-full h-11 px-4 rounded-[12px] vd-surface-input text-sm"
                    />
                  </div>
                )}

                {(roomInfo.hasTickets || roomInfo.publicRegistrationEnabled || ticketCodeInput) && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <label className="font-medium">
                        {isFa ? 'کد بلیط وبینار (اگه بلیط داری)' : 'Webinar Ticket Code (optional)'}
                      </label>
                      {roomInfo.publicRegistrationEnabled && !ticketCodeInput && (
                        <button
                          type="button"
                          onClick={() => navigate(`/webinars?event=${sessionId}`)}
                          className="text-[#935073] dark:text-[#F6DBC0] font-semibold hover:underline cursor-pointer"
                        >
                          {isFa ? 'بلیط ندارم؛ بگیرم' : 'Get Ticket'}
                        </button>
                      )}
                    </div>
                    <input
                      dir="ltr"
                      value={ticketCodeInput}
                      onChange={(e) => setTicketCodeInput(e.target.value.toUpperCase())}
                      placeholder="VR-XXXXXXXX"
                      className="w-full h-10 px-3 rounded-[10px] vd-surface-input text-xs font-mono-tabular"
                    />
                  </div>
                )}

                <label className="flex items-center gap-2.5 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={audioOnly}
                    onChange={(e) => setAudioOnly(e.target.checked)}
                    className="rounded border-[var(--fv-border-strong)]"
                  />
                  <span>
                    {isFa
                      ? 'فقط صدا (برای اینترنت ضعیف)'
                      : 'Join in Low-Bandwidth Audio-Only Mode'}
                  </span>
                </label>

                {joinError && <div className="text-xs text-rose-500">{joinError}</div>}

                <motion.button
                  whileTap={{ scale: 0.98 }}
                  type="submit"
                  disabled={joining}
                  className="w-full h-12 rounded-[12px] vd-btn-primary font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <span>{joining ? (isFa ? 'دارم وارد می‌شم…' : 'Joining...') : t.joinRoom}</span>
                  <ArrowRight className={`w-4 h-4 ${isFa ? 'rotate-180' : ''}`} />
                </motion.button>
              </>
            )}
          </motion.form>
        </main>
      </div>
    );
  }

  // WAITING LOBBY
  if (waitingInLobby) {
    return (
      <div className="relative min-h-screen bg-[var(--fv-canvas)] flex items-center justify-center p-6 overflow-hidden">
        <DuskAmbientOrbs />
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          className="relative z-10 fv-glass max-w-md w-full rounded-[26px] p-8 text-center space-y-5"
        >
          <span dir="ltr" className="font-vorn-wordmark text-3xl block">{t.brand}</span>
          <div className="w-12 h-12 rounded-[16px] fv-glass-blue text-[#935073] dark:text-[#F6DBC0] flex items-center justify-center mx-auto">
            <Users className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold">{session?.title}</h1>
          <p className="text-sm text-[var(--fv-muted)] leading-relaxed">
            {isFa
              ? 'تو صف انتظاری. به‌محض اینکه میزبان تأییدت کنه، خودکار وارد می‌شی.'
              : 'You are in the waiting lobby. Once admitted, the room opens automatically.'}
          </p>
          <button
            type="button"
            onClick={handleLeaveRoom}
            className="h-10 px-5 rounded-[10px] fv-glass-blue text-xs font-medium cursor-pointer"
          >
            {t.leaveRoom}
          </button>
        </motion.div>
      </div>
    );
  }

  const canDrawWhiteboard = Boolean(isHostOrMod || me?.canDrawWhiteboard);
  const myBreakout = breakouts.find((b) => b.id === me?.breakoutRoomId);
  const visibleStageParticipants = myBreakout
    ? joinedParticipants.filter((p) => p.breakoutRoomId === myBreakout.id)
    : joinedParticipants.filter((p) => !p.breakoutRoomId);

  const stageCapParticipants = visibleStageParticipants;

  const gridCounts = computeAdaptiveGrid(
    cameraBoxSize.width,
    cameraBoxSize.height,
    Math.max(1, stageCapParticipants.length),
  );
  const compactTile = stageCapParticipants.length > 6;
  const speakerStripCount = Math.max(1, stageCapParticipants.length - 1);
  const speakerStripRows = speakerStripCount > 8 ? Math.ceil(speakerStripCount / 8) : 1;
  const speakerStripCols = Math.ceil(speakerStripCount / speakerStripRows);

  return (
    <div className="relative h-[100dvh] max-h-[100dvh] flex flex-col bg-[var(--fv-canvas)] text-[var(--fv-ink)] overflow-hidden">
      <DuskAmbientOrbs />

      {/* Room Header */}
      <header className="relative z-30 h-14 shrink-0 px-2.5 sm:px-5 border-b border-[var(--fv-border)] fv-glass flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <VornLogoIcon size="xs" />
          {orgMeta?.logoUrl && (
            <img
              src={orgMeta.logoUrl}
              alt={orgMeta.name}
              className="h-7 w-7 rounded-[7px] object-cover border border-[var(--fv-border)] shrink-0 hidden sm:block"
            />
          )}
          <div className="min-w-0">
            <div className="font-bold text-sm truncate flex items-center gap-2">
              <span dir="ltr" className="hidden md:inline font-vorn-wordmark text-xl leading-none shrink-0">{t.brand}</span>
              <span className="hidden md:inline text-[var(--fv-muted)]">·</span>
              <span className="truncate">{session?.title}</span>
            </div>
            <div className="text-[11px] text-[var(--fv-muted)] flex items-center gap-1.5">
              <span>{orgMeta?.name}</span>
              <span>·</span>
              <span className="font-mono-tabular">{formatDuration(elapsedSeconds, locale)}</span>
              <span>·</span>
              <span className="font-mono-tabular">
                {formatNumber(joinedParticipants.length, locale)}/{formatNumber(session?.maxParticipants ?? 500, locale)}
              </span>
            </div>
          </div>

          {me?.role === 'host' && (roomInfo?.template === 'hybrid' || session?.template === 'hybrid') && (
            <select
              aria-label="Switch hybrid mode"
              value={session?.template || 'hybrid'}
              onChange={(e) => void handleModerate('switch_mode', undefined, { mode: e.target.value })}
              className="hidden md:block h-8 px-2.5 rounded-[8px] vd-surface-input text-xs font-medium"
            >
              <option value="hybrid">{isFa ? 'ترکیبی' : 'Hybrid Mode'}</option>
              <option value="class">{isFa ? 'کلاس' : 'Switch to Class'}</option>
              <option value="webinar">{isFa ? 'وبینار' : 'Switch to Webinar'}</option>
              <option value="meeting">{isFa ? 'جلسه' : 'Switch to Meeting'}</option>
            </select>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {activeRecording && (
            <div
              role="status"
              className="h-8 px-2.5 rounded-[8px] bg-rose-600 text-white text-xs font-medium inline-flex items-center gap-1.5"
            >
              <Radio className="w-3.5 h-3.5" />
              <span>{isFa ? 'ضبط' : 'REC'}</span>
            </div>
          )}

          {session?.aiConsentEnabled && (
            <div className="hidden sm:inline-flex h-8 px-2.5 rounded-[8px] fv-glass-blue text-[#502D55] dark:text-[#F6DBC0] text-xs font-medium items-center gap-1">
              <Sparkles className="w-3.5 h-3.5" />
              <span>{isFa ? 'هوش مصنوعی' : 'AI Active'}</span>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(`${window.location.origin}/room/${sessionId}`);
              setCopiedInvite(true);
              setTimeout(() => setCopiedInvite(false), 1800);
            }}
            className="hidden sm:inline-flex h-8 px-2.5 rounded-[8px] fv-glass-blue text-xs items-center gap-1.5 cursor-pointer"
          >
            {copiedInvite ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Clipboard className="w-3.5 h-3.5" />}
            <span>{isFa ? 'کپی لینک' : 'Invite Link'}</span>
          </button>

          <button
            type="button"
            onClick={() => setSecurityModalOpen(true)}
            title={isFa ? 'امنیت و رمزنگاری جلسه' : 'Session Encryption & Security'}
            className={`h-8 px-2.5 rounded-[8px] border text-xs inline-flex items-center gap-1.5 cursor-pointer fv-glass-blue ${
              e2eeKey
                ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'border-[#935073]/35 text-[var(--fv-ink)]'
            }`}
          >
            {e2eeKey ? <Lock className="w-3.5 h-3.5 text-emerald-500" /> : <ShieldCheck className="w-3.5 h-3.5 text-[#935073] dark:text-[#F6DBC0]" />}
            <span className="hidden lg:inline">
              {e2eeKey ? (isFa ? 'E2EE فعال' : 'E2EE Lock') : isFa ? 'رمزنگاری' : 'Encrypted'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowDiagnostics(!showDiagnostics)}
            title={isFa ? 'وضعیت اتصال' : 'Network Diagnostics'}
            className={`h-8 px-2 rounded-[8px] border text-xs inline-flex items-center gap-1 cursor-pointer fv-glass-blue ${
              wsStatus === 'connected'
                ? 'border-emerald-400/50 text-emerald-700 dark:text-emerald-300'
                : 'border-amber-400/50 text-amber-700 dark:text-amber-300'
            }`}
          >
            {wsStatus === 'connected' ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
            <span className="hidden md:inline">
              {wsStatus === 'connected'
                ? isFa
                  ? 'متصل'
                  : 'Connected'
                : isFa
                  ? 'دارم وصل می‌شم…'
                  : 'Reconnecting'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            aria-label="Theme"
            className="h-8 w-8 rounded-[8px] fv-glass-blue inline-flex items-center justify-center cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => setLocale(locale === 'fa' ? 'en' : 'fa')}
            className="h-8 px-2 rounded-[8px] fv-glass-blue text-xs cursor-pointer"
          >
            {locale === 'fa' ? 'EN' : 'فا'}
          </button>

          <button
            type="button"
            onClick={handleLeaveRoom}
            className="h-8 px-3 rounded-[8px] fv-glass-blue text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer hover:brightness-105"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t.leaveRoom}</span>
          </button>

          {me?.role === 'host' && (
            <button
              type="button"
              onClick={() => setConfirmEndModal(true)}
              className="h-8 px-3 rounded-[8px] bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
            >
              <span className="hidden sm:inline">{t.endSession}</span>
              <span className="sm:hidden">{isFa ? 'پایان' : 'End'}</span>
            </button>
          )}
        </div>
      </header>

      {/* Network Diagnostics & Notice Strip */}
      <AnimatePresence>
        {showDiagnostics && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="relative z-10 px-5 py-2 fv-glass-blue border-b border-[var(--fv-border)] text-xs flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex flex-wrap items-center gap-4">
              <span>
                WebSocket: <strong>{wsStatus}</strong>
              </span>
              <span>
                {isFa ? 'کیفیت:' : 'Bandwidth profile:'}{' '}
                <strong>{audioOnly ? (isFa ? 'فقط صدا' : 'Audio-Only') : isFa ? 'عادی' : 'Adaptive AV'}</strong>
              </span>
              {netQuality && (
                <span>
                  {isFa ? 'شبکه:' : 'Network:'}{' '}
                  <strong>
                    {netQuality.downKbps} kbps · {netQuality.rttMs} ms · {netQuality.lossPct}%{' '}
                    {isFa ? 'افت' : 'loss'}
                  </strong>
                </span>
              )}
              <span>
                {isFa ? 'اتصال‌های همتا:' : 'Peer streams:'} {Object.keys(remoteStreams).length}
              </span>
              <PerformanceModeSelect compact />
            </div>
            <button
              type="button"
              onClick={() => setShowDiagnostics(false)}
              className="text-[var(--fv-muted)] hover:text-[var(--fv-ink)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {(activeRecording || session?.aiConsentEnabled || myBreakout || breakoutBanner || roomNotice) && (
        <div className="relative z-10 px-4 py-1.5 fv-glass-blue border-b border-[var(--fv-border)] text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3">
            {activeRecording && (
              <span className="text-rose-600 dark:text-rose-300 font-medium">
                {isFa ? 'جلسه داره ضبط می‌شه' : 'Manual session recording active.'}
              </span>
            )}
            {session?.aiConsentEnabled && (
              <span className="text-[#935073] dark:text-[#F6DBC0] font-medium">{t.privacyConsentNote}</span>
            )}
            {myBreakout && (
              <span className="font-semibold text-[#502D55] dark:text-[#F6DBC0]">
                {isFa ? `گروه «${myBreakout.name}»` : `Breakout Room: ${myBreakout.name}`}
              </span>
            )}
            {breakoutBanner && (
              <span className="font-semibold text-amber-700 dark:text-amber-300">
                {isFa ? 'پیام مدرس:' : 'Broadcast:'} {breakoutBanner}
              </span>
            )}
            {roomNotice && (
              <span className="inline-flex items-center gap-1.5 text-[var(--fv-ink)] font-medium">
                <span>{roomNotice}</span>
                <button type="button" onClick={() => setRoomNotice('')} className="cursor-pointer opacity-70 hover:opacity-100">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
          </div>
          {myBreakout && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  const r = await roomFetch(`/api/rooms/${sessionId}/breakouts/help`, {
                    method: 'POST',
                    body: JSON.stringify({ breakoutRoomId: myBreakout.id }),
                  });
                  if (r.ok) showNotice(isFa ? 'درخواست کمکت رفت برای مدرس.' : 'Help request sent to host.');
                }}
                className="px-2.5 py-1 rounded-[7px] bg-amber-500 text-white font-medium cursor-pointer"
              >
                {isFa ? 'درخواست کمک' : 'Request Help'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const r = await roomFetch(`/api/rooms/${sessionId}/breakouts/assign`, {
                    method: 'POST',
                    body: JSON.stringify({ participantId: me?.id, breakoutRoomId: null }),
                  });
                  if (r.ok) void loadRoomState();
                  else showNotice(isFa ? 'برگشت به اتاق اصلی انجام نشد.' : 'Unable to return to main room.');
                }}
                className="px-2.5 py-1 rounded-[7px] vd-btn-primary font-medium cursor-pointer"
              >
                {isFa ? 'برگشت به اتاق اصلی' : 'Return to Main'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Main Workspace: Stage + Contextual Drawer */}
      <div className="relative z-10 flex-1 min-h-0 flex">
        {/* Central Stage */}
        <section className="flex-1 min-w-0 flex flex-col p-3 sm:p-4 gap-3 overflow-hidden">
          {/* Stage Mode Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1.5 p-1 rounded-[12px] fv-glass">
              <button
                type="button"
                onClick={() => setStageTab('video')}
                className={`relative h-8 px-3 rounded-[9px] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  stageTab === 'video' ? 'text-[#F8F4E9]' : 'text-[var(--fv-ink)]'
                }`}
              >
                {stageTab === 'video' && (
                  <motion.span layoutId="liveStageTab" className="absolute inset-0 rounded-[9px] vd-btn-primary -z-0" />
                )}
                <LayoutGrid className="w-3.5 h-3.5 relative z-10" />
                <span className="relative z-10">{isFa ? 'ویدیو' : 'Video Stage'}</span>
              </button>

              {session?.enabledTools?.['whiteboard'] !== false && (
                <button
                  type="button"
                  onClick={() => setStageTab('whiteboard')}
                  className={`relative h-8 px-3 rounded-[9px] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    stageTab === 'whiteboard' ? 'text-[#F8F4E9]' : 'text-[var(--fv-ink)]'
                  }`}
                >
                  {stageTab === 'whiteboard' && (
                    <motion.span layoutId="liveStageTab" className="absolute inset-0 rounded-[9px] vd-btn-primary -z-0" />
                  )}
                  <PenTool className="w-3.5 h-3.5 relative z-10" />
                  <span className="relative z-10">{isFa ? 'تخته سفید' : 'Whiteboard'}</span>
                </button>
              )}

              {(activeFilePreview || activePresentationAsset) && (
                <button
                  type="button"
                  onClick={() => setStageTab('file')}
                  className={`relative h-8 px-3 rounded-[9px] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    stageTab === 'file' ? 'text-[#F8F4E9]' : 'text-[var(--fv-ink)]'
                  }`}
                >
                  {stageTab === 'file' && (
                    <motion.span layoutId="liveStageTab" className="absolute inset-0 rounded-[9px] vd-btn-primary -z-0" />
                  )}
                  <FileText className="w-3.5 h-3.5 relative z-10" />
                  <span className="truncate max-w-[140px] relative z-10">{activeFilePreview?.asset.filename || activePresentationAsset?.filename}</span>
                </button>
              )}
            </div>

            {stageTab === 'video' && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setLayoutMode(layoutMode === 'grid' ? 'speaker' : 'grid')}
                  className="h-8 px-3 rounded-[9px] fv-glass text-xs font-medium cursor-pointer"
                >
                  {layoutMode === 'grid'
                    ? isFa
                      ? 'نمای سخنران'
                      : 'Speaker View'
                    : isFa
                      ? 'نمای شبکه‌ای'
                      : 'Grid View'}
                </button>
              </div>
            )}
          </div>

          {/* Stage Canvas Content */}
          <div className="relative flex-1 min-h-0 overflow-hidden">
            {stageTab === 'whiteboard' && (
              <WhiteboardCanvas
                ops={wbOps}
                canDraw={canDrawWhiteboard}
                locale={locale}
                authorKey={me?.participantKey || ''}
                remoteDrafts={remoteDrafts}
                remoteLasers={remoteLasers}
                syncedPageIndex={syncedWbPage}
                onEmitOp={(op) =>
                  emitWs('wb:op', {
                    pageIndex: op.pageIndex,
                    objectId: op.objectId,
                    opType: op.opType,
                    data: op.payload,
                  })
                }
                onEmitDraft={(pageIndex: number, objectId: string, shape: BoardShape | null) =>
                  emitWs('wb:draft', {
                    pageIndex,
                    objectId,
                    shape,
                  })
                }
                onEmitLaser={(pageIndex: number, x: number, y: number, active: boolean) =>
                  emitWs('wb:laser', {
                    pageIndex,
                    x,
                    y,
                    active,
                  })
                }
                onEmitPageChange={(pageIndex: number) => {
                  if (isHostOrMod) {
                    emitWs('wb:page', { pageIndex });
                  }
                }}
                onUploadBackdrop={isHostOrMod ? handleUploadWhiteboardBackdrop : undefined}
              />
            )}

            {stageTab === 'file' && (activePresentationAsset || activeFilePreview) && (
              <div className="h-full flex flex-col rounded-[22px] overflow-hidden fv-glass">
                <div className="px-4 py-2 border-b border-[var(--fv-border)] flex items-center justify-between text-xs gap-3">
                  <div className="min-w-0 flex items-center gap-2">
                    <FileText className="w-4 h-4 shrink-0 text-[#935073]" />
                    <span className="font-semibold truncate">{activeFilePreview?.asset.filename || activePresentationAsset?.filename}</span>
                    {activePresentationAsset && !activeFilePreview && <span className="px-2 py-1 rounded-md bg-emerald-500/10 text-emerald-600 whitespace-nowrap">{isFa ? 'ارائه زنده' : 'Live presentation'}</span>}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {activeFilePreview && (
                      <button type="button" onClick={() => setFitWidth(!fitWidth)} className="px-2.5 py-1 rounded-[7px] fv-glass-blue cursor-pointer">
                        {fitWidth ? (isFa ? 'اندازه واقعی' : 'Actual Size') : isFa ? 'هم‌اندازه صفحه' : 'Fit Width'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (activeFilePreview) {
                          setActiveFilePreview(null);
                          setStageTab(activePresentationAsset ? 'file' : 'video');
                        } else if (activePresentationAsset && isHostOrMod) {
                          emitWs('presentation:close', {});
                          setStageTab('video');
                        }
                      }}
                      disabled={Boolean(activePresentationAsset && !activeFilePreview && !isHostOrMod)}
                      title={activePresentationAsset && !activeFilePreview && !isHostOrMod ? (isFa ? 'فقط مدرس می‌تواند ارائه را ببندد' : 'Only the presenter can close the presentation') : undefined}
                      className="px-2.5 py-1 rounded-[7px] text-rose-500 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {isFa ? 'بستن' : 'Close'}
                    </button>
                  </div>
                </div>
                <div className="flex-1 min-h-0 overflow-hidden bg-black/5 dark:bg-black/25 p-2 md:p-3">
                  {activeFilePreview ? (
                    activeFilePreview.asset.mimeType.startsWith('image/') ? (
                      <div className="w-full h-full overflow-auto flex items-center justify-center">
                        <img src={activeFilePreview.url} alt={activeFilePreview.asset.filename} className={fitWidth ? 'max-w-full max-h-full object-contain' : 'max-w-none'} />
                      </div>
                    ) : (
                      <iframe title={activeFilePreview.asset.filename} src={activeFilePreview.url} className="w-full h-full min-h-[320px] rounded-[12px] border-0 bg-white" />
                    )
                  ) : activePresentationAsset ? (
                    presentationUrl ? (
                      <PdfPresentation
                        asset={activePresentationAsset}
                        url={presentationUrl}
                        pageIndex={session?.activeDocumentPage ?? 0}
                        locale={locale}
                        canDraw={canDrawWhiteboard}
                        canNavigatePages={isHostOrMod}
                        authorKey={me?.participantKey || ''}
                        ops={wbOps}
                        remoteDrafts={remoteDrafts}
                        remoteLasers={remoteLasers}
                        onEmitOp={(op) => emitWs('wb:op', { pageIndex: op.pageIndex, objectId: op.objectId, opType: op.opType, data: op.payload, documentAssetId: activePresentationAsset.id })}
                        onEmitDraft={(pageIndex, objectId, shape) => emitWs('wb:draft', { pageIndex, objectId, shape, documentAssetId: activePresentationAsset.id })}
                        onEmitLaser={(pageIndex, x, y, active) => emitWs('wb:laser', { pageIndex, x, y, active, documentAssetId: activePresentationAsset.id })}
                        onPageChange={(pageIndex) => {
                          if (!isHostOrMod || session?.activeDocumentAssetId !== activePresentationAsset.id) return;
                          setSession((prev) => prev ? { ...prev, activeDocumentPage: pageIndex } : prev);
                          emitWs('presentation:page', { assetId: activePresentationAsset.id, pageIndex });
                        }}
                      />
                    ) : (
                      <div className="h-full flex flex-col items-center justify-center gap-3 text-[var(--fv-muted)] text-center">
                        <div className="w-8 h-8 rounded-full border-[3px] border-[#935073]/20 border-t-[#935073] animate-spin" />
                        <span>{presentationUrlError || (isFa ? 'در حال بارگذاری سند برای همه...' : 'Loading the shared presentation…')}</span>
                      </div>
                    )
                  ) : null}
                </div>
              </div>
            )}

            {stageTab === 'video' && (
              <div className={`h-full min-h-0 flex gap-2.5 overflow-hidden ${screenSharing ? 'flex-col lg:flex-row' : 'flex-col'}`}>
                {screenSharing && (
                  <div className="relative flex-[2.2] min-h-0 min-w-0 rounded-[20px] overflow-hidden bg-[#140819] border border-[#F6DBC0]/40 shadow-xl flex items-center justify-center">
                    <video
                      ref={(el) => {
                        screenVideoRef.current = el;
                        if (el && screenStreamRef.current && el.srcObject !== screenStreamRef.current) {
                          el.srcObject = screenStreamRef.current;
                        }
                      }}
                      autoPlay
                      playsInline
                      muted
                      className="w-full h-full object-contain"
                    />
                    <div className="absolute top-3 start-3 px-3 py-1 rounded-[8px] vd-btn-primary text-xs font-medium">
                      {isFa ? 'در حال اشتراک صفحه' : 'Sharing screen'}
                    </div>
                  </div>
                )}

                <div
                  ref={cameraGridHostRef}
                  className="flex-1 min-h-0 min-w-0 overflow-hidden grid gap-2"
                  style={
                    layoutMode === 'speaker' && stageCapParticipants.length > 1
                      ? {
                          gridTemplateColumns: '1fr',
                          gridTemplateRows: 'minmax(0, 3fr) minmax(0, 1fr)',
                        }
                      : {
                          gridTemplateColumns: `repeat(${gridCounts.cols}, minmax(0, 1fr))`,
                          gridTemplateRows: `repeat(${gridCounts.rows}, minmax(0, 1fr))`,
                        }
                  }
                >
                  {layoutMode === 'speaker' && stageCapParticipants.length > 1 ? (
                    <>
                      {[stageCapParticipants[0]].map((p) => {
                        const isMe = p.id === me?.id;
                        const remoteStream = remoteStreams[p.participantKey];
                        const showLocalCam =
                          isMe &&
                          camEnabled &&
                          !audioOnly &&
                          localStreamRef.current &&
                          localStreamRef.current.getVideoTracks().length > 0;
                        const showRemoteCam = !isMe && remoteStream && p.videoEnabled && !audioOnly;

                        return (
                          <div
                            key={p.id}
                            className={`relative min-h-0 min-w-0 w-full h-full rounded-[20px] overflow-hidden bg-[#140819]/90 backdrop-blur-xl border border-[#F6DBC0]/45 ring-1 flex items-center justify-center shadow-lg transition-shadow ${
                              speakingKey === p.participantKey
                                ? 'ring-2 ring-emerald-400 shadow-[0_0_0_1px_rgba(52,211,153,0.5)]'
                                : 'ring-[#935073]/30'
                            }`}
                          >
                            {showLocalCam ? (
                              <video
                                ref={(el) => {
                                  localVideoRef.current = el;
                                  if (el && localStreamRef.current && el.srcObject !== localStreamRef.current) {
                                    el.srcObject = localStreamRef.current;
                                  }
                                }}
                                autoPlay
                                playsInline
                                muted
                                className="w-full h-full object-contain scale-x-[-1]"
                              />
                            ) : showRemoteCam ? (
                              <RemoteVideo stream={remoteStream} />
                            ) : (
                              <div className="flex flex-col items-center gap-2 text-[#F8F4E9]">
                                <div className="w-14 h-14 rounded-full bg-gradient-to-br from-[#502D55] via-[#935073] to-[#F6DBC0]/80 flex items-center justify-center text-lg font-bold shadow-lg">
                                  {p.displayName.slice(0, 1)}
                                </div>
                                <span className="text-xs text-[#DFC8BC]">
                                  {p.audioEnabled ? (isFa ? 'فقط صدا' : 'Audio') : isFa ? 'دوربین بسته' : 'Camera off'}
                                </span>
                              </div>
                            )}
                            <div className="absolute bottom-2.5 start-2.5 end-2.5 flex items-center justify-between text-xs text-white pointer-events-none">
                              <div className="px-2.5 py-1 rounded-[8px] bg-black/55 backdrop-blur-md border border-white/10 flex items-center gap-1.5 min-w-0">
                                <span className="truncate max-w-[160px]">{p.displayName}</span>
                                {p.handRaised && <Hand className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                              </div>
                              <div className="h-7 w-7 rounded-[8px] bg-black/55 backdrop-blur-md border border-white/10 flex items-center justify-center shrink-0">
                                {(isMe ? micEnabled : p.audioEnabled) ? (
                                  <Mic className="w-3.5 h-3.5 text-emerald-400" />
                                ) : (
                                  <MicOff className="w-3.5 h-3.5 text-rose-400" />
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                      <div
                        className="min-h-0 min-w-0 grid gap-2 overflow-hidden"
                        style={{
                          gridTemplateColumns: `repeat(${speakerStripCols}, minmax(0, 1fr))`,
                          gridTemplateRows: `repeat(${speakerStripRows}, minmax(0, 1fr))`,
                        }}
                      >
                        {stageCapParticipants.slice(1).map((p) => {
                          const isMe = p.id === me?.id;
                          const remoteStream = remoteStreams[p.participantKey];
                          const showLocalCam =
                            isMe &&
                            camEnabled &&
                            !audioOnly &&
                            localStreamRef.current &&
                            localStreamRef.current.getVideoTracks().length > 0;
                          const showRemoteCam = !isMe && remoteStream && p.videoEnabled && !audioOnly;
                          return (
                            <div
                              key={p.id}
                              className={`relative min-h-0 min-w-0 w-full h-full rounded-[16px] overflow-hidden bg-[#140819]/90 border flex items-center justify-center transition-shadow ${
                                speakingKey === p.participantKey
                                  ? 'border-emerald-400/80 ring-2 ring-emerald-400'
                                  : 'border-white/10'
                              }`}
                            >
                              {showLocalCam ? (
                                <video
                                  ref={(el) => {
                                    localVideoRef.current = el;
                                    if (el && localStreamRef.current && el.srcObject !== localStreamRef.current) {
                                      el.srcObject = localStreamRef.current;
                                    }
                                  }}
                                  autoPlay
                                  playsInline
                                  muted
                                  className="w-full h-full object-contain scale-x-[-1]"
                                />
                              ) : showRemoteCam ? (
                                <RemoteVideo stream={remoteStream} />
                              ) : (
                                <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#502D55] via-[#935073] to-[#F6DBC0]/80 flex items-center justify-center text-sm font-bold text-[#F8F4E9]">
                                  {p.displayName.slice(0, 1)}
                                </div>
                              )}
                              <div className="absolute bottom-1.5 start-1.5 end-1.5 flex items-center justify-between text-[11px] text-white pointer-events-none">
                                <span className="px-2 py-0.5 rounded-[6px] bg-black/55 truncate max-w-[80%]">
                                  {p.displayName}
                                </span>
                                {(isMe ? micEnabled : p.audioEnabled) ? (
                                  <Mic className="w-3 h-3 text-emerald-400 shrink-0" />
                                ) : (
                                  <MicOff className="w-3 h-3 text-rose-400 shrink-0" />
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  ) : (
                    stageCapParticipants.map((p) => {
                      const isMe = p.id === me?.id;
                      const remoteStream = remoteStreams[p.participantKey];
                      const showLocalCam =
                        isMe &&
                        camEnabled &&
                        !audioOnly &&
                        localStreamRef.current &&
                        localStreamRef.current.getVideoTracks().length > 0;
                      const showRemoteCam = !isMe && remoteStream && p.videoEnabled && !audioOnly;

                      return (
                        <motion.div
                          layout
                          key={p.id}
                          initial={{ opacity: 0, scale: 0.96 }}
                          animate={{ opacity: 1, scale: 1 }}
                          className={`relative min-h-0 min-w-0 w-full h-full rounded-[18px] overflow-hidden bg-[#140819]/90 backdrop-blur-xl border flex items-center justify-center shadow-lg ${
                            speakingKey === p.participantKey
                              ? 'border-emerald-400/80 ring-2 ring-emerald-400'
                              : p.role === 'host'
                                ? 'border-[#F6DBC0]/45 ring-1 ring-[#935073]/30'
                                : 'border-white/10'
                          }`}
                        >
                          {showLocalCam ? (
                            <video
                              ref={(el) => {
                                localVideoRef.current = el;
                                if (el && localStreamRef.current && el.srcObject !== localStreamRef.current) {
                                  el.srcObject = localStreamRef.current;
                                }
                              }}
                              autoPlay
                              playsInline
                              muted
                              className="w-full h-full object-contain scale-x-[-1]"
                            />
                          ) : showRemoteCam ? (
                            <RemoteVideo stream={remoteStream} />
                          ) : (
                            <div className="flex flex-col items-center gap-1.5 text-[#F8F4E9]">
                              <div
                                className={`${
                                  compactTile ? 'w-10 h-10 text-sm' : 'w-14 h-14 text-lg'
                                } rounded-full bg-gradient-to-br from-[#502D55] via-[#935073] to-[#F6DBC0]/80 flex items-center justify-center font-bold shadow-lg`}
                              >
                                {p.displayName.slice(0, 1)}
                              </div>
                              {!compactTile && (
                                <span className="text-[11px] text-[#DFC8BC]">
                                  {p.audioEnabled ? (isFa ? 'فقط صدا' : 'Audio') : isFa ? 'دوربین بسته' : 'Camera off'}
                                </span>
                              )}
                            </div>
                          )}

                          {session?.watermarkEnabled && (
                            <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-15 select-none">
                              <span className="text-[#F6DBC0] text-lg font-bold -rotate-12">
                                {me?.displayName}
                              </span>
                            </div>
                          )}

                          <div
                            className={`absolute ${
                              compactTile ? 'bottom-1.5 start-1.5 end-1.5 text-[11px]' : 'bottom-2.5 start-2.5 end-2.5 text-xs'
                            } flex items-center justify-between gap-1 text-white pointer-events-none`}
                          >
                            <div className="px-2 py-0.5 rounded-[7px] bg-black/55 backdrop-blur-md border border-white/10 flex items-center gap-1 min-w-0">
                              {p.role === 'host' && !compactTile && (
                                <span className="text-[#F6DBC0] font-semibold shrink-0">
                                  {isFa ? 'مدرس · ' : 'Host · '}
                                </span>
                              )}
                              <span className="truncate max-w-[120px]">{p.displayName}</span>
                              {p.handRaised && <Hand className="w-3 h-3 text-amber-400 shrink-0" />}
                            </div>
                            <div
                              className={`${
                                compactTile ? 'h-6 w-6' : 'h-7 w-7'
                              } rounded-[7px] bg-black/55 backdrop-blur-md border border-white/10 flex items-center justify-center shrink-0`}
                            >
                              {(isMe ? micEnabled : p.audioEnabled) ? (
                                <Mic className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <MicOff className="w-3.5 h-3.5 text-rose-400" />
                              )}
                            </div>
                          </div>
                        </motion.div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Contextual Side Panel (Responsive Drawer) */}
        <AnimatePresence>
          {sidePanel && (
            <motion.aside
              initial={{ opacity: 0, x: isFa ? -24 : 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: isFa ? -24 : 24 }}
              transition={{ duration: 0.2 }}
              className="w-full sm:w-80 lg:w-96 shrink-0 border-s border-[var(--fv-border)] fv-glass flex flex-col absolute sm:static inset-0 z-30"
            >
              <div className="h-12 px-4 border-b border-[var(--fv-border)] flex items-center justify-between shrink-0">
                <span className="font-bold text-sm">
                  {sidePanel === 'participants' && (isFa ? 'شرکت‌کنندگان' : 'Participants')}
                  {sidePanel === 'chat' && (isFa ? 'گفتگو' : 'Room Chat')}
                  {sidePanel === 'qa' && (isFa ? 'پرسش و پاسخ' : 'Q&A')}
                  {sidePanel === 'polls' && (isFa ? 'نظرسنجی' : 'Polls')}
                  {sidePanel === 'files' && (isFa ? 'فایل‌ها' : 'Room Files')}
                  {sidePanel === 'breakouts' && (isFa ? 'گروه‌ها' : 'Breakout Rooms')}
                  {sidePanel === 'ai' && (isFa ? 'خلاصه هوشمند' : 'AI Assistant')}
                </span>
                <button
                  type="button"
                  onClick={() => setSidePanel(null)}
                  className="h-8 w-8 rounded-[8px] inline-flex items-center justify-center hover:bg-[var(--fv-glass-secondary)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto fv-palette-scroll p-4 space-y-4">
                {/* PARTICIPANTS PANEL */}
                {sidePanel === 'participants' && (
                  <>
                    {isHostOrMod && (
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => void handleModerate('mute_all')}
                          className="h-8 px-3 rounded-[8px] fv-glass-blue text-xs font-medium cursor-pointer"
                        >
                          {isFa ? 'بستن صدای همه' : 'Mute All'}
                        </button>
                      </div>
                    )}

                    {isHostOrMod && waitingParticipants.length > 0 && (
                      <div className="space-y-2 p-3 rounded-[12px] fv-glass-blue border border-amber-400/40">
                        <div className="text-xs font-bold text-amber-700 dark:text-amber-200">
                          {isFa ? `در صف انتظار (${formatNumber(waitingParticipants.length, locale)})` : `Waiting Lobby (${waitingParticipants.length})`}
                        </div>
                        {waitingParticipants.map((wp) => (
                          <div key={wp.id} className="flex items-center justify-between gap-2 text-xs">
                            <span className="truncate">{wp.displayName}</span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleModerate('admit', wp.id)}
                                className="px-2 py-1 rounded-[6px] bg-emerald-600 text-white cursor-pointer"
                              >
                                {isFa ? 'پذیرش' : 'Admit'}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleModerate('reject', wp.id)}
                                className="px-2 py-1 rounded-[6px] bg-rose-600 text-white cursor-pointer"
                              >
                                {isFa ? 'رد' : 'Reject'}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {raisedHands.length > 0 && (
                      <div className="space-y-1.5 p-3 rounded-[12px] fv-glass-blue">
                        <div className="text-xs font-bold text-[#935073] dark:text-[#F6DBC0]">
                          {isFa ? 'دست‌های بالا' : 'Raised Hands'}
                        </div>
                        {raisedHands.map((rh) => (
                          <div key={rh.id} className="flex items-center justify-between text-xs">
                            <span>✋ {rh.displayName}</span>
                            {isHostOrMod && (
                              <button
                                type="button"
                                onClick={() => void handleModerate('lower_hand', rh.id)}
                                className="text-[#935073] dark:text-[#F6DBC0] underline cursor-pointer"
                              >
                                {isFa ? 'پایین آوردن' : 'Lower'}
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="space-y-2">
                      {joinedParticipants.map((p) => (
                        <div
                          key={p.id}
                          className="p-2.5 rounded-[12px] fv-glass-blue flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-medium truncate">
                              {p.displayName} {p.id === me?.id ? (isFa ? '(شما)' : '(You)') : ''}
                            </div>
                            <div className="text-[11px] text-[var(--fv-muted)]">
                              {p.role} {p.canDrawWhiteboard ? (isFa ? '· تخته مجاز' : '· Board') : ''}
                            </div>
                          </div>
                          {isHostOrMod && p.id !== me?.id && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                title={isFa ? 'قطع/وصل میکروفون' : 'Toggle Mute'}
                                onClick={() => void handleModerate('toggle_mute', p.id)}
                                className="h-7 w-7 rounded-[7px] hover:bg-black/10 dark:hover:bg-white/10 inline-flex items-center justify-center cursor-pointer"
                              >
                                {p.micMutedByHost ? <MicOff className="w-3.5 h-3.5 text-rose-500" /> : <Mic className="w-3.5 h-3.5" />}
                              </button>
                              <button
                                type="button"
                                title={isFa ? 'قطع/وصل دوربین' : 'Toggle Cam'}
                                onClick={() => void handleModerate('toggle_cam', p.id)}
                                className="h-7 w-7 rounded-[7px] hover:bg-black/10 dark:hover:bg-white/10 inline-flex items-center justify-center cursor-pointer"
                              >
                                {p.camDisabledByHost ? <VideoOff className="w-3.5 h-3.5 text-rose-500" /> : <Video className="w-3.5 h-3.5" />}
                              </button>
                              <button
                                type="button"
                                title={isFa ? 'اجازه تخته سفید' : 'Grant Whiteboard'}
                                onClick={() => void handleModerate('toggle_whiteboard', p.id)}
                                className={`h-7 w-7 rounded-[7px] hover:bg-black/10 dark:hover:bg-white/10 inline-flex items-center justify-center cursor-pointer ${
                                  p.canDrawWhiteboard ? 'text-[#935073] dark:text-[#F6DBC0]' : ''
                                }`}
                              >
                                <PenTool className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                title={isFa ? 'اخراج' : 'Remove'}
                                onClick={() => void handleModerate('remove', p.id)}
                                className="h-7 w-7 rounded-[7px] text-rose-500 hover:bg-rose-500/10 inline-flex items-center justify-center cursor-pointer"
                              >
                                <UserMinus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </>
                )}

                {/* CHAT PANEL */}
                {sidePanel === 'chat' && (
                  <div className="flex flex-col h-full gap-3">
                    {(session?.privateChatEnabled || isHostOrMod) && (
                      <select
                        aria-label="Chat recipient"
                        value={chatRecipientKey}
                        onChange={(e) => setChatRecipientKey(e.target.value)}
                        className="h-9 px-2.5 rounded-[9px] vd-surface-input text-xs"
                      >
                        <option value="">{isFa ? 'همه اعضا' : 'Everyone (Public)'}</option>
                        {joinedParticipants
                          .filter((p) => p.id !== me?.id)
                          .map((p) => (
                            <option key={p.id} value={p.participantKey}>
                              {isFa ? `خصوصی به ${p.displayName}` : `Direct: ${p.displayName}`}
                            </option>
                          ))}
                      </select>
                    )}

                    <div className="flex-1 space-y-2.5 overflow-y-auto">
                      {chatMsgs.map((m) => {
                        const decoded = decryptedChatMap[m.id];
                        const displayBody = decoded ? decoded.text : m.body;
                        const isEnc = decoded?.encrypted || isEncryptedPayload(m.body);
                        return (
                          <div
                            key={m.id}
                            className={`p-2.5 rounded-[12px] text-xs space-y-1 fv-glass-blue ${
                              m.recipientKey ? 'border-[#935073]/50' : ''
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold flex items-center gap-1">
                                <span>
                                  {m.senderName} {m.recipientKey ? (isFa ? '(خصوصی)' : '(Private)') : ''}
                                </span>
                                {isEnc && <Lock className="w-3 h-3 text-emerald-500" />}
                              </span>
                              {isHostOrMod && !m.deleted && (
                                <button
                                  type="button"
                                  onClick={() => emitWs('chat:delete', { messageId: m.id })}
                                  className="text-rose-500 cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                            <div className={m.deleted ? 'italic text-[var(--fv-muted)]' : 'leading-relaxed'}>
                              {m.deleted ? (isFa ? 'این پیام پاک شد' : 'Message removed') : displayBody}
                            </div>
                          </div>
                        );
                      })}
                      <div ref={chatEndRef} />
                    </div>

                    <form onSubmit={handleSendChat} className="flex items-center gap-2 pt-2 border-t border-[var(--fv-border)]">
                      <input
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        placeholder={isFa ? 'یه پیام بنویس…' : 'Write a message...'}
                        className="flex-1 h-10 px-3 rounded-[10px] vd-surface-input text-xs"
                      />
                      <button
                        type="submit"
                        className="h-10 w-10 rounded-[10px] vd-btn-primary inline-flex items-center justify-center cursor-pointer"
                      >
                        <Send className="w-4 h-4" />
                      </button>
                    </form>
                  </div>
                )}

                {/* Q&A PANEL */}
                {sidePanel === 'qa' && (
                  <div className="space-y-4">
                    <form onSubmit={handleSubmitQa} className="space-y-2">
                      <textarea
                        rows={2}
                        value={qaInput}
                        onChange={(e) => setQaInput(e.target.value)}
                        placeholder={isFa ? 'سؤالت رو بنویس…' : 'Ask a question...'}
                        className="w-full p-2.5 rounded-[10px] vd-surface-input text-xs"
                      />
                      <div className="flex items-center justify-between">
                        <label className="flex items-center gap-1.5 text-xs">
                          <input
                            type="checkbox"
                            checked={qaAnonymous}
                            onChange={(e) => setQaAnonymous(e.target.checked)}
                          />
                          <span>{isFa ? 'ناشناس بپرس' : 'Ask anonymously'}</span>
                        </label>
                        <button
                          type="submit"
                          className="h-8 px-3 rounded-[8px] vd-btn-primary text-xs font-medium cursor-pointer"
                        >
                          {isFa ? 'ارسال' : 'Submit'}
                        </button>
                      </div>
                    </form>

                    <div className="space-y-2.5">
                      {qaList
                        .filter((q) => isHostOrMod || q.status !== 'dismissed')
                        .map((q) => (
                          <div
                            key={q.id}
                            className="p-3 rounded-[12px] fv-glass-blue space-y-2 text-xs"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-semibold">{q.authorName}</span>
                              <button
                                type="button"
                                onClick={() => void handleUpdateQa(q.id, { action: 'upvote' })}
                                className="px-2 py-0.5 rounded-[6px] fv-glass text-[#935073] dark:text-[#F6DBC0] font-mono-tabular cursor-pointer"
                              >
                                ▲ {formatNumber(q.upvotes, locale)}
                              </button>
                            </div>
                            <div className="leading-relaxed">{q.questionText}</div>
                            {q.answerText && (
                              <div className="p-2 rounded-[8px] fv-glass text-[var(--fv-ink)]">
                                <strong>{isFa ? 'پاسخ:' : 'Answer:'}</strong> {q.answerText}
                              </div>
                            )}
                            {isHostOrMod && (
                              <div className="space-y-1.5 pt-1">
                                <div className="flex items-center gap-1.5">
                                  <input
                                    value={qaAnswerDrafts[q.id] || ''}
                                    onChange={(e) => setQaAnswerDrafts({ ...qaAnswerDrafts, [q.id]: e.target.value })}
                                    placeholder={isFa ? 'پاسخ...' : 'Write answer...'}
                                    className="flex-1 h-7 px-2 rounded-[6px] vd-surface-input"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleUpdateQa(q.id, {
                                        status: 'answered',
                                        answerText: qaAnswerDrafts[q.id] || '',
                                      })
                                    }
                                    className="h-7 px-2 rounded-[6px] vd-btn-primary cursor-pointer"
                                  >
                                    {isFa ? 'ثبت' : 'Answer'}
                                  </button>
                                </div>
                                <div className="flex items-center gap-2 text-[11px]">
                                  <button
                                    type="button"
                                    onClick={() => void handleUpdateQa(q.id, { status: 'approved' })}
                                    className="text-emerald-600 dark:text-emerald-400 cursor-pointer"
                                  >
                                    {isFa ? 'تایید' : 'Approve'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleUpdateQa(q.id, { status: 'dismissed' })}
                                    className="text-rose-500 cursor-pointer"
                                  >
                                    {isFa ? 'رد' : 'Dismiss'}
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        ))}
                    </div>
                  </div>
                )}

                {/* POLLS & QUICK QUIZ */}
                {sidePanel === 'polls' && (
                  <div className="space-y-4">
                    {isHostOrMod && (
                      <form onSubmit={handleCreatePoll} className="p-3 rounded-[14px] fv-glass-blue space-y-2.5 text-xs">
                        <div className="font-bold">{isFa ? 'نظرسنجی جدید' : 'Create Poll'}</div>
                        <input
                          required
                          value={pollQuestion}
                          onChange={(e) => setPollQuestion(e.target.value)}
                          placeholder={isFa ? 'متن سوال...' : 'Question text...'}
                          className="w-full h-9 px-2.5 rounded-[8px] vd-surface-input"
                        />
                        <textarea
                          required
                          rows={3}
                          value={pollOptionsText}
                          onChange={(e) => setPollOptionsText(e.target.value)}
                          placeholder={isFa ? 'هر گزینه در یک خط...' : 'One option per line...'}
                          className="w-full p-2.5 rounded-[8px] vd-surface-input"
                        />
                        <div className="flex flex-wrap gap-3">
                          <label className="flex items-center gap-1">
                            <input type="checkbox" checked={pollAllowMulti} onChange={(e) => setPollAllowMulti(e.target.checked)} />
                            <span>{isFa ? 'چند انتخابی' : 'Multi-select'}</span>
                          </label>
                          <label className="flex items-center gap-1">
                            <input type="checkbox" checked={pollIsQuiz} onChange={(e) => setPollIsQuiz(e.target.checked)} />
                            <span>{isFa ? 'آزمون' : 'Quick Quiz'}</span>
                          </label>
                        </div>
                        {pollIsQuiz && (
                          <div className="flex items-center gap-2">
                            <span>{isFa ? 'گزینه درست (از ۰):' : 'Correct index (0-based):'}</span>
                            <input
                              type="number"
                              min={0}
                              value={pollCorrectIdx}
                              onChange={(e) => setPollCorrectIdx(Number(e.target.value))}
                              className="w-16 h-8 px-2 rounded-[7px] vd-surface-input"
                            />
                            <input
                              type="number"
                              min={10}
                              placeholder={isFa ? 'زمان (ثانیه)' : 'Timer (s)'}
                              value={pollTimer}
                              onChange={(e) => setPollTimer(e.target.value)}
                              className="w-24 h-8 px-2 rounded-[7px] vd-surface-input"
                            />
                          </div>
                        )}
                        {pollFormError && <div className="text-rose-500 text-[11px]">{pollFormError}</div>}
                        <button type="submit" className="w-full h-9 rounded-[9px] vd-btn-primary font-semibold cursor-pointer">
                          {isFa ? 'ارسال نظرسنجی' : 'Launch Poll'}
                        </button>
                      </form>
                    )}

                    {pollsList.map((poll) => (
                      <div key={poll.id} className="p-3 rounded-[14px] fv-glass-blue space-y-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold">{poll.question}</span>
                          <span className="text-[11px] text-[var(--fv-muted)]">
                            {poll.status === 'open' ? (isFa ? 'باز' : 'Open') : isFa ? 'بسته' : 'Closed'}
                          </span>
                        </div>

                        <div className="space-y-1.5">
                          {poll.options.map((opt, idx) => {
                            const count = poll.counts[idx] || 0;
                            const pct = poll.totalResponses > 0 ? Math.round((count / poll.totalResponses) * 100) : 0;
                            const selected = poll.mySelection?.includes(idx);
                            const isCorrect = poll.status === 'closed' && poll.isQuiz && poll.correctOptionIndex === idx;

                            return (
                              <button
                                key={idx}
                                type="button"
                                disabled={poll.status !== 'open'}
                                onClick={() => void handleVotePoll(poll, idx)}
                                className={`w-full text-start p-2 rounded-[9px] border relative overflow-hidden cursor-pointer ${
                                  selected
                                    ? 'border-[#935073]'
                                    : isCorrect
                                      ? 'border-emerald-500'
                                      : 'border-[var(--fv-border)]'
                                }`}
                              >
                                <div
                                  className="absolute inset-y-0 start-0 opacity-25"
                                  style={{
                                    width: `${pct}%`,
                                    backgroundImage:
                                      idx % 2 === 0
                                        ? 'linear-gradient(45deg, #502D55 25%, #935073 25%, #935073 50%, #502D55 50%, #502D55 75%, #935073 75%)'
                                        : undefined,
                                    backgroundSize: '12px 12px',
                                    backgroundColor: '#935073',
                                  }}
                                />
                                <div className="relative flex items-center justify-between gap-2">
                                  <span>
                                    {opt} {isCorrect ? '✓' : ''}
                                  </span>
                                  <span className="font-mono-tabular">
                                    {formatNumber(pct, locale)}% ({formatNumber(count, locale)})
                                  </span>
                                </div>
                              </button>
                            );
                          })}
                        </div>

                        {isHostOrMod && poll.status === 'open' && (
                          <button
                            type="button"
                            onClick={() => void roomFetch(`/api/rooms/${sessionId}/polls/${poll.id}/close`, { method: 'POST' }).then(loadRoomState)}
                            className="text-rose-500 underline cursor-pointer"
                          >
                            {isFa ? 'بستن نظرسنجی' : 'Close Poll'}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* FILES PANEL */}
                {sidePanel === 'files' && (
                  <div className="space-y-4 text-xs">
                    {isHostOrMod && (
                      <div
                        className={`p-3 rounded-[14px] border border-dashed transition-colors space-y-3 ${isDraggingFiles ? 'border-[#935073] bg-[#935073]/10' : 'fv-glass-blue border-[var(--fv-border)]'}`}
                        onDragOver={(event) => { event.preventDefault(); setIsDraggingFiles(true); }}
                        onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsDraggingFiles(false); }}
                        onDrop={(event) => { event.preventDefault(); setIsDraggingFiles(false); if (!uploadingFiles && event.dataTransfer.files.length) void handleUploadFiles(event.dataTransfer.files); }}
                      >
                        <div className="flex items-start gap-2">
                          <div className="w-9 h-9 rounded-[10px] bg-[#935073]/12 text-[#935073] flex items-center justify-center shrink-0"><Upload className="w-4 h-4" /></div>
                          <div className="min-w-0">
                            <div className="font-bold">{isFa ? 'افزودن جزوه و فایل آموزشی' : 'Add teaching materials'}</div>
                            <div className="text-[11px] text-[var(--fv-muted)] mt-1">{isFa ? 'فایل‌ها را اینجا رها کن یا انتخاب کن؛ PDF تا ۲۵ مگابایت، امکان انتخاب چند فایل' : 'Drop files here or browse. PDFs up to 25 MB; multiple files supported.'}</div>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-3 items-center">
                          <select value={uploadVisibility} onChange={(e) => setUploadVisibility(e.target.value as 'room_shared' | 'private')} disabled={uploadingFiles} className="h-8 px-2 rounded-[7px] vd-surface-input">
                            <option value="room_shared">{isFa ? 'اشتراک با کلاس' : 'Share with class'}</option>
                            <option value="private">{isFa ? 'خصوصی برای مدرس' : 'Private to presenter'}</option>
                          </select>
                          <label className="flex items-center gap-1">
                            <input type="checkbox" checked={uploadAllowDownload} disabled={uploadingFiles} onChange={(e) => setUploadAllowDownload(e.target.checked)} />
                            <span>{isFa ? 'اجازه دانلود' : 'Allow download'}</span>
                          </label>
                          <label className={`h-9 px-3 rounded-[9px] vd-btn-primary font-semibold inline-flex items-center gap-1.5 cursor-pointer ${uploadingFiles ? 'opacity-50 pointer-events-none' : ''}`}>
                            <Upload className="w-3.5 h-3.5" />
                            <span>{isFa ? 'انتخاب فایل‌ها' : 'Browse files'}</span>
                            <input type="file" multiple accept=".pdf,application/pdf,image/png,image/jpeg,image/webp" onChange={handleUploadFile} disabled={uploadingFiles} className="hidden" />
                          </label>
                        </div>
                        {uploadingFiles && <div className="space-y-1"><div className="flex justify-between text-[11px] text-[var(--fv-muted)]"><span>{isFa ? 'در حال آپلود...' : 'Uploading files…'}</span><span>{uploadProgress.completed}/{uploadProgress.total}</span></div><div className="h-1.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden"><div className="h-full bg-[#935073] transition-all" style={{ width: `${uploadProgress.total ? (uploadProgress.completed / uploadProgress.total) * 100 : 0}%` }} /></div></div>}
                        {fileError && <div className="text-rose-500 whitespace-pre-wrap text-[11px]">{fileError}</div>}
                      </div>
                    )}

                    <div className="space-y-2">
                      {assets.map((a) => (
                        <div
                          key={a.id}
                          className="p-3 rounded-[12px] fv-glass-blue flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="font-medium truncate">{a.filename}</div>
                            <div className="text-[11px] text-[var(--fv-muted)]">
                              {a.visibility === 'private' ? (isFa ? 'خصوصی' : 'Private') : isFa ? 'عمومی' : 'Shared'} ·{' '}
                              {formatNumber(Math.round(a.sizeBytes / 1024), locale)} KB
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => void handleOpenAsset(a)}
                              className="px-2.5 py-1 rounded-[7px] vd-btn-primary cursor-pointer"
                            >
                              {isFa ? 'نمایش' : 'Present'}
                            </button>
                            {(a.allowDownload || isHostOrMod) && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const r = await roomFetch(`/api/rooms/${sessionId}/files/${a.id}/signed-url`);
                                  const d = await r.json();
                                  if (d.url) {
                                    const link = document.createElement('a');
                                    link.href = d.url;
                                    link.download = a.filename;
                                    link.click();
                                  }
                                }}
                                className="h-7 w-7 rounded-[7px] fv-glass inline-flex items-center justify-center cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* BREAKOUT ROOMS */}
                {sidePanel === 'breakouts' && (
                  <div className="space-y-4 text-xs">
                    {isHostOrMod && breakouts.length === 0 && (
                      <form onSubmit={handleCreateBreakouts} className="p-3 rounded-[14px] fv-glass-blue space-y-2.5">
                        <div className="font-bold">{isFa ? 'ساخت گروه‌ها' : 'Create Breakout Rooms'}</div>
                        <textarea
                          rows={3}
                          value={breakoutNamesText}
                          onChange={(e) => setBreakoutNamesText(e.target.value)}
                          className="w-full p-2.5 rounded-[8px] vd-surface-input"
                        />
                        <label className="flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={breakoutAutoAssign}
                            onChange={(e) => setBreakoutAutoAssign(e.target.checked)}
                          />
                          <span>{isFa ? 'تقسیم خودکار اعضا' : 'Auto-assign participants'}</span>
                        </label>
                        <button type="submit" className="w-full h-9 rounded-[9px] vd-btn-primary font-semibold cursor-pointer">
                          {isFa ? 'ساخت گروه‌ها' : 'Open Breakout Rooms'}
                        </button>
                      </form>
                    )}

                    {breakouts.map((b) => {
                      const members = joinedParticipants.filter((p) => p.breakoutRoomId === b.id);
                      return (
                        <div key={b.id} className="p-3 rounded-[12px] fv-glass-blue space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="font-bold">{b.name}</span>
                            {b.helpRequested && (
                              <span className="text-amber-500 font-semibold">
                                {isFa ? 'درخواست کمک!' : 'Help Requested!'}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[var(--fv-muted)]">
                            {members.map((m) => m.displayName).join('، ') || (isFa ? 'خالی' : 'Empty')}
                          </div>
                          {isHostOrMod && (
                            <div className="flex items-center gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() =>
                                  void roomFetch(`/api/rooms/${sessionId}/breakouts/assign`, {
                                    method: 'POST',
                                    body: JSON.stringify({ participantId: me?.id, breakoutRoomId: b.id }),
                                  }).then(loadRoomState)
                                }
                                className="px-2.5 py-1 rounded-[7px] vd-btn-primary cursor-pointer"
                              >
                                {isFa ? 'ورود به گروه' : 'Visit Room'}
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {isHostOrMod && breakouts.length > 0 && (
                      <div className="space-y-2.5 pt-2 border-t border-[var(--fv-border)]">
                        <div className="flex items-center gap-1.5">
                          <input
                            value={broadcastText}
                            onChange={(e) => setBroadcastText(e.target.value)}
                            placeholder={isFa ? 'پیام به همه گروه‌ها...' : 'Broadcast to all breakouts...'}
                            className="flex-1 h-9 px-2.5 rounded-[8px] vd-surface-input"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              if (!broadcastText.trim()) return;
                              const r = await roomFetch(`/api/rooms/${sessionId}/breakouts/broadcast`, {
                                method: 'POST',
                                body: JSON.stringify({ message: broadcastText.trim() }),
                              });
                              if (!r.ok) {
                                showNotice(isFa ? 'پیام نرفت.' : 'Broadcast failed.');
                                return;
                              }
                              setBroadcastText('');
                            }}
                            className="h-9 px-3 rounded-[8px] vd-btn-primary cursor-pointer"
                          >
                            {isFa ? 'ارسال' : 'Send'}
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            const r = await roomFetch(`/api/rooms/${sessionId}/breakouts/close`, { method: 'POST' });
                            if (r.ok) void loadRoomState();
                            else showNotice(isFa ? 'گروه‌ها بسته نشدن.' : 'Unable to close breakouts.');
                          }}
                          className="w-full h-9 rounded-[9px] bg-rose-600 text-white font-semibold cursor-pointer"
                        >
                          {isFa ? 'بستن همه گروه‌ها' : 'Close All Breakouts'}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* AI ASSISTANT (CONSENT-GATED) */}
                {sidePanel === 'ai' && (
                  <div className="space-y-4 text-xs">
                    <div className="p-3.5 rounded-[14px] fv-glass-blue space-y-2">
                      <div className="font-bold flex items-center gap-1.5">
                        <Sparkles className="w-4 h-4 text-[#935073] dark:text-[#F6DBC0]" />
                        <span>{isFa ? 'خلاصه با اجازه میزبان' : 'Consent-Gated AI'}</span>
                      </div>
                      <p className="text-[11px] leading-relaxed text-[var(--fv-muted)]">
                        {t.privacyConsentNote}
                      </p>
                      {isHostOrMod && (
                        <label className="flex items-center justify-between pt-1 font-medium cursor-pointer">
                          <span>{isFa ? 'روشن کردن هوش مصنوعی' : 'Enable AI for this session'}</span>
                          <input
                            type="checkbox"
                            checked={Boolean(session?.aiConsentEnabled)}
                            onChange={async (e) => {
                              const r = await roomFetch(`/api/rooms/${sessionId}/ai/consent`, {
                                method: 'POST',
                                body: JSON.stringify({ enabled: e.target.checked }),
                              });
                              if (r.ok) void loadRoomState();
                              else showNotice(isFa ? 'وضعیت هوش مصنوعی عوض نشد.' : 'Unable to update AI consent.');
                            }}
                          />
                        </label>
                      )}
                    </div>

                    {session?.aiConsentEnabled && isHostOrMod && (
                      <div className="space-y-3">
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={aiBusy}
                            onClick={() => void handleToggleAiAudioClip()}
                            className={`h-9 px-3 rounded-[9px] font-semibold text-white cursor-pointer ${
                              aiClipRecording ? 'bg-rose-600' : 'vd-btn-primary'
                            }`}
                          >
                            {aiClipRecording
                              ? isFa
                                ? 'توقف و تبدیل به متن'
                                : 'Stop & Transcribe'
                              : isFa
                                ? 'ضبط صدا و متن'
                                : 'Record Speech Clip'}
                          </button>

                          <label className="h-9 px-3 rounded-[9px] fv-glass-blue inline-flex items-center cursor-pointer">
                            <span>{isFa ? 'آپلود ویس' : 'Upload Audio'}</span>
                            <input type="file" accept="audio/*" onChange={handleUploadAudioForTranscribe} className="hidden" />
                          </label>
                        </div>

                        <textarea
                          rows={2}
                          value={aiNotesOverride}
                          onChange={(e) => setAiNotesOverride(e.target.value)}
                          placeholder={isFa ? 'یه یادداشت اضافه (اگه خواستی)…' : 'Optional notes...'}
                          className="w-full p-2.5 rounded-[10px] vd-surface-input"
                        />

                        <button
                          type="button"
                          disabled={aiBusy}
                          onClick={() => void handleRunAiAnalysis()}
                          className="w-full h-10 rounded-[10px] vd-btn-primary font-semibold cursor-pointer disabled:opacity-60"
                        >
                          {aiBusy
                            ? isFa
                              ? 'دارم می‌سازم…'
                              : 'Processing...'
                            : isFa
                              ? 'خلاصه و نکته‌های مهم رو بساز'
                              : 'Generate Summary & Report'}
                        </button>

                        {aiError && (
                          <div className="p-2.5 rounded-[10px] bg-rose-500/15 text-rose-600 dark:text-rose-200">
                            {aiError}
                          </div>
                        )}
                      </div>
                    )}

                    {aiArtifacts.map((art) => (
                      <div
                        key={art.id}
                        className="p-3 rounded-[14px] fv-glass-blue space-y-2"
                      >
                        <div className="px-2 py-1 rounded-[6px] bg-amber-500/15 text-amber-800 dark:text-amber-200 text-[11px]">
                          {t.aiMachineNotice}
                        </div>
                        {art.artifactType === 'transcript' && (
                          <div className="space-y-1">
                            <div className="font-bold">{isFa ? 'متن گفتار' : 'Transcript'}</div>
                            <p className="leading-relaxed whitespace-pre-wrap">
                              {String(art.contentJson['fullText'] || '')}
                            </p>
                          </div>
                        )}
                        {art.artifactType === 'summary' && (
                          <div className="space-y-2">
                            <div className="font-bold">{isFa ? 'خلاصه جلسه' : 'Summary'}</div>
                            <p className="leading-relaxed">{String(art.contentJson['overview'] || '')}</p>
                            {Array.isArray(art.contentJson['keyTopics']) && art.contentJson['keyTopics'].length > 0 && (
                              <div>
                                <strong>{isFa ? 'موضوعات:' : 'Key Topics:'}</strong>{' '}
                                {(art.contentJson['keyTopics'] as string[]).join(' · ')}
                              </div>
                            )}
                            {Array.isArray(art.contentJson['actionItems']) && art.contentJson['actionItems'].length > 0 && (
                              <div>
                                <strong>{isFa ? 'کارهای بعدی:' : 'Action Items:'}</strong>
                                <ul className="list-disc ps-4 mt-1">
                                  {(art.contentJson['actionItems'] as string[]).map((a, i) => (
                                    <li key={i}>{a}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                            {Boolean(art.contentJson['draftReport']) && (
                              <div className="p-2 rounded-[8px] fv-glass whitespace-pre-wrap">
                                {String(art.contentJson['draftReport'])}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </motion.aside>
          )}
        </AnimatePresence>
      </div>

      {/* Bottom Control Dock - overflow-visible prevents reaction picker clipping */}
      <footer className="relative z-40 min-h-16 py-1.5 pb-safe shrink-0 px-2 sm:px-6 border-t border-[var(--fv-border)] fv-glass flex items-center justify-between gap-1.5 sm:gap-2 overflow-visible">
        <div className="flex items-center flex-wrap gap-1 sm:gap-2">
          <motion.button
            whileTap={{ scale: 0.94 }}
            type="button"
            onClick={() => void toggleMic()}
            aria-label={micEnabled ? 'Mute microphone' : 'Unmute microphone'}
            className={`h-10 sm:h-11 px-2.5 sm:px-4 rounded-[12px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              micEnabled ? 'fv-glass-blue text-[var(--fv-ink)]' : 'bg-rose-600 text-white'
            }`}
          >
            {micEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
            <span className="hidden md:inline">{micEnabled ? (isFa ? 'صدا باز' : 'Mic On') : isFa ? 'بی‌صدا' : 'Muted'}</span>
          </motion.button>

          <motion.button
            whileTap={{ scale: 0.94 }}
            type="button"
            onClick={() => void toggleCam()}
            aria-label={camEnabled ? 'Turn off camera' : 'Turn on camera'}
            className={`h-10 sm:h-11 px-2.5 sm:px-4 rounded-[12px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              camEnabled && !audioOnly ? 'fv-glass-blue text-[var(--fv-ink)]' : 'bg-rose-600 text-white'
            }`}
          >
            {camEnabled && !audioOnly ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
            <span className="hidden md:inline">{camEnabled && !audioOnly ? (isFa ? 'دوربین' : 'Cam On') : isFa ? 'بسته' : 'Cam Off'}</span>
          </motion.button>

          {session?.enabledTools?.['screenShare'] !== false && (
            <motion.button
              whileTap={{ scale: 0.94 }}
              type="button"
              onClick={() => void toggleScreenShare()}
              className={`h-10 sm:h-11 px-2.5 sm:px-3 rounded-[12px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                screenSharing ? 'vd-btn-primary' : 'fv-glass-blue'
              }`}
            >
              <MonitorUp className="w-4 h-4" />
              <span className="hidden lg:inline">
                {screenSharing ? (isFa ? 'توقف اشتراک' : 'Stop Share') : isFa ? 'اشتراک صفحه' : 'Share Screen'}
              </span>
            </motion.button>
          )}

          <motion.button
            whileTap={{ scale: 0.94 }}
            type="button"
            onClick={toggleAudioOnly}
            title={isFa ? 'فقط صدا' : 'Audio-Only'}
            className={`h-10 sm:h-11 px-2.5 sm:px-3 rounded-[12px] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
              audioOnly ? 'bg-amber-500 text-white' : 'fv-glass-blue'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span className="hidden xl:inline">{isFa ? 'فقط صدا' : 'Audio-Only'}</span>
          </motion.button>

          <motion.button
            whileTap={{ scale: 0.94 }}
            type="button"
            onClick={() => emitWs('hand:toggle', { raised: !me?.handRaised })}
            className={`h-10 sm:h-11 px-2.5 sm:px-3 rounded-[12px] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
              me?.handRaised ? 'bg-amber-500 text-white' : 'fv-glass-blue'
            }`}
          >
            <Hand className="w-4 h-4" />
            <span className="hidden lg:inline">{isFa ? 'بالا بردن دست' : 'Raise Hand'}</span>
          </motion.button>

          {session?.enabledTools?.['reactions'] !== false && (
            <div className="relative">
              <motion.button
                whileTap={{ scale: 0.94 }}
                type="button"
                aria-label={isFa ? 'واکنش‌ها و استیکر' : 'Reactions'}
                onClick={() => setShowReactionsMenu((prev) => !prev)}
                className={`h-10 sm:h-11 px-2.5 sm:px-3 rounded-[12px] text-xs inline-flex items-center gap-1 cursor-pointer ${
                  showReactionsMenu ? 'vd-btn-primary' : 'fv-glass-blue'
                }`}
              >
                <Smile className="w-4 h-4" />
              </motion.button>
              <AnimatePresence>
                {showReactionsMenu && (
                  <motion.div
                    initial={{ opacity: 0, y: 10, scale: 0.92 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 10, scale: 0.92 }}
                    className="absolute bottom-14 start-0 z-[90] fv-glass rounded-[16px] p-2 flex items-center gap-1 shadow-2xl border border-[#F6DBC0]/40"
                  >
                    {['👏', '👍', '❤️', '🔥', '🎉', '❓'].map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => {
                          emitWs('reaction:send', { emoji });
                          setShowReactionsMenu(false);
                        }}
                        className="h-9 w-9 rounded-[9px] hover:bg-[var(--fv-glass-secondary)] text-lg inline-flex items-center justify-center cursor-pointer transition-transform hover:scale-110"
                      >
                        {emoji}
                      </button>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

          {isHostOrMod && (
            <motion.button
              whileTap={{ scale: 0.94 }}
              type="button"
              disabled={recordingBusy}
              onClick={() => void handleToggleRecording()}
              className={`h-10 sm:h-11 px-2.5 sm:px-3 rounded-[12px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                activeRecording ? 'bg-rose-600 text-white' : 'fv-glass-blue'
              }`}
            >
              <Radio className="w-4 h-4" />
              <span className="hidden lg:inline">
                {activeRecording ? (isFa ? 'توقف ضبط' : 'Stop REC') : isFa ? 'ضبط MP4' : 'Record MP4'}
              </span>
            </motion.button>
          )}
        </div>

        {/* Panel Toggles */}
        <div className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto max-w-[46vw] sm:max-w-none py-0.5">
          {[
            { id: 'participants', icon: Users, label: isFa ? 'افراد' : 'People', show: true },
            { id: 'chat', icon: MessageSquare, label: isFa ? 'گفتگو' : 'Chat', show: session?.enabledTools?.['chat'] !== false },
            { id: 'qa', icon: HelpCircle, label: isFa ? 'سوال‌ها' : 'Q&A', show: session?.enabledTools?.['qa'] !== false },
            { id: 'polls', icon: BarChart2, label: isFa ? 'نظرسنجی' : 'Polls', show: session?.enabledTools?.['polls'] !== false },
            { id: 'files', icon: FileText, label: isFa ? 'فایل‌ها' : 'Files', show: session?.enabledTools?.['files'] !== false },
            { id: 'breakouts', icon: Monitor, label: isFa ? 'گروه‌ها' : 'Breakouts', show: session?.enabledTools?.['breakouts'] !== false },
            { id: 'ai', icon: Sparkles, label: isFa ? 'هوش مصنوعی' : 'AI', show: session?.enabledTools?.['ai'] !== false },
          ]
            .filter((item) => item.show)
            .map((item) => {
              const Icon = item.icon;
              const active = sidePanel === item.id;
              return (
                <motion.button
                  whileTap={{ scale: 0.94 }}
                  key={item.id}
                  type="button"
                  onClick={() => setSidePanel(active ? null : (item.id as SidePanel))}
                  className={`h-9 sm:h-10 px-2 sm:px-2.5 rounded-[10px] text-xs font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer ${
                    active ? 'vd-btn-primary' : 'fv-glass-blue'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span className="hidden xl:inline">{item.label}</span>
                </motion.button>
              );
            })}
        </div>
      </footer>

      {/* Viewport-Top Floating Reaction Stickers (Always renders ABOVE hardware-composited camera tiles) */}
      <div
        className="fixed bottom-20 end-3 sm:end-6 z-[95] flex flex-col gap-1.5 pointer-events-none"
        style={{ transform: 'translateZ(0)' }}
      >
        <AnimatePresence>
          {reactions.map((r) => (
            <motion.div
              key={r.id}
              initial={{ opacity: 0, y: 20, scale: 0.85 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -18, scale: 0.9 }}
              className="px-3.5 py-2 rounded-[14px] fv-glass border border-[#F6DBC0]/45 shadow-2xl text-xs font-semibold flex items-center gap-2"
            >
              <span className="text-lg leading-none">{r.emoji}</span>
              <span>{r.senderName}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <AnimatePresence>
        {recordingMsg && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            className="fixed bottom-20 start-4 z-[90] fv-glass rounded-[14px] px-4 py-2.5 text-xs flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 text-[#935073] dark:text-[#F6DBC0]" />
            <span>{recordingMsg}</span>
            <button type="button" onClick={() => setRecordingMsg('')} className="cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Session Security & AES-256-GCM E2EE Shield Modal */}
      <AnimatePresence>
        {securityModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-md flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 10 }}
              className="fv-glass w-full max-w-md rounded-[26px] p-6 pb-safe space-y-4 max-h-[90dvh] overflow-y-auto fv-palette-scroll"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-emerald-500" />
                  <h2 className="text-base font-bold">
                    {isFa ? 'امنیت و رمزنگاری جلسه' : 'Session Security & E2EE'}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setSecurityModalOpen(false)}
                  className="h-8 w-8 rounded-[8px] fv-glass-blue inline-flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-3.5 rounded-[14px] fv-glass-blue space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[var(--fv-muted)]">{isFa ? 'رمزنگاری ارتباط همتا:' : 'Media Transport:'}</span>
                  <span className="font-mono-tabular font-semibold text-emerald-600 dark:text-emerald-400">
                    DTLS-SRTP + TLS
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--fv-muted)]">{isFa ? 'فریم‌های رمزنگاری E2EE:' : 'Encoded Frame E2EE:'}</span>
                  <span className="font-mono-tabular font-semibold">
                    {e2eeKey
                      ? supportsEncodedMediaTransforms()
                        ? 'AES-256-GCM Active'
                        : 'Chat AES-256-GCM + DTLS'
                      : isFa
                        ? 'استاندارد'
                        : 'Standard'}
                  </span>
                </div>
                <div className="flex items-center justify-between pt-1 border-t border-[var(--fv-border)]">
                  <span className="text-[var(--fv-muted)]">{isFa ? 'کد تایید امنیت (SAS):' : 'Verification Code (SAS):'}</span>
                  <span dir="ltr" className="font-mono-tabular font-bold tracking-widest text-[#935073] dark:text-[#F6DBC0]">
                    {e2eeSasCode || transportSasCode}
                  </span>
                </div>
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!e2eePassphrase.trim()) return;
                  setE2eeBusy(true);
                  try {
                    const derived = await deriveRoomSecurityKey(sessionId, e2eePassphrase);
                    setE2eeKey(derived.aesKey);
                    setE2eeSasCode(derived.sasCode);
                    showNotice(
                      isFa
                        ? 'قفل رمزنگاری E2EE برای چت و جلسه روشن شد.'
                        : 'Session AES-256-GCM E2EE lock enabled.',
                    );
                    setSecurityModalOpen(false);
                  } finally {
                    setE2eeBusy(false);
                  }
                }}
                className="space-y-3"
              >
                <label className="block space-y-1.5 text-xs">
                  <span className="font-semibold flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-[#935073] dark:text-[#F6DBC0]" />
                    <span>{isFa ? 'کلید خصوصی رمزنگاری سرتاسری (اختیاری)' : 'Shared Room E2EE Passphrase (Optional)'}</span>
                  </span>
                  <input
                    type="password"
                    value={e2eePassphrase}
                    onChange={(e) => setE2eePassphrase(e.target.value)}
                    placeholder={isFa ? 'مثلاً یه عبارت که بین همه‌تون مشترکه…' : 'Shared secret passphrase...'}
                    className="w-full h-10 px-3 rounded-[10px] vd-surface-input text-xs"
                  />
                </label>
                <p className="text-[11px] text-[var(--fv-muted)] leading-relaxed">
                  {isFa
                    ? 'پیام‌های گفتگو با کلید مشتق‌شده PBKDF2-SHA256 و الگوریتم AES-256-GCM درون مرورگر رمزنگاری می‌شوند و فقط دارندگان این کلید متن را می‌بینند.'
                    : 'Chat payloads are encrypted client-side with PBKDF2-SHA256 + AES-256-GCM. Share the same passphrase out-of-band and compare the SAS code above.'}
                </p>
                <div className="flex items-center justify-end gap-2">
                  {e2eeKey && (
                    <button
                      type="button"
                      onClick={() => {
                        setE2eeKey(null);
                        setE2eeSasCode(null);
                        setE2eePassphrase('');
                        setSecurityModalOpen(false);
                      }}
                      className="h-9 px-3 rounded-[9px] text-rose-500 border border-rose-400/40 text-xs cursor-pointer"
                    >
                      {isFa ? 'حذف کلید' : 'Clear Key'}
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={e2eeBusy || !e2eePassphrase.trim()}
                    className="h-9 px-4 rounded-[9px] vd-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {isFa ? 'فعال‌سازی کلید E2EE' : 'Activate E2EE Lock'}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Confirm End Session Modal */}
      <AnimatePresence>
        {confirmEndModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/50 backdrop-blur-md flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94 }}
              className="fv-glass max-w-md w-full rounded-[26px] p-6 space-y-4"
            >
              <h2 className="text-lg font-bold">
                {isFa ? 'جلسه برای همه تموم بشه؟' : 'End session for all participants?'}
              </h2>
              <p className="text-xs text-[var(--fv-muted)] leading-relaxed">
                {isFa
                  ? 'اتاق برای همه بسته می‌شه و لیست حضور ذخیره می‌شه.'
                  : 'This closes the room for everyone and finalizes attendance logs.'}
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmEndModal(false)}
                  className="h-10 px-4 rounded-[10px] fv-glass-blue text-xs font-medium cursor-pointer"
                >
                  {isFa ? 'انصراف' : 'Cancel'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleEndSessionForAll()}
                  className="h-10 px-4 rounded-[10px] bg-rose-600 text-white text-xs font-semibold cursor-pointer"
                >
                  {t.endSession}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      {/* Sound for every remote peer, independent of whether their camera tile is visible. */}
      {audioPlaybackBlocked && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[120] px-3 py-2 rounded-xl border border-amber-300/30 bg-[#21172b]/95 text-white shadow-2xl">
          <button
            type="button"
            onClick={() => void resumeRemoteAudio()}
            className="text-xs sm:text-sm font-semibold px-3 py-1.5 rounded-lg bg-amber-300 text-[#21172b] cursor-pointer"
          >
            {isFa ? 'برای شنیدن صدای کلاس کلیک کن' : 'Click to enable class audio'}
          </button>
        </div>
      )}
      {Object.entries(remoteStreams).map(([key, stream]) => (
        <RemoteAudio
          key={key}
          participantKey={key}
          stream={stream}
          speakerId={selectedSpeakerId}
          onElement={registerRemoteAudioElement}
          onPlaybackStateChange={updateRemoteAudioPlaybackState}
        />
      ))}
    </div>
  );
};

/**
 * Video only. Sound is played by <RemoteAudio>, which stays mounted even when the camera tile
 * is not shown (camera off, audio-only mode, or a participant outside the visible stage).
 */
const RemoteVideo: React.FC<{ stream: MediaStream }> = ({ stream }) => {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = stream;
    void el.play().catch(() => {});
    return () => {
      el.srcObject = null;
    };
  }, [stream]);
  return <video ref={ref} autoPlay playsInline muted className="w-full h-full object-contain bg-[#140819]" />;
};

const RemoteAudio: React.FC<{
  participantKey: string;
  stream: MediaStream;
  speakerId?: string;
  onElement: (participantKey: string, element: HTMLAudioElement | null) => void;
  onPlaybackStateChange: (participantKey: string, blocked: boolean) => void;
}> = ({ participantKey, stream, speakerId, onElement, onPlaybackStateChange }) => {
  const ref = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    const el = ref.current as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (!el) return;
    el.srcObject = stream;
    if (speakerId && typeof el.setSinkId === 'function') {
      void el.setSinkId(speakerId).catch(() => {});
    }

    const tryPlay = () => {
      void el.play()
        .then(() => onPlaybackStateChange(participantKey, false))
        .catch(() => onPlaybackStateChange(participantKey, true));
    };
    tryPlay();
    // Autoplay may be blocked until the user interacts with the page. Keep retrying
    // after a gesture and expose a dedicated resume control in the room UI.
    document.addEventListener('pointerdown', tryPlay);
    document.addEventListener('keydown', tryPlay);
    return () => {
      document.removeEventListener('pointerdown', tryPlay);
      document.removeEventListener('keydown', tryPlay);
      onPlaybackStateChange(participantKey, false);
      el.srcObject = null;
      onElement(participantKey, null);
    };
  }, [participantKey, stream, speakerId, onElement, onPlaybackStateChange]);

  return (
    <audio
      ref={(el) => {
        ref.current = el;
        onElement(participantKey, el);
      }}
      autoPlay
      className="hidden"
    />
  );
};
