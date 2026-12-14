import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  Hand,
  KeyRound,
  LayoutGrid,
  Lock,
  Maximize2,
  Minimize2,
  Mic,
  MicOff,
  PenTool,
  Sliders,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/authClient.ts';
import { getPerformanceTier } from '../lib/performance.ts';
import {
  clampWorkspaceWidths,
  createPresetLayoutConfig,
  LAYOUT_PRESETS,
  type LayoutPresetId,
  loadPersonalLayoutConfig,
  type PersonalRoomLayoutConfig,
  savePersonalLayoutConfig,
} from '../lib/roomLayout.ts';
import {
  computeSessionTransportCode,
  decryptRoomText,
  deriveRoomSecurityKey,
  encryptRoomText,
  isEncryptedPayload,
  supportsEncodedMediaTransforms,
} from '../lib/roomCrypto.ts';
import {
  classifyMediaError,
  type IceServerDiagnostics,
  type RoomRtcSignal,
  type WebRtcEngineDiagnostics,
  WebRtcRoomEngine,
} from '../lib/webrtcManager.ts';
import { isPlatformAdminRole } from '../shared/capabilities.ts';
import { COPY } from '../shared/i18n.ts';
import type {
  BreakoutRoomItem,
  ChatMsg,
  DocumentViewMode,
  PollItem,
  PresenterDocumentView,
  QaItem,
  RoomParticipant,
  SessionRecord,
  WhiteboardDraftState,
  WhiteboardLaserState,
  WhiteboardOp,
} from '../shared/types.ts';
import type { LocalPdfViewState } from './PdfPresentation.tsx';
import type { BoardShape } from './WhiteboardCanvas.tsx';
import { Button, Card, ConfirmDialog, FormField, Modal, PasswordInput, Select, StatusBadge } from './ui/index.ts';
import type {
  RemoteAudioPlaybackTelemetry,
  RemoteVideoRenderTelemetry,
  SignalingHealthSummary,
} from './classroom/ConnectionDiagnosticsPanel.tsx';
import { ParticipantTile } from './classroom/ParticipantTile.tsx';
import { PersonalLayoutEditor } from './classroom/PersonalLayoutEditor.tsx';
import { RemoteAudio } from './classroom/RemoteMediaRenderers.tsx';
import { RoomControlBar } from './classroom/RoomControlBar.tsx';
import {
  PreJoinLobby,
  RoomKickedScreen,
  RoomLoadingScreen,
  RoomUnavailableScreen,
  RoomWaitingLobby,
} from './classroom/RoomLobby.tsx';
import { RoomSidePanel } from './classroom/RoomSidePanel.tsx';
import { RoomTopBar } from './classroom/RoomTopBar.tsx';
import type { AiArtifactRecord, FloatingReaction, RoomAsset, RoomInfo, SidePanel, StageTab } from './classroom/types.ts';

const LazyWhiteboardCanvas = React.lazy(() =>
  import('./WhiteboardCanvas.tsx').then((m) => ({ default: m.WhiteboardCanvas })),
);
const LazyPdfPresentation = React.lazy(() =>
  import('./PdfPresentation.tsx').then((m) => ({ default: m.PdfPresentation })),
);
const LazyConnectionDiagnosticsPanel = React.lazy(() =>
  import('./classroom/ConnectionDiagnosticsPanel.tsx').then((m) => ({ default: m.ConnectionDiagnosticsPanel })),
);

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

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
];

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

function videoBitrateCapForDevice(): number {
  const tier = getPerformanceTier();
  return tier === 'ultra' ? 250 : tier === 'low' ? 450 : tier === 'balanced' ? 1000 : 1500;
}

const StageLoadingFallback: React.FC<{ label: string }> = ({ label }) => (
  <div className="h-full min-h-[260px] flex flex-col items-center justify-center gap-3 text-[var(--vr-muted)]">
    <div className="w-8 h-8 rounded-full border-[3px] border-[var(--vr-accent)]/20 border-t-[var(--vr-primary)] animate-spin" />
    <span className="text-xs font-medium">{label}</span>
  </div>
);

const DEFAULT_PRESENTER_VIEW: PresenterDocumentView = {
  assetId: null,
  pageIndex: 0,
  zoom: 1,
  fitMode: 'fit-page',
  viewportX: 0,
  viewportY: 0,
};

function resolvePresenterViewFromSession(s?: SessionRecord | null): PresenterDocumentView {
  if (!s?.activeDocumentAssetId) return { ...DEFAULT_PRESENTER_VIEW };
  const v = s.activeDocumentView;
  const matchesAsset = v && v.assetId === s.activeDocumentAssetId;
  return {
    assetId: s.activeDocumentAssetId,
    pageIndex: Math.max(0, Math.min(499, Math.trunc(matchesAsset ? v.pageIndex : (s.activeDocumentPage ?? 0)))),
    zoom: matchesAsset && Number.isFinite(v.zoom) ? Math.max(0.25, Math.min(4, v.zoom)) : 1,
    fitMode:
      matchesAsset && (v.fitMode === 'fit-page' || v.fitMode === 'fit-width' || v.fitMode === 'custom')
        ? v.fitMode
        : 'fit-page',
    viewportX: matchesAsset && Number.isFinite(v.viewportX) ? Math.max(0, Math.min(1, v.viewportX)) : 0,
    viewportY: matchesAsset && Number.isFinite(v.viewportY) ? Math.max(0, Math.min(1, v.viewportY)) : 0,
    updatedAt: matchesAsset ? v.updatedAt : undefined,
  };
}

export const LiveRoom: React.FC<LiveRoomProps> = ({ sessionId, onOpenAuth }) => {
  const { locale, setLocale, theme, setTheme, firebaseUser, isGuest, profile, navigate } = useApp();
  const isFa = locale === 'fa';
  const t = COPY[locale];

  // Pre-join state
  const [roomInfo, setRoomInfo] = useState<RoomInfo | null>(null);
  const [infoLoading, setInfoLoading] = useState(true);
  const [infoError, setInfoError] = useState('');
  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [passcode, setPasscode] = useState('');
  const [ticketCodeInput, setTicketCodeInput] = useState(
    () => new URLSearchParams(window.location.search).get('ticket') || '',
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
  const [showDeviceSettings, setShowDeviceSettings] = useState(false);
  const canViewDiagnostics = Boolean(
    profile && !isGuest && isPlatformAdminRole(profile.platformRole, profile.isSuperAdmin),
  );
  const canViewDiagnosticsRef = useRef(canViewDiagnostics);
  canViewDiagnosticsRef.current = canViewDiagnostics;
  const [stageTab, setStageTab] = useState<StageTab>('video');
  // Personal Local-Only Workspace Layout Customization
  const layoutScopeKey = useMemo(() => (profile?.id ? `u_${profile.id}` : 'guest'), [profile?.id]);
  const [personalLayout, setPersonalLayout] = useState<PersonalRoomLayoutConfig>(() =>
    loadPersonalLayoutConfig(profile?.id ? `u_${profile.id}` : 'guest'),
  );
  const [layoutMode, setLayoutMode] = useState<'speaker' | 'grid'>(() =>
    LAYOUT_PRESETS[loadPersonalLayoutConfig(profile?.id ? `u_${profile.id}` : 'guest').preset].videoMode,
  );
  const [sidePanel, setSidePanel] = useState<SidePanel>(null);
  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(true);
  const [screenSharing, setScreenSharing] = useState(false);
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [roomNotice, setRoomNotice] = useState('');
  const [breakoutBanner, setBreakoutBanner] = useState('');
  const [confirmEndModal, setConfirmEndModal] = useState(false);
  const [endingSession, setEndingSession] = useState(false);
  const [kickedMessage, setKickedMessage] = useState('');

  const [customizeLayoutMode, setCustomizeLayoutMode] = useState(false);
  const [layoutEditorOpen, setLayoutEditorOpen] = useState(false);
  const [stageFullscreen, setStageFullscreen] = useState(false);
  const workspaceRowRef = useRef<HTMLDivElement | null>(null);
  const [workspaceWidthPx, setWorkspaceWidthPx] = useState(1280);
  const [workspaceHeightPx, setWorkspaceHeightPx] = useState(720);

  useEffect(() => {
    const loaded = loadPersonalLayoutConfig(layoutScopeKey);
    setPersonalLayout(loaded);
    setLayoutMode(LAYOUT_PRESETS[loaded.preset].videoMode);
  }, [layoutScopeKey]);

  const updatePersonalLayout = useCallback(
    (updater: PersonalRoomLayoutConfig | ((prev: PersonalRoomLayoutConfig) => PersonalRoomLayoutConfig)) => {
      setPersonalLayout((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        return savePersonalLayoutConfig(layoutScopeKey, next);
      });
    },
    [layoutScopeKey],
  );

  const handleApplyLayoutPreset = useCallback(
    (presetId: LayoutPresetId) => {
      const next = savePersonalLayoutConfig(layoutScopeKey, createPresetLayoutConfig(presetId));
      setPersonalLayout(next);
      setLayoutMode(LAYOUT_PRESETS[next.preset].videoMode);
    },
    [layoutScopeKey],
  );

  // Active stage shared file & Independent / Follow Presenter state
  const [activeFilePreview, setActiveFilePreview] = useState<{ asset: RoomAsset; url: string } | null>(null);
  const [presentationUrl, setPresentationUrl] = useState<string | null>(null);
  const [presentationUrlError, setPresentationUrlError] = useState('');
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const [uploadProgress, setUploadProgress] = useState({ completed: 0, total: 0 });
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [fitWidth, setFitWidth] = useState(true);
  const [presenterView, setPresenterView] = useState<PresenterDocumentView>(DEFAULT_PRESENTER_VIEW);
  const [pdfViewMode, setPdfViewMode] = useState<DocumentViewMode>('follow');
  const [localPdfView, setLocalPdfView] = useState<LocalPdfViewState>({
    pageIndex: 0,
    zoom: 1,
    fitMode: 'fit-page',
    viewportX: 0,
    viewportY: 0,
  });
  const lastActiveDocAssetIdRef = useRef<string | null>(null);
  const presenterViewEmitTimerRef = useRef<number | null>(null);
  const pendingPresenterViewRef = useRef<PresenterDocumentView | null>(null);
  const lastPresenterEmitAtRef = useRef(0);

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

  const [breakoutNamesText, setBreakoutNamesText] = useState(isFa ? 'گروه ۱\nگروه ۲' : 'Group 1\nGroup 2');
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
  const heartbeatTimerRef = useRef<number | null>(null);
  const explicitLeaveRef = useRef(false);
  const leavingRef = useRef(false);
  const rtcEngineRef = useRef<WebRtcRoomEngine | null>(null);
  const remoteAudioElementsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const blockedRemoteAudioRef = useRef<Set<string>>(new Set());
  const iceServersRef = useRef<RTCIceServer[]>(DEFAULT_ICE_SERVERS);
  const iceServersReadyRef = useRef(false);
  const pendingRemoteSignalsRef = useRef<Array<{ fromKey: string; signal: RoomRtcSignal }>>([]);
  const [iceServersReady, setIceServersReady] = useState(false);
  const [roomStateReady, setRoomStateReady] = useState(false);
  const activeRoomTokenRef = useRef<string | null>(null);
  activeRoomTokenRef.current = roomToken;
  const [iceDiagnostics, setIceDiagnostics] = useState<IceServerDiagnostics | null>(null);
  const [signalingStatus, setSignalingStatus] = useState<SignalingHealthSummary | null>(null);
  const [webrtcDiagnostics, setWebrtcDiagnostics] = useState<WebRtcEngineDiagnostics | null>(null);
  const [remoteAudioTelemetry, setRemoteAudioTelemetry] = useState<Record<string, RemoteAudioPlaybackTelemetry>>({});
  const [remoteVideoTelemetry, setRemoteVideoTelemetry] = useState<Record<string, RemoteVideoRenderTelemetry>>({});
  const meKeyRef = useRef('');
  const localRoomSessionIdRef = useRef('');
  const hasConnectedWsOnceRef = useRef(false);
  const participantsRef = useRef<RoomParticipant[]>([]);
  participantsRef.current = participants;
  const [peerEpoch, setPeerEpoch] = useState(0);
  const stateRefreshTimerRef = useRef<number | null>(null);
  const latestMediaStatesRef = useRef<
    Record<
      string,
      {
        isOnline: boolean;
        audioEnabled: boolean;
        videoEnabled: boolean;
        screenSharing: boolean;
        roomSessionId?: string;
        connGen?: number;
      }
    >
  >({});
  const inRoomMediaInitAttemptedRef = useRef(false);
  const mediaInitGenerationRef = useRef(0);
  const targetVideoKbpsRef = useRef(videoBitrateCapForDevice());
  const healthyStatsRef = useRef(0);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const roomNoticeTimerRef = useRef<number | null>(null);
  const latestMediaRef = useRef({ micEnabled: true, camEnabled: true, audioOnly: false, screenSharing: false });
  const watchedAudioTracksRef = useRef(new WeakSet<MediaStreamTrack>());
  const watchLocalAudioTrack = useCallback((track: MediaStreamTrack) => {
    if (watchedAudioTracksRef.current.has(track)) return;
    watchedAudioTracksRef.current.add(track);
    track.addEventListener('ended', () => {
      // Ignore events from tracks that have already been replaced or removed.
      if (!localStreamRef.current?.getAudioTracks().includes(track)) return;
      setMicEnabled(false);
      latestMediaRef.current = { ...latestMediaRef.current, micEnabled: false };
      const ws = wsRef.current;
      if (ws?.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify({
            event: 'media:state',
            payload: {
              audioEnabled: false,
              videoEnabled: latestMediaRef.current.camEnabled && !latestMediaRef.current.audioOnly,
              screenSharing: latestMediaRef.current.screenSharing,
            },
          }));
        } catch {
          // The next websocket state reconciliation will publish the current media state.
        }
      }
      const message = isFaRef.current
        ? 'اتصال میکروفون قطع شد. برای فعال‌سازی دوباره، میکروفون را روشن کنید.'
        : 'Microphone track ended. Turn the microphone on to reconnect it.';
      setDeviceWarning(message);
    }, { once: true });
  }, []);
  const stageContextRef = useRef<{ stageTab: StageTab; tileCount: number }>({ stageTab: 'video', tileCount: 1 });
  const isFaRef = useRef(isFa);
  const sessionIdRef = useRef(sessionId);
  const roomFetchRef = useRef<((url: string, init?: RequestInit) => Promise<Response>) | null>(null);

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
  const [decryptedChatMap, setDecryptedChatMap] = useState<
    Record<string, { text: string; encrypted: boolean; locked: boolean }>
  >({});

  useEffect(() => {
    void computeSessionTransportCode(sessionId).then(setTransportSasCode);
  }, [sessionId]);

  useEffect(() => {
    e2eeKeyRef.current = e2eeKey;
  }, [e2eeKey]);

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

  const getRtcEngine = useCallback((): WebRtcRoomEngine => {
    if (!rtcEngineRef.current) {
      rtcEngineRef.current = new WebRtcRoomEngine({
        sendWsSignal: (targetKey, signal, signalId) => {
          const ws = wsRef.current;
          if (!ws || ws.readyState !== WebSocket.OPEN) return false;
          try {
            ws.send(JSON.stringify({ event: 'webrtc:signal', payload: { targetKey, signal, signalId } }));
            return true;
          } catch {
            return false;
          }
        },
        onRemoteStreamChange: (targetKey, stream) => {
          setRemoteStreams((prev) => {
            if (!stream) {
              if (!prev[targetKey]) return prev;
              const copy = { ...prev };
              delete copy[targetKey];
              return copy;
            }
            return { ...prev, [targetKey]: stream };
          });
        },
        onPeerDiagnosticsUpdated: (snapshot) => {
          setWebrtcDiagnostics(snapshot);
        },
        onRecoveryExhausted: () => {
          console.warn('[LiveRoom] Peer media connection recovery exhausted after retries.');
          if (canViewDiagnosticsRef.current) {
            setRoomNotice(
              isFaRef.current
                ? 'ارتباط صوتی/تصویری با یکی از شرکت‌کنندگان برقرار نشد. وضعیت TURN و شبکه را در عیب‌یابی بررسی کنید.'
                : 'Media connection to a participant failed after retries. Open Diagnostics to verify TURN/network.',
            );
          }
        },
        onRefreshIceServers: async () => {
          const fetcher = roomFetchRef.current;
          if (!fetcher) return null;
          const resp = await fetcher(`/api/rooms/${sessionIdRef.current}/ice-servers`).catch(() => null);
          if (!resp || !resp.ok) return null;
          const data = await resp.json().catch(() => null);
          if (data?.diagnostics) setIceDiagnostics(data.diagnostics as IceServerDiagnostics);
          if (data?.signaling) setSignalingStatus(data.signaling as SignalingHealthSummary);
          if (Array.isArray(data?.iceServers) && data.iceServers.length > 0) {
            iceServersRef.current = data.iceServers as RTCIceServer[];
            return iceServersRef.current;
          }
          return null;
        },
      });
    }
    return rtcEngineRef.current;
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

  const handleAudioTelemetryUpdate = useCallback(
    (participantKey: string, telemetry: RemoteAudioPlaybackTelemetry | null) => {
      setRemoteAudioTelemetry((prev) => {
        if (!telemetry) {
          if (!prev[participantKey]) return prev;
          const copy = { ...prev };
          delete copy[participantKey];
          return copy;
        }
        return { ...prev, [participantKey]: telemetry };
      });
    },
    [],
  );

  const handleVideoTelemetryUpdate = useCallback(
    (participantKey: string, telemetry: RemoteVideoRenderTelemetry | null) => {
      setRemoteVideoTelemetry((prev) => {
        if (!telemetry) {
          if (!prev[participantKey]) return prev;
          const copy = { ...prev };
          delete copy[participantKey];
          return copy;
        }
        return { ...prev, [participantKey]: telemetry };
      });
    },
    [],
  );

  useEffect(() => {
    latestMediaRef.current = { micEnabled, camEnabled, audioOnly, screenSharing };
  }, [micEnabled, camEnabled, audioOnly, screenSharing]);

  useEffect(() => {
    if (profile?.displayName && !displayName) {
      setDisplayName(profile.displayName);
    }
  }, [profile, displayName]);

  useEffect(() => {
    isFaRef.current = isFa;
    sessionIdRef.current = sessionId;
  }, [isFa, sessionId]);

  useEffect(() => {
    return () => {
      if (roomNoticeTimerRef.current) window.clearTimeout(roomNoticeTimerRef.current);
      if (presenterViewEmitTimerRef.current) window.clearTimeout(presenterViewEmitTimerRef.current);
      localStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      screenStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      recordingFallbackStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      aiStandaloneStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      rtcEngineRef.current?.dropAllPeers();
      remoteAudioElementsRef.current.clear();
      blockedRemoteAudioRef.current.clear();
      pendingRemoteSignalsRef.current = [];
    };
  }, []);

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

  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    let active = true;
    const refreshDevices = async () => {
      try {
        const devs = await navigator.mediaDevices.enumerateDevices();
        if (!active) return;
        setAudioInputs(devs.filter((d) => d.kind === 'audioinput'));
        setVideoInputs(devs.filter((d) => d.kind === 'videoinput'));
        setAudioOutputs(devs.filter((d) => d.kind === 'audiooutput'));
      } catch {
        // ignore permission-restricted enumerateDevices errors
      }
    };
    void refreshDevices();
    navigator.mediaDevices.addEventListener?.('devicechange', refreshDevices);
    return () => {
      active = false;
      navigator.mediaDevices.removeEventListener?.('devicechange', refreshDevices);
    };
  }, [roomToken]);

  useEffect(() => {
    if (roomToken) return;
    let active = true;
    let audioCtx: AudioContext | null = null;
    let rafId = 0;

    const startPreview = async () => {
      if (typeof window !== 'undefined' && !window.isSecureContext) {
        const detail = classifyMediaError(new Error('Insecure context'), 'both');
        setDeviceWarning(isFa ? detail.userMessageFa : detail.userMessageEn);
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        setDeviceWarning(
          isFa
            ? 'مرورگر دسترسی مستقیم به دوربین و میکروفون را پشتیبانی نمی‌کند.'
            : 'Browser media capture API is unavailable in this environment.',
        );
        return;
      }

      let acquired: MediaStream | null = null;
      let warningMsg = '';

      try {
        acquired = await navigator.mediaDevices.getUserMedia({
          audio: audioConstraintsForDevice(selectedMicId),
          video: audioOnly ? false : cameraConstraintsForDevice(selectedCamId),
        });
      } catch (err: unknown) {
        // If combined audio+video fails (for example camera missing or busy), retry audio-only capture.
        if (!audioOnly) {
          try {
            acquired = await navigator.mediaDevices.getUserMedia({
              audio: audioConstraintsForDevice(selectedMicId),
              video: false,
            });
            const camErr = classifyMediaError(err, 'video');
            warningMsg = isFa ? camErr.userMessageFa : camErr.userMessageEn;
          } catch (audioErr: unknown) {
            const detail = classifyMediaError(audioErr, 'both');
            if (active) setDeviceWarning(isFa ? detail.userMessageFa : detail.userMessageEn);
            return;
          }
        } else {
          const detail = classifyMediaError(err, 'audio');
          if (active) setDeviceWarning(isFa ? detail.userMessageFa : detail.userMessageEn);
          return;
        }
      }

      if (!active) {
        acquired.getTracks().forEach((tr) => tr.stop());
        return;
      }

      // Preserve user's intentional mute/cam-off toggles across device changes.
      const mediaFlags = latestMediaRef.current;
      acquired.getAudioTracks().forEach((tr) => {
        tr.enabled = mediaFlags.micEnabled;
        watchLocalAudioTrack(tr);
      });
      acquired.getVideoTracks().forEach((tr) => {
        tr.enabled = mediaFlags.camEnabled && !mediaFlags.audioOnly;
      });

      localStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      localStreamRef.current = acquired;
      if (previewVideoRef.current) {
        previewVideoRef.current.srcObject = acquired;
      }
      setDeviceWarning(warningMsg);

      const devs = await navigator.mediaDevices.enumerateDevices().catch(() => []);
      if (active && devs.length > 0) {
        setAudioInputs(devs.filter((d) => d.kind === 'audioinput'));
        setVideoInputs(devs.filter((d) => d.kind === 'videoinput'));
        setAudioOutputs(devs.filter((d) => d.kind === 'audiooutput'));
      }

      if (acquired.getAudioTracks().length > 0 && typeof AudioContext !== 'undefined') {
        try {
          audioCtx = new AudioContext();
          const source = audioCtx.createMediaStreamSource(acquired);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          const dataArray = new Uint8Array(analyser.frequencyBinCount);
          let lastPaint = 0;
          const tick = () => {
            if (!active) return;
            const now = performance.now();
            if (now - lastPaint > 100) {
              lastPaint = now;
              analyser.getByteFrequencyData(dataArray);
              const avg = dataArray.reduce((a, b) => a + b, 0) / dataArray.length;
              setMicLevel(Math.min(100, Math.round((avg / 90) * 100)));
            }
            rafId = requestAnimationFrame(tick);
          };
          tick();
        } catch {
          // ignore AudioContext restriction on pre-join page
        }
      }
    };

    void startPreview();

    return () => {
      active = false;
      if (rafId) cancelAnimationFrame(rafId);
      if (audioCtx) void audioCtx.close();
    };
  }, [roomToken, selectedMicId, selectedCamId, audioOnly, isFa, watchLocalAudioTrack]);

  useEffect(() => {
    const el = localVideoRef.current;
    if (!el) return;
    if (roomToken && camEnabled && !audioOnly && localStreamRef.current?.getVideoTracks().some((t) => t.readyState === 'live')) {
      if (el.srcObject !== localStreamRef.current) {
        el.srcObject = localStreamRef.current;
      }
    } else if (el.srcObject !== null) {
      el.srcObject = null;
    }
  }, [roomToken, stageTab, camEnabled, audioOnly, participants.length]);

  useEffect(() => {
    if (roomToken && screenSharing && stageTab === 'video' && screenVideoRef.current && screenStreamRef.current) {
      if (screenVideoRef.current.srcObject !== screenStreamRef.current) {
        screenVideoRef.current.srcObject = screenStreamRef.current;
      }
    }
  }, [roomToken, screenSharing, stageTab]);

  useEffect(() => {
    if (sidePanel === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatMsgs.length, sidePanel]);

  // Measure workspace row for layout clamping & responsive grid
  useEffect(() => {
    const host = workspaceRowRef.current;
    if (!host) return;
    const measure = () => {
      const rect = host.getBoundingClientRect();
      if (rect.width > 0) setWorkspaceWidthPx(rect.width);
      if (rect.height > 0) setWorkspaceHeightPx(rect.height);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(host);
    return () => ro.disconnect();
  }, [roomToken, waitingInLobby]);

  // Hardware release on unexpected tab/page close without invoking explicit /leave (triggers 15s grace window)
  useEffect(() => {
    if (!roomToken) return;
    const handlePageHide = () => {
      localStreamRef.current?.getTracks().forEach((tr) => {
        try {
          tr.stop();
        } catch {
          // ignore
        }
      });
      screenStreamRef.current?.getTracks().forEach((tr) => {
        try {
          tr.stop();
        } catch {
          // ignore
        }
      });
      recordingFallbackStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      aiStandaloneStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    };
    window.addEventListener('pagehide', handlePageHide);
    return () => window.removeEventListener('pagehide', handlePageHide);
  }, [roomToken]);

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

  const syncAuthoritativePresentation = useCallback(
    (nextSession: SessionRecord | null, switchTabIfDocumentChanged = false) => {
      const nextView = resolvePresenterViewFromSession(nextSession);
      const nextAssetId = nextView.assetId ?? null;
      const prevAssetId = lastActiveDocAssetIdRef.current;

      setPresenterView(nextView);

      if (nextAssetId !== prevAssetId) {
        lastActiveDocAssetIdRef.current = nextAssetId;
        // Switching to a different PDF or ending a presentation returns to Follow Presenter cleanly.
        setPdfViewMode('follow');
        setLocalPdfView({
          pageIndex: nextView.pageIndex,
          zoom: nextView.zoom,
          fitMode: nextView.fitMode,
          viewportX: nextView.viewportX,
          viewportY: nextView.viewportY,
        });
        if (switchTabIfDocumentChanged) {
          if (nextAssetId) {
            setActiveFilePreview(null);
            setStageTab('file');
          } else {
            setStageTab((cur) => (cur === 'file' ? 'video' : cur));
          }
        } else if (nextAssetId && prevAssetId === null) {
          // Joining mid-presentation automatically brings participant to the live document.
          setStageTab('file');
        }
      }
    },
    [],
  );

  const loadRoomState = useCallback(async () => {
    const requestToken = roomToken;
    if (!requestToken) return;
    try {
      const resp = await roomFetch(`/api/rooms/${sessionId}/state`);
      if (activeRoomTokenRef.current !== requestToken) return;
      if (resp.status === 403) {
        setKickedMessage(isFa ? 'میزبان دسترسی شما به این اتاق را مسدود کرد.' : 'Your access to this room was revoked.');
        return;
      }
      if (!resp.ok) return;
      const data = await resp.json();
      if (activeRoomTokenRef.current !== requestToken) return;
      if (data.waiting) {
        setWaitingInLobby(true);
        setSession(data.session);
        setOrgMeta(data.organization);
        setMe(data.me);
        setRoomStateReady(true);
        return;
      }
      setWaitingInLobby(false);
      setSession(data.session);
      syncAuthoritativePresentation(data.session, false);
      setOrgMeta(data.organization);
      setMe(data.me);
      if (data.me?.roomSessionId && data.me.roomSessionId !== localRoomSessionIdRef.current) {
        localRoomSessionIdRef.current = data.me.roomSessionId;
        getRtcEngine().setLocalRoomSessionId(data.me.roomSessionId);
      }
      const incomingParticipants = (data.participants || []) as RoomParticipant[];
      const cachedStates = latestMediaStatesRef.current;
      setParticipants(
        incomingParticipants.map((p) => {
          const cached = cachedStates[p.participantKey];
          if (cached && !p.isOnline && cached.isOnline) {
            return { ...p, ...cached };
          }
          return p;
        }),
      );
      setRoomStateReady(true);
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
  }, [roomToken, roomFetch, sessionId, isFa, syncAuthoritativePresentation, getRtcEngine]);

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
        if (!response.ok || !payload.url) {
          throw new Error(payload.error || (isFa ? 'دریافت فایل ارائه ناموفق بود.' : 'Unable to load presentation file.'));
        }
        if (!cancelled) setPresentationUrl(String(payload.url));
      })
      .catch((error) => {
        if (!cancelled) setPresentationUrlError(error instanceof Error ? error.message : 'Unable to load PDF.');
      });
    return () => {
      cancelled = true;
    };
  }, [session?.activeDocumentAssetId, activePresentationAsset, roomFetch, sessionId, isFa]);

  useEffect(() => {
    roomFetchRef.current = roomFetch;
  }, [roomFetch]);

  useEffect(() => {
    const key = me?.participantKey ?? '';
    meKeyRef.current = key;
    const engine = getRtcEngine();
    engine.setIdentity(key, me?.breakoutRoomId ?? null);
    if (key && iceServersReadyRef.current && pendingRemoteSignalsRef.current.length > 0) {
      const queued = pendingRemoteSignalsRef.current.splice(0);
      for (const item of queued) {
        engine.handleRemoteSignal(item.fromKey, item.signal);
      }
    }
  }, [me?.participantKey, me?.breakoutRoomId, getRtcEngine]);

  useEffect(() => {
    getRtcEngine().setE2eeKey(e2eeKey);
  }, [e2eeKey, getRtcEngine]);

  useEffect(() => {
    setRoomStateReady(false);
    if (!roomToken) {
      setParticipants([]);
      latestMediaStatesRef.current = {};
      return;
    }
    let closedByUser = false;
    explicitLeaveRef.current = false;
    hasConnectedWsOnceRef.current = false;

    const connectWs = () => {
      if (explicitLeaveRef.current || closedByUser) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws?token=${encodeURIComponent(roomToken)}`;
      setWsStatus(reconnectAttemptRef.current > 0 ? 'reconnecting' : 'connecting');
      const ws = new WebSocket(url);
      wsRef.current = ws;
      let hasReconciledMediaState = false;

      if (heartbeatTimerRef.current) {
        window.clearInterval(heartbeatTimerRef.current);
        heartbeatTimerRef.current = null;
      }

      ws.onopen = () => {
        const wasReconnect = hasConnectedWsOnceRef.current || reconnectAttemptRef.current > 0;
        hasConnectedWsOnceRef.current = true;
        reconnectAttemptRef.current = 0;
        setWsStatus('connected');
        const engine = getRtcEngine();
        engine.setStreams(localStreamRef.current, screenStreamRef.current);
        engine.setWsConnected(true);
        if (wasReconnect) {
          engine.recordLifecycleEvent('participant_reconnected', {
            targetKey: meKeyRef.current || undefined,
            roomSessionId: localRoomSessionIdRef.current || undefined,
            detail: 'ws_reconnected',
          });
        }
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
        heartbeatTimerRef.current = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN && (typeof document === 'undefined' || !document.hidden)) {
            try {
              ws.send(JSON.stringify({ event: 'presence:ping', payload: {} }));
            } catch {
              // ignore
            }
          }
        }, 15_000);
        void loadRoomState();
      };

      ws.onmessage = async (ev) => {
        try {
          const msg = JSON.parse(ev.data) as { event: string; payload: Record<string, unknown> };
          switch (msg.event) {
            case 'presence:update': {
              if (!hasReconciledMediaState && ws.readyState === WebSocket.OPEN) {
                hasReconciledMediaState = true;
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
              }
              const states = (msg.payload['mediaStates'] || {}) as Record<
                string,
                {
                  isOnline: boolean;
                  audioEnabled: boolean;
                  videoEnabled: boolean;
                  screenSharing: boolean;
                  roomSessionId?: string;
                  connGen?: number;
                }
              >;
              latestMediaStatesRef.current = states;
              let needStateRefresh = false;
              const existingMap = new Map(participantsRef.current.map((p) => [p.participantKey, p]));
              for (const [k, st] of Object.entries(states)) {
                const existing = existingMap.get(k);
                if (
                  st?.isOnline &&
                  (!existing ||
                    existing.status !== 'joined' ||
                    (st.roomSessionId && existing.roomSessionId && st.roomSessionId !== existing.roomSessionId))
                ) {
                  needStateRefresh = true;
                  break;
                }
              }
              setParticipants((prev) =>
                prev.map((p) => {
                  const s = states[p.participantKey];
                  return s ? { ...p, ...s } : { ...p, isOnline: false };
                }),
              );
              if (needStateRefresh && stateRefreshTimerRef.current === null) {
                stateRefreshTimerRef.current = window.setTimeout(() => {
                  stateRefreshTimerRef.current = null;
                  void loadRoomState();
                }, 120);
              }
              break;
            }
            case 'participants:changed':
            case 'qa:changed':
            case 'polls:changed':
            case 'breakouts:changed':
            case 'assets:changed': {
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
            case 'presentation:state': {
              const assetId = typeof msg.payload['assetId'] === 'string' ? msg.payload['assetId'] : null;
              const pageIndex = Math.max(0, Math.min(499, Number(msg.payload['pageIndex'] ?? 0) || 0));
              const view = (msg.payload['view'] as PresenterDocumentView | null | undefined) ?? null;
              setSession((prev) => {
                if (!prev) return prev;
                const updated: SessionRecord = {
                  ...prev,
                  activeDocumentAssetId: assetId,
                  activeDocumentPage: pageIndex,
                  activeDocumentView: view,
                };
                syncAuthoritativePresentation(updated, false);
                return updated;
              });
              break;
            }
            case 'presentation:changed': {
              const assetId = typeof msg.payload['assetId'] === 'string' ? msg.payload['assetId'] : null;
              const pageIndex = Math.max(0, Math.min(499, Number(msg.payload['pageIndex'] ?? 0) || 0));
              const view = (msg.payload['view'] as PresenterDocumentView | null | undefined) ?? null;
              setSession((prev) => {
                if (!prev) return prev;
                const updated: SessionRecord = {
                  ...prev,
                  activeDocumentAssetId: assetId,
                  activeDocumentPage: pageIndex,
                  activeDocumentView: view,
                };
                syncAuthoritativePresentation(updated, true);
                return updated;
              });
              setActiveFilePreview(null);
              if (assetId) setStageTab('file');
              else setStageTab('video');
              break;
            }
            case 'presentation:page': {
              const assetId = String(msg.payload['assetId'] || '');
              const pageIndex = Math.max(0, Math.min(499, Number(msg.payload['pageIndex'] ?? 0) || 0));
              const view = (msg.payload['view'] as PresenterDocumentView | null | undefined) ?? null;
              setSession((prev) => {
                if (!prev || prev.activeDocumentAssetId !== assetId) return prev;
                const updated: SessionRecord = {
                  ...prev,
                  activeDocumentPage: pageIndex,
                  activeDocumentView: view ?? prev.activeDocumentView,
                };
                setPresenterView(resolvePresenterViewFromSession(updated));
                return updated;
              });
              break;
            }
            case 'presentation:view': {
              const view = msg.payload as unknown as PresenterDocumentView;
              if (!view?.assetId) break;
              setSession((prev) => {
                if (!prev || prev.activeDocumentAssetId !== view.assetId) return prev;
                const updated: SessionRecord = {
                  ...prev,
                  activeDocumentPage: view.pageIndex,
                  activeDocumentView: view,
                };
                setPresenterView(resolvePresenterViewFromSession(updated));
                return updated;
              });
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
                setRoomNotice(isFa ? 'میزبان میکروفون شما را بست.' : 'Your microphone was muted by the host.');
              }
              void loadRoomState();
              break;
            }
            case 'moderation:force_cam': {
              const disabled = Boolean(msg.payload['disabled']);
              if (disabled) {
                setCamEnabled(false);
                if (!latestMediaRef.current.screenSharing) {
                  void getRtcEngine().syncOutgoingTrack('video', null, localStreamRef.current);
                }
                if (localStreamRef.current) {
                  for (const tr of localStreamRef.current.getVideoTracks()) {
                    try {
                      tr.stop();
                    } catch {
                      // ignore
                    }
                    try {
                      localStreamRef.current.removeTrack(tr);
                    } catch {
                      // ignore
                    }
                  }
                }
                if (localVideoRef.current) localVideoRef.current.srcObject = null;
                setRoomNotice(isFa ? 'میزبان دوربین شما را بست.' : 'Your camera was disabled by the host.');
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
                    ? 'جلسه به پایان رسید.'
                    : 'The session has ended.'
                  : isFa
                    ? 'از اتاق خارج شدید.'
                    : 'You were removed from this room.',
              );
              break;
            }
            case 'breakout:sync': {
              void loadRoomState();
              break;
            }
            case 'webrtc:signal': {
              const fromKey = String(msg.payload['fromKey'] || '');
              const sig = msg.payload['signal'] as RoomRtcSignal | undefined;
              const signalId = typeof msg.payload['signalId'] === 'string' ? msg.payload['signalId'] : undefined;
              const fromSessionId =
                typeof msg.payload['fromSessionId'] === 'string' ? msg.payload['fromSessionId'] : undefined;
              if (!fromKey || !sig) break;
              const enriched: RoomRtcSignal = {
                ...sig,
                ...(signalId && !sig.signalId ? { signalId } : {}),
                ...(fromSessionId && !sig.fromSessionId ? { fromSessionId } : {}),
              };
              if (!iceServersReadyRef.current || !meKeyRef.current) {
                pendingRemoteSignalsRef.current.push({ fromKey, signal: enriched });
              } else {
                getRtcEngine().handleRemoteSignal(fromKey, enriched);
              }
              break;
            }
            case 'webrtc:signal_ack': {
              const signalId = String(msg.payload['signalId'] || '');
              if (signalId) getRtcEngine().handleSignalAck(signalId);
              break;
            }
            case 'webrtc:signal_rejected': {
              const targetKey = String(msg.payload['targetKey'] || '');
              const signalId = String(msg.payload['signalId'] || '');
              const reason = String(msg.payload['reason'] || 'rejected');
              getRtcEngine().handleSignalRejected(targetKey, signalId, reason);
              break;
            }
            case 'peer:joined': {
              const joinedKey = String(msg.payload['participantKey'] || '');
              const joinedSessionId =
                typeof msg.payload['roomSessionId'] === 'string' ? msg.payload['roomSessionId'] : undefined;
              const joinedConnGen =
                typeof msg.payload['connGen'] === 'number' ? msg.payload['connGen'] : undefined;
              const joinedBreakout =
                msg.payload['breakoutRoomId'] === undefined
                  ? undefined
                  : (msg.payload['breakoutRoomId'] as string | null);
              if (joinedKey) {
                getRtcEngine().handlePeerJoined(joinedKey, joinedSessionId, joinedConnGen);
                const knownPeer = participantsRef.current.some((p) => p.participantKey === joinedKey);
                setParticipants((prev) =>
                  prev.map((p) =>
                    p.participantKey === joinedKey
                      ? {
                          ...p,
                          status: 'joined',
                          isOnline: true,
                          connectionStatus: 'connected',
                          ...(joinedSessionId ? { roomSessionId: joinedSessionId } : {}),
                          ...(joinedConnGen !== undefined ? { connGen: joinedConnGen } : {}),
                          ...(joinedBreakout !== undefined ? { breakoutRoomId: joinedBreakout } : {}),
                        }
                      : p,
                  ),
                );
                if (!knownPeer && stateRefreshTimerRef.current === null) {
                  stateRefreshTimerRef.current = window.setTimeout(() => {
                    stateRefreshTimerRef.current = null;
                    void loadRoomState();
                  }, 60);
                }
                setPeerEpoch((n) => n + 1);
              }
              break;
            }
            case 'peer:left': {
              const leftKey = String(msg.payload['participantKey'] || '');
              const leftSessionId =
                typeof msg.payload['roomSessionId'] === 'string' ? msg.payload['roomSessionId'] : undefined;
              const leftConnGen =
                typeof msg.payload['connGen'] === 'number' ? msg.payload['connGen'] : undefined;
              const leftReason = typeof msg.payload['reason'] === 'string' ? msg.payload['reason'] : undefined;
              if (leftKey) {
                getRtcEngine().handlePeerLeft(leftKey, leftSessionId, leftConnGen, leftReason);
                setParticipants((prev) =>
                  prev.map((p) => {
                    if (p.participantKey !== leftKey) return p;
                    if (leftSessionId && p.roomSessionId && p.roomSessionId !== leftSessionId) {
                      return p;
                    }
                    if (leftReason === 'reconnecting') {
                      return { ...p, isOnline: false, connectionStatus: 'reconnecting' };
                    }
                    return { ...p, status: 'left', isOnline: false, connectionStatus: 'offline' };
                  }),
                );
                setPeerEpoch((n) => n + 1);
              }
              break;
            }
          }
        } catch (err) {
          console.error('WS client message parse error:', err);
        }
      };

      ws.onclose = (ev) => {
        if (heartbeatTimerRef.current) {
          window.clearInterval(heartbeatTimerRef.current);
          heartbeatTimerRef.current = null;
        }
        const engine = getRtcEngine();
        engine.setWsConnected(false);

        const nonRetryableCodes = new Set([4000, 4001, 4002, 4003, 4009]);
        if (nonRetryableCodes.has(ev.code)) {
          closedByUser = true;
          engine.dropAllPeers();
          setWsStatus('disconnected');
          if (ev.code === 4009) {
            localStreamRef.current?.getTracks().forEach((tr) => tr.stop());
            screenStreamRef.current?.getTracks().forEach((tr) => tr.stop());
            if (!explicitLeaveRef.current) {
              setKickedMessage(
                isFa
                  ? 'این جلسه در تب یا ورود جدیدتری باز شد.'
                  : 'This session was opened in a newer tab or rejoin.',
              );
            }
          } else if ((ev.code === 4002 || ev.code === 4003) && !explicitLeaveRef.current) {
            setKickedMessage(
              ev.reason === 'Participant left'
                ? isFa
                  ? 'از اتاق خارج شدید.'
                  : 'You have left this room.'
                : isFa
                  ? 'نشست اتاق منقضی یا بسته شد.'
                  : 'Your room session expired or ended.',
            );
          }
          return;
        }

        if (closedByUser || explicitLeaveRef.current) {
          setWsStatus('disconnected');
          return;
        }

        // Drop peers cleanly during transient disconnect so reconnection triggers fresh negotiation on open.
        engine.dropAllPeers();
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
      getRtcEngine().setWsConnected(false);
      if (heartbeatTimerRef.current) {
        window.clearInterval(heartbeatTimerRef.current);
        heartbeatTimerRef.current = null;
      }
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (stateRefreshTimerRef.current) {
        window.clearTimeout(stateRefreshTimerRef.current);
        stateRefreshTimerRef.current = null;
      }
      wsRef.current?.close();
    };
  }, [roomToken, loadRoomState, getRtcEngine, isFa, syncAuthoritativePresentation]);

  // Initiate & prune WebRTC peer connections cleanly via deterministic engine
  useEffect(() => {
    const myKey = me?.participantKey;
    const engine = getRtcEngine();
    engine.setStreams(localStreamRef.current, screenStreamRef.current);
    const ready = Boolean(roomToken && !waitingInLobby && me && myKey && iceServersReady && wsStatus === 'connected' && roomStateReady);
    if (!ready) {
      if (!roomToken || waitingInLobby) engine.dropAllPeers();
      return;
    }
    engine.syncPeers(
      participants.map((p) => ({
        participantKey: p.participantKey,
        breakoutRoomId: p.breakoutRoomId ?? null,
        status: p.status,
        isOnline: p.isOnline,
        roomSessionId: p.roomSessionId,
        connGen: p.connGen,
      })),
      true,
    );
  }, [roomToken, waitingInLobby, me, iceServersReady, wsStatus, roomStateReady, participants, getRtcEngine, peerEpoch]);

  // Recover missing local media independently. A live video track must never hide a missing microphone (or vice versa).
  useEffect(() => {
    if (!roomToken) {
      inRoomMediaInitAttemptedRef.current = false;
      return;
    }
    if (waitingInLobby || inRoomMediaInitAttemptedRef.current) return;

    const attemptId = ++mediaInitGenerationRef.current;
    let cancelled = false;
    let completed = false;
    const flags = latestMediaRef.current;
    const wantsVideo = flags.camEnabled && !flags.audioOnly;

    const getLiveTrack = (kind: 'audio' | 'video') =>
      localStreamRef.current?.getTracks().find((track) => track.kind === kind && track.readyState === 'live') ?? null;

    const publishMicUnavailable = () => {
      setMicEnabled(false);
      latestMediaRef.current = { ...latestMediaRef.current, micEnabled: false };
      const ws = wsRef.current;
      if (ws?.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify({
            event: 'media:state',
            payload: {
              audioEnabled: false,
              videoEnabled: latestMediaRef.current.camEnabled && !latestMediaRef.current.audioOnly,
              screenSharing: latestMediaRef.current.screenSharing,
            },
          }));
        } catch {
          // The local UI still reflects the unavailable microphone; WebSocket state will reconcile later.
        }
      }
    };

    const bootstrapInRoomMedia = async () => {
      const existingAudio = getLiveTrack('audio');
      const existingVideo = getLiveTrack('video');
      const needsAudio = !existingAudio;
      const needsVideo = wantsVideo && !existingVideo;

      // Reuse valid tracks, but still reconcile them with the RTC engine. This repairs peers
      // created just before media capture completed without reacquiring healthy hardware.
      if (!needsAudio && !needsVideo) {
        inRoomMediaInitAttemptedRef.current = true;
        const currentStream = localStreamRef.current;
        if (currentStream) {
          const engine = getRtcEngine();
          // Keep the real MediaStreamTrack flags aligned with the user's current controls.
          if (existingAudio) {
            existingAudio.enabled = flags.micEnabled;
            watchLocalAudioTrack(existingAudio);
          }
          if (existingVideo) existingVideo.enabled = flags.camEnabled && !flags.audioOnly;
          engine.setStreams(currentStream, screenStreamRef.current);
          if (existingAudio) await engine.syncOutgoingTrack('audio', existingAudio, currentStream);
          if (existingVideo && !flags.screenSharing) await engine.syncOutgoingTrack('video', existingVideo, currentStream);
        }
        completed = true;
        return;
      }

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        inRoomMediaInitAttemptedRef.current = false;
        if (needsAudio) {
          publishMicUnavailable();
          const detail = classifyMediaError(new Error('Unsupported'), 'audio');
          setDeviceWarning(isFaRef.current ? detail.userMessageFa : detail.userMessageEn);
        }
        completed = true;
        return;
      }

      inRoomMediaInitAttemptedRef.current = true;
      let acquired: MediaStream | null = null;
      const warnings: string[] = [];
      const request = {
        audio: needsAudio ? audioConstraintsForDevice(selectedMicId) : false,
        video: needsVideo ? cameraConstraintsForDevice(selectedCamId) : false,
      };

      try {
        acquired = await navigator.mediaDevices.getUserMedia(request);
      } catch (primaryError: unknown) {
        if (needsAudio && needsVideo) {
          // Preserve audio as the first fallback: a failed camera must not prevent voice participation.
          try {
            acquired = await navigator.mediaDevices.getUserMedia({
              audio: audioConstraintsForDevice(selectedMicId),
              video: false,
            });
            const cameraError = classifyMediaError(primaryError, 'video');
            warnings.push(isFaRef.current ? cameraError.userMessageFa : cameraError.userMessageEn);
          } catch (audioError: unknown) {
            // If the microphone cannot be acquired, still attempt camera-only media so the user
            // can participate visually while receiving a clear microphone-unavailable state.
            try {
              acquired = await navigator.mediaDevices.getUserMedia({
                audio: false,
                video: cameraConstraintsForDevice(selectedCamId),
              });
              const audioDetail = classifyMediaError(audioError, 'audio');
              warnings.push(isFaRef.current ? audioDetail.userMessageFa : audioDetail.userMessageEn);
            } catch {
              const detail = classifyMediaError(audioError, 'audio');
              if (!cancelled) {
                publishMicUnavailable();
                setDeviceWarning(isFaRef.current ? detail.userMessageFa : detail.userMessageEn);
              }
            }
          }
        } else if (needsAudio) {
          const detail = classifyMediaError(primaryError, 'audio');
          if (!cancelled) {
            publishMicUnavailable();
            setDeviceWarning(isFaRef.current ? detail.userMessageFa : detail.userMessageEn);
          }
        } else if (needsVideo) {
          const detail = classifyMediaError(primaryError, 'video');
          warnings.push(isFaRef.current ? detail.userMessageFa : detail.userMessageEn);
        }
      }

      if (cancelled || mediaInitGenerationRef.current !== attemptId) {
        acquired?.getTracks().forEach((track) => track.stop());
        return;
      }

      if (!acquired) {
        inRoomMediaInitAttemptedRef.current = false;
        if (needsAudio) publishMicUnavailable();
        completed = true;
        return;
      }

      const currentFlags = latestMediaRef.current;
      acquired.getAudioTracks().forEach((track) => {
        track.enabled = currentFlags.micEnabled;
        watchLocalAudioTrack(track);
      });
      acquired.getVideoTracks().forEach((track) => {
        track.enabled = currentFlags.camEnabled && !currentFlags.audioOnly;
      });

      // Merge newly acquired tracks with healthy tracks of the other kind. Never stop a
      // working camera just because the microphone needed to be reacquired (or vice versa).
      const acquiredKinds = new Set(acquired.getTracks().map((track) => track.kind));
      const previousTracks = localStreamRef.current?.getTracks() ?? [];
      const preservedTracks: MediaStreamTrack[] = [];
      for (const oldTrack of previousTracks) {
        if (oldTrack.readyState === 'live' && !acquiredKinds.has(oldTrack.kind)) {
          preservedTracks.push(oldTrack);
        } else {
          try { oldTrack.stop(); } catch { /* already ended */ }
        }
      }

      const mergedStream = new MediaStream([...preservedTracks, ...acquired.getTracks()]);
      localStreamRef.current = mergedStream;
      if (localVideoRef.current) {
        const hasVisibleVideo = mergedStream.getVideoTracks().some((track) => track.readyState === 'live' && track.enabled);
        localVideoRef.current.srcObject = hasVisibleVideo ? mergedStream : null;
      }
      if (warnings.length > 0) setDeviceWarning(warnings.join(' '));
      else setDeviceWarning('');

      const engine = getRtcEngine();
      engine.setStreams(mergedStream, screenStreamRef.current);
      const audioTrack = mergedStream.getAudioTracks().find((track) => track.readyState === 'live') ?? null;
      const videoTrack = mergedStream.getVideoTracks().find((track) => track.readyState === 'live') ?? null;
      if (audioTrack) await engine.syncOutgoingTrack('audio', audioTrack, mergedStream);
      if (videoTrack && !currentFlags.screenSharing) await engine.syncOutgoingTrack('video', videoTrack, mergedStream);

      if (!audioTrack) publishMicUnavailable();
      completed = true;
    };

    void bootstrapInRoomMedia().catch((error: unknown) => {
      if (cancelled || mediaInitGenerationRef.current !== attemptId) return;
      inRoomMediaInitAttemptedRef.current = false;
      const detail = classifyMediaError(error, 'audio');
      setDeviceWarning(isFaRef.current ? detail.userMessageFa : detail.userMessageEn);
    });

    return () => {
      cancelled = true;
      if (mediaInitGenerationRef.current === attemptId && !completed) {
        inRoomMediaInitAttemptedRef.current = false;
      }
    };
  }, [roomToken, waitingInLobby, selectedMicId, selectedCamId, getRtcEngine, watchLocalAudioTrack]);

  useEffect(() => {
    if (!roomToken) {
      iceServersReadyRef.current = false;
      setIceServersReady(false);
      setIceDiagnostics(null);
      setSignalingStatus(null);
      pendingRemoteSignalsRef.current = [];
      return;
    }
    let cancelled = false;
    iceServersReadyRef.current = false;
    setIceServersReady(false);
    iceServersRef.current = DEFAULT_ICE_SERVERS;
    const engine = getRtcEngine();
    engine.setIceServers(DEFAULT_ICE_SERVERS);

    void roomFetch(`/api/rooms/${sessionId}/ice-servers`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled || !d) return;
        if (Array.isArray(d.iceServers) && d.iceServers.length > 0) {
          iceServersRef.current = d.iceServers as RTCIceServer[];
          engine.setIceServers(iceServersRef.current);
        }
        if (d.diagnostics) setIceDiagnostics(d.diagnostics as IceServerDiagnostics);
        if (d.signaling) setSignalingStatus(d.signaling as SignalingHealthSummary);
      })
      .catch((err) => {
        console.warn('Unable to load TURN configuration; using default STUN servers.', err);
      })
      .finally(() => {
        if (cancelled) return;
        iceServersReadyRef.current = true;
        setIceServersReady(true);
        if (meKeyRef.current) {
          const queued = pendingRemoteSignalsRef.current.splice(0);
          for (const item of queued) engine.handleRemoteSignal(item.fromKey, item.signal);
        }
      });

    return () => {
      cancelled = true;
      iceServersReadyRef.current = false;
    };
  }, [roomToken, roomFetch, sessionId, getRtcEngine]);

  // WebRTC quality monitoring, visibility-aware pausing, and layout-aware adaptive bitrate
  useEffect(() => {
    if (!roomToken) return;
    let cancelled = false;
    const baseCap = videoBitrateCapForDevice();

    const sample = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const engine = getRtcEngine();
      const diag = await engine.collectDiagnostics();
      if (cancelled) return;

      setSpeakingKey(diag.speakingKey);

      const { stageTab: curStage, tileCount } = stageContextRef.current;
      const isSecondaryVideo = curStage === 'file' || curStage === 'whiteboard';
      const layoutCap = isSecondaryVideo ? Math.min(baseCap, 500) : tileCount >= 6 ? Math.min(baseCap, 650) : baseCap;

      let target = Math.min(targetVideoKbpsRef.current, layoutCap);
      const loss = diag.maxLossPct ?? 0;
      const rtt = diag.avgRttMs ?? 0;
      if (loss > 5 || rtt > 400) {
        target = Math.max(150, Math.round(target * 0.75));
        healthyStatsRef.current = 0;
      } else if (loss < 1 && rtt > 0 && rtt < 180) {
        healthyStatsRef.current += 1;
        if (healthyStatsRef.current >= 2) {
          target = Math.min(layoutCap, Math.round(target * 1.2 + 60));
          healthyStatsRef.current = 0;
        }
      } else {
        healthyStatsRef.current = 0;
      }
      if (target !== targetVideoKbpsRef.current) {
        targetVideoKbpsRef.current = target;
      }
      engine.applyVideoBitrate(target);
    };

    const id = window.setInterval(() => void sample(), 5000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [roomToken, getRtcEngine]);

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

  const syncTrackToPeers = useCallback(
    async (track: MediaStreamTrack | null, stream: MediaStream | null, kind?: 'audio' | 'video') => {
      const wanted = (track?.kind as 'audio' | 'video' | undefined) ?? kind;
      if (!wanted) return;
      const engine = getRtcEngine();
      engine.setStreams(localStreamRef.current, screenStreamRef.current);
      const res = await engine.syncOutgoingTrack(wanted, track, stream);
      if (res.errors.length > 0) {
        console.warn('syncOutgoingTrack warnings:', res.errors);
      }
    },
    [getRtcEngine],
  );

  // Truly stop physical camera hardware and detach video sender tracks
  const releasePhysicalCamera = useCallback(async () => {
    if (!latestMediaRef.current.screenSharing) {
      await syncTrackToPeers(null, localStreamRef.current, 'video');
    }
    if (localStreamRef.current) {
      for (const tr of localStreamRef.current.getVideoTracks()) {
        try {
          tr.stop();
        } catch {
          // ignore
        }
        try {
          localStreamRef.current.removeTrack(tr);
        } catch {
          // ignore
        }
      }
    }
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (previewVideoRef.current) previewVideoRef.current.srcObject = null;
  }, [syncTrackToPeers]);

  const switchAudioDeviceInRoom = useCallback(
    async (deviceId: string) => {
      setSelectedMicId(deviceId);
      if (!roomToken || !navigator.mediaDevices?.getUserMedia) return;
      try {
        const audioStream = await navigator.mediaDevices.getUserMedia({
          audio: audioConstraintsForDevice(deviceId),
        });
        const newTrack = audioStream.getAudioTracks()[0];
        if (!newTrack) return;
        newTrack.enabled = latestMediaRef.current.micEnabled;
        if (!localStreamRef.current) localStreamRef.current = new MediaStream();
        for (const old of localStreamRef.current.getAudioTracks()) {
          localStreamRef.current.removeTrack(old);
          old.stop();
        }
        localStreamRef.current.addTrack(newTrack);
        watchLocalAudioTrack(newTrack);
        setDeviceWarning('');
        await syncTrackToPeers(newTrack, localStreamRef.current, 'audio');
      } catch (err) {
        const detail = classifyMediaError(err, 'audio');
        showNotice(isFa ? detail.userMessageFa : detail.userMessageEn);
      }
    },
    [roomToken, syncTrackToPeers, showNotice, isFa, watchLocalAudioTrack],
  );

  const switchVideoDeviceInRoom = useCallback(
    async (deviceId: string) => {
      setSelectedCamId(deviceId);
      if (!roomToken || latestMediaRef.current.audioOnly || !latestMediaRef.current.camEnabled || !navigator.mediaDevices?.getUserMedia) {
        return;
      }
      try {
        const videoStream = await navigator.mediaDevices.getUserMedia({
          video: cameraConstraintsForDevice(deviceId),
        });
        const newTrack = videoStream.getVideoTracks()[0];
        if (!newTrack) return;
        newTrack.enabled = true;
        if (!localStreamRef.current) localStreamRef.current = new MediaStream();
        for (const old of localStreamRef.current.getVideoTracks()) {
          localStreamRef.current.removeTrack(old);
          old.stop();
        }
        localStreamRef.current.addTrack(newTrack);
        if (localVideoRef.current) localVideoRef.current.srcObject = localStreamRef.current;
        setDeviceWarning('');
        if (!latestMediaRef.current.screenSharing) {
          await syncTrackToPeers(newTrack, localStreamRef.current, 'video');
        }
      } catch (err) {
        const detail = classifyMediaError(err, 'video');
        showNotice(isFa ? detail.userMessageFa : detail.userMessageEn);
      }
    },
    [roomToken, syncTrackToPeers, showNotice, isFa],
  );

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoinError('');
    setJoining(true);
    leavingRef.current = false;
    explicitLeaveRef.current = false;
    reconnectAttemptRef.current = 0;
    inRoomMediaInitAttemptedRef.current = false;
    pendingRemoteSignalsRef.current = [];
    latestMediaStatesRef.current = {};
    setRoomStateReady(false);
    setParticipants([]);
    const engine = getRtcEngine();
    engine.recordLifecycleEvent('participant_join_requested', {
      detail: 'client_join_request',
    });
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
        await releasePhysicalCamera();
      }

      const nextRoomSessionId =
        typeof data.roomSessionId === 'string'
          ? data.roomSessionId
          : typeof data.participant?.roomSessionId === 'string'
            ? data.participant.roomSessionId
            : '';
      localRoomSessionIdRef.current = nextRoomSessionId;
      if (nextRoomSessionId) {
        engine.setLocalRoomSessionId(nextRoomSessionId);
      }
      engine.recordLifecycleEvent('participant_join_confirmed', {
        targetKey: data.participant?.participantKey,
        roomSessionId: nextRoomSessionId || undefined,
        detail: data.participant?.status || 'joined',
      });

      setRoomToken(data.roomToken);
      setSession(data.session);
      syncAuthoritativePresentation(data.session, false);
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
      showNotice(isFa ? 'میزبان میکروفون را بسته است.' : 'Microphone locked by host.');
      return;
    }

    // The MediaStreamTrack is the source of truth. React state can be stale if the
    // device was unplugged, the browser suspended capture, or the track ended.
    const liveAudioTracks = localStreamRef.current?.getAudioTracks().filter(
      (track) => track.readyState === 'live',
    ) ?? [];
    const hasActuallyEnabledTrack = liveAudioTracks.some((track) => track.enabled);
    const next = !hasActuallyEnabledTrack;

    if (next && liveAudioTracks.length === 0) {
      if (!navigator.mediaDevices?.getUserMedia) {
        const detail = classifyMediaError(new Error('Unsupported'), 'audio');
        setMicEnabled(false);
        latestMediaRef.current = { ...latestMediaRef.current, micEnabled: false };
        emitWs('media:state', { audioEnabled: false, videoEnabled: camEnabled && !audioOnly, screenSharing });
        showNotice(isFa ? detail.userMessageFa : detail.userMessageEn);
        return;
      }

      let audioStream: MediaStream | null = null;
      try {
        audioStream = await navigator.mediaDevices.getUserMedia({
          audio: audioConstraintsForDevice(selectedMicId),
        }).catch(async (err) => {
          if (err instanceof Error && err.name === 'OverconstrainedError' && selectedMicId) {
            setSelectedMicId('');
            return navigator.mediaDevices.getUserMedia({ audio: audioConstraintsForDevice() });
          }
          throw err;
        });

        const track = audioStream.getAudioTracks().find((item) => item.readyState === 'live');
        if (!track) {
          audioStream.getTracks().forEach((item) => item.stop());
          throw new Error('No live microphone track was returned by the browser.');
        }

        if (!localStreamRef.current) localStreamRef.current = new MediaStream();
        for (const oldTrack of localStreamRef.current.getAudioTracks()) {
          localStreamRef.current.removeTrack(oldTrack);
          try { oldTrack.stop(); } catch { /* already ended */ }
        }
        track.enabled = true;
        localStreamRef.current.addTrack(track);
        watchLocalAudioTrack(track);
        setDeviceWarning('');
      } catch (err) {
        audioStream?.getTracks().forEach((item) => {
          if (!localStreamRef.current?.getTracks().includes(item)) item.stop();
        });
        const detail = classifyMediaError(err, 'audio');
        setMicEnabled(false);
        latestMediaRef.current = { ...latestMediaRef.current, micEnabled: false };
        emitWs('media:state', { audioEnabled: false, videoEnabled: camEnabled && !audioOnly, screenSharing });
        setDeviceWarning(isFa ? detail.userMessageFa : detail.userMessageEn);
        showNotice(isFa ? detail.userMessageFa : detail.userMessageEn);
        return;
      }
    }

    const currentAudioTracks = localStreamRef.current?.getAudioTracks().filter(
      (track) => track.readyState === 'live',
    ) ?? [];
    currentAudioTracks.forEach((track) => {
      track.enabled = next;
    });

    if (next && currentAudioTracks[0] && localStreamRef.current) {
      // Reconcile an existing sender too; this repairs cases where a live track
      // exists locally but the peer sender still references an ended/old track.
      await syncTrackToPeers(currentAudioTracks[0], localStreamRef.current, 'audio');
    }

    setMicEnabled(next && currentAudioTracks.length > 0);
    latestMediaRef.current = { ...latestMediaRef.current, micEnabled: next && currentAudioTracks.length > 0 };
    emitWs('media:state', {
      audioEnabled: next && currentAudioTracks.length > 0,
      videoEnabled: camEnabled && !audioOnly,
      screenSharing,
    });
  };

  const toggleCam = async () => {
    if (me?.camDisabledByHost) {
      showNotice(isFa ? 'میزبان دوربین را بسته است.' : 'Camera disabled by host.');
      return;
    }
    const next = audioOnly ? true : !camEnabled;
    if (audioOnly) {
      setAudioOnly(false);
    }

    if (!next) {
      // Camera OFF: detach sender track FIRST, then physically stop camera hardware
      setCamEnabled(false);
      await releasePhysicalCamera();
      emitWs('media:state', { audioEnabled: micEnabled, videoEnabled: false, screenSharing });
      return;
    }

    const liveVideoTracks = localStreamRef.current?.getVideoTracks().filter((tr) => tr.readyState === 'live') ?? [];
    if (liveVideoTracks.length === 0) {
      if (!navigator.mediaDevices?.getUserMedia) {
        const detail = classifyMediaError(new Error('Unsupported'), 'video');
        showNotice(isFa ? detail.userMessageFa : detail.userMessageEn);
        return;
      }
      try {
        const camStream = await navigator.mediaDevices.getUserMedia({
          video: cameraConstraintsForDevice(selectedCamId),
        }).catch(async (err) => {
          if (err instanceof Error && err.name === 'OverconstrainedError' && selectedCamId) {
            setSelectedCamId('');
            return navigator.mediaDevices.getUserMedia({ video: cameraConstraintsForDevice() });
          }
          throw err;
        });
        const vTrack = camStream.getVideoTracks()[0];
        if (vTrack) {
          vTrack.enabled = true;
          if (!localStreamRef.current) localStreamRef.current = new MediaStream();
          for (const dead of localStreamRef.current.getVideoTracks()) {
            localStreamRef.current.removeTrack(dead);
            dead.stop();
          }
          localStreamRef.current.addTrack(vTrack);
          if (localVideoRef.current) localVideoRef.current.srcObject = localStreamRef.current;
          setDeviceWarning('');
          if (!screenSharing) {
            await syncTrackToPeers(vTrack, localStreamRef.current, 'video');
          }
        }
      } catch (err) {
        const detail = classifyMediaError(err, 'video');
        setDeviceWarning(isFa ? detail.userMessageFa : detail.userMessageEn);
        showNotice(isFa ? detail.userMessageFa : detail.userMessageEn);
        return;
      }
    } else {
      liveVideoTracks.forEach((tr) => {
        tr.enabled = true;
      });
      if (localVideoRef.current && localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
      if (!screenSharing) {
        await syncTrackToPeers(liveVideoTracks[0], localStreamRef.current, 'video');
      }
    }

    setCamEnabled(true);
    emitWs('media:state', { audioEnabled: micEnabled, videoEnabled: true, screenSharing });
  };

  const toggleAudioOnly = async () => {
    const next = !audioOnly;
    setAudioOnly(next);
    if (next) {
      setCamEnabled(false);
      await releasePhysicalCamera();
    }
    emitWs('media:state', { audioEnabled: micEnabled, videoEnabled: !next && camEnabled, screenSharing });
  };

  const toggleScreenShare = async () => {
    if (screenSharing) {
      screenStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      screenStreamRef.current = null;
      if (screenVideoRef.current) screenVideoRef.current.srcObject = null;
      setScreenSharing(false);
      const shouldRestoreCam = latestMediaRef.current.camEnabled && !latestMediaRef.current.audioOnly;
      const restoredCam = shouldRestoreCam
        ? (localStreamRef.current?.getVideoTracks().find((tr) => tr.readyState === 'live') ?? null)
        : null;
      await syncTrackToPeers(restoredCam, localStreamRef.current, 'video');
      emitWs('media:state', { audioEnabled: micEnabled, videoEnabled: Boolean(restoredCam), screenSharing: false });
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      showNotice(isFa ? 'این مرورگر اشتراک صفحه را پشتیبانی نمی‌کند.' : 'Screen sharing is unavailable in this browser.');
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
        await syncTrackToPeers(screenTrack, stream, 'video');
        screenTrack.onended = () => {
          setScreenSharing(false);
          screenStreamRef.current = null;
          if (screenVideoRef.current) screenVideoRef.current.srcObject = null;
          const shouldRestore = latestMediaRef.current.camEnabled && !latestMediaRef.current.audioOnly;
          const restored = shouldRestore
            ? (localStreamRef.current?.getVideoTracks().find((tr) => tr.readyState === 'live') ?? null)
            : null;
          void syncTrackToPeers(restored, localStreamRef.current, 'video');
          emitWs('media:state', { audioEnabled: micEnabled, videoEnabled: Boolean(restored), screenSharing: false });
        };
      }
      emitWs('media:state', { audioEnabled: micEnabled, videoEnabled: camEnabled && !audioOnly, screenSharing: true });
    } catch {
      showNotice(isFa ? 'اشتراک صفحه لغو شد.' : 'Screen sharing canceled or blocked.');
    }
  };

  const handleLeaveRoom = async () => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    explicitLeaveRef.current = true;

    const token = roomToken;
    const sid = sessionId;
    const activeSessionId = localRoomSessionIdRef.current;
    rtcEngineRef.current?.recordLifecycleEvent('participant_leave_started', {
      targetKey: meKeyRef.current || undefined,
      roomSessionId: activeSessionId || undefined,
      detail: 'explicit_leave',
    });

    // 1. Signal explicit leave immediately over WS + HTTP (bounded wait so exit is snappy)
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      try {
        wsRef.current.send(
          JSON.stringify({
            event: 'room:leave',
            payload: activeSessionId ? { roomSessionId: activeSessionId } : {},
          }),
        );
      } catch {
        // ignore
      }
    }

    const leaveReq = token
      ? Promise.race([
          fetch(`/api/rooms/${sid}/leave`, {
            method: 'POST',
            keepalive: true,
            headers: {
              'x-room-token': token,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ roomToken: token, roomSessionId: activeSessionId || undefined }),
          }).catch(() => null),
          new Promise((resolve) => window.setTimeout(resolve, 250)),
        ])
      : Promise.resolve();

    // 2. Exception-safe ordered local cleanup (Recorders -> Media tracks -> Elements -> Peers -> Timers -> WS)
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    } catch {
      // ignore
    }
    try {
      if (aiRecorderRef.current && aiRecorderRef.current.state !== 'inactive') {
        aiRecorderRef.current.stop();
      }
    } catch {
      // ignore
    }

    for (const stream of [
      localStreamRef.current,
      screenStreamRef.current,
      recordingFallbackStreamRef.current,
      aiStandaloneStreamRef.current,
    ]) {
      stream?.getTracks().forEach((tr) => {
        try {
          tr.stop();
        } catch {
          // ignore
        }
      });
    }
    localStreamRef.current = null;
    screenStreamRef.current = null;
    recordingFallbackStreamRef.current = null;
    aiStandaloneStreamRef.current = null;

    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (previewVideoRef.current) previewVideoRef.current.srcObject = null;
    if (screenVideoRef.current) screenVideoRef.current.srcObject = null;

    try {
      rtcEngineRef.current?.dropAllPeers();
      rtcEngineRef.current?.recordLifecycleEvent('participant_cleanup_completed', {
        targetKey: meKeyRef.current || undefined,
        roomSessionId: activeSessionId || undefined,
        detail: 'explicit_leave_cleanup',
      });
    } catch {
      // ignore
    }
    localRoomSessionIdRef.current = '';
    remoteAudioElementsRef.current.clear();
    blockedRemoteAudioRef.current.clear();

    if (heartbeatTimerRef.current) {
      window.clearInterval(heartbeatTimerRef.current);
      heartbeatTimerRef.current = null;
    }
    if (reconnectTimerRef.current) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (stateRefreshTimerRef.current) {
      window.clearTimeout(stateRefreshTimerRef.current);
      stateRefreshTimerRef.current = null;
    }

    await leaveReq;
    try {
      wsRef.current?.close();
    } catch {
      // ignore
    }
    wsRef.current = null;
    navigate(firebaseUser ? '/dashboard' : '/');
  };

  const handleEndSessionForAll = async () => {
    if (!session) return;
    setEndingSession(true);
    try {
      const resp = await authFetch(`/api/orgs/${session.organizationId}/sessions/${session.id}/close`, {
        method: 'POST',
      });
      if (resp.ok) {
        setConfirmEndModal(false);
        handleLeaveRoom();
      } else {
        const d = await resp.json().catch(() => ({}));
        showNotice(d.error || (isFa ? 'جلسه بسته نشد. دوباره امتحان کنید.' : 'Failed to close session.'));
      }
    } catch {
      showNotice(isFa ? 'ارتباط با سرور قطع شد. اینترنت را بررسی کنید.' : 'Network error ending session.');
    } finally {
      setEndingSession(false);
    }
  };

  const isHostOrMod = me?.role === 'host' || me?.role === 'moderator';
  const isPresenter = Boolean(me?.role === 'host' || (me?.role === 'moderator' && pdfViewMode === 'follow'));

  const handleChangePdfViewMode = useCallback(
    (mode: DocumentViewMode) => {
      if (me?.role === 'host') return;
      if (mode === 'independent') {
        if (pdfViewMode !== 'independent') {
          setLocalPdfView({
            pageIndex: presenterView.pageIndex,
            zoom: presenterView.zoom,
            fitMode: presenterView.fitMode,
            viewportX: presenterView.viewportX,
            viewportY: presenterView.viewportY,
          });
        }
        setPdfViewMode('independent');
      } else {
        setPdfViewMode('follow');
      }
    },
    [me?.role, pdfViewMode, presenterView],
  );

  const handleReturnToPresenter = useCallback(() => {
    setPdfViewMode('follow');
  }, []);

  const handleUpdatePresenterView = useCallback(
    (next: LocalPdfViewState, immediate = true) => {
      const assetId = activePresentationAsset?.id;
      if (!isPresenter || !assetId || session?.activeDocumentAssetId !== assetId) return;
      const fullNext: PresenterDocumentView = {
        assetId,
        pageIndex: next.pageIndex,
        zoom: next.zoom,
        fitMode: next.fitMode,
        viewportX: next.viewportX,
        viewportY: next.viewportY,
        updatedAt: new Date().toISOString(),
      };
      const pageChanged = fullNext.pageIndex !== presenterView.pageIndex;
      setPresenterView(fullNext);
      setSession((prev) =>
        prev && prev.activeDocumentAssetId === assetId
          ? { ...prev, activeDocumentPage: fullNext.pageIndex, activeDocumentView: fullNext }
          : prev,
      );

      const dispatchView = (payload: PresenterDocumentView, forcePageEvent: boolean) => {
        lastPresenterEmitAtRef.current = performance.now();
        if (forcePageEvent) {
          emitWs('presentation:page', {
            assetId,
            pageIndex: payload.pageIndex,
            zoom: payload.zoom,
            fitMode: payload.fitMode,
            viewportX: payload.viewportX,
            viewportY: payload.viewportY,
          });
        } else {
          emitWs('presentation:view', {
            assetId,
            pageIndex: payload.pageIndex,
            zoom: payload.zoom,
            fitMode: payload.fitMode,
            viewportX: payload.viewportX,
            viewportY: payload.viewportY,
          });
        }
      };

      if (immediate || pageChanged) {
        if (presenterViewEmitTimerRef.current) {
          window.clearTimeout(presenterViewEmitTimerRef.current);
          presenterViewEmitTimerRef.current = null;
        }
        pendingPresenterViewRef.current = null;
        dispatchView(fullNext, pageChanged);
        return;
      }

      // Throttle + trailing debounce continuous scroll/zoom pans (~90ms)
      pendingPresenterViewRef.current = fullNext;
      const elapsed = performance.now() - lastPresenterEmitAtRef.current;
      if (elapsed >= 90 && presenterViewEmitTimerRef.current === null) {
        pendingPresenterViewRef.current = null;
        dispatchView(fullNext, false);
        return;
      }
      if (presenterViewEmitTimerRef.current === null) {
        presenterViewEmitTimerRef.current = window.setTimeout(() => {
          presenterViewEmitTimerRef.current = null;
          const queued = pendingPresenterViewRef.current;
          pendingPresenterViewRef.current = null;
          if (queued) dispatchView(queued, false);
        }, 90);
      }
    },
    [isPresenter, activePresentationAsset?.id, session?.activeDocumentAssetId, presenterView.pageIndex],
  );

  const handleModerate = async (action: string, participantId?: string, extra?: Record<string, unknown>) => {
    const resp = await roomFetch(`/api/rooms/${sessionId}/moderate`, {
      method: 'POST',
      body: JSON.stringify({ action, participantId, ...extra }),
    });
    if (!resp.ok) {
      const d = await resp.json().catch(() => ({}));
      showNotice(d.error || (isFa ? 'این عملیات انجام نشد.' : 'Moderation action failed.'));
      return;
    }
    void loadRoomState();
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawText = chatInput.trim();
    if (!rawText) return;
    if (wsRef.current?.readyState !== WebSocket.OPEN) {
      showNotice(isFa ? 'اتصال قطع است؛ پیام ارسال نشد.' : 'Reconnecting — message not sent.');
      return;
    }
    let bodyToSend = rawText;
    if (e2eeKeyRef.current) {
      try {
        bodyToSend = await encryptRoomText(e2eeKeyRef.current, rawText);
      } catch {
        showNotice(isFa ? 'خطا در رمزنگاری پیام.' : 'Encryption error.');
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
      showNotice(d.error || (isFa ? 'سؤال ارسال نشد.' : 'Unable to submit question.'));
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
      setPollFormError(isFa ? 'سؤال و حداقل دو گزینه وارد کنید.' : 'Enter a question and at least 2 options.');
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
      showNotice(d.error || (isFa ? 'رأی ثبت نشد.' : 'Unable to submit vote.'));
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
      setFileError(
        isFa
          ? `این فایل‌ها قابل آپلود نیستند (فرمت نامعتبر یا بیش از ۲۵ مگابایت): ${invalid.map((file) => file.name).join('، ')}`
          : `These files are unsupported, empty, or larger than 25 MB: ${invalid.map((file) => file.name).join(', ')}`,
      );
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
        showNotice(isFa ? 'اتصال کلاس برقرار نیست؛ دوباره تلاش کنید.' : 'Class connection is not ready. Please retry.');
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
      showNotice(isFa ? 'حداقل یک نام برای گروه‌ها بنویسید.' : 'Enter at least one breakout room name.');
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
        fd.append('durationSeconds', String(Math.max(1, Math.round((Date.now() - recordingStartTimeRef.current) / 1000))));
        if (blob && blob.size > 0) {
          const uploadExt = mimeUsed.includes('mp4') ? 'mp4' : 'webm';
          fd.append('media', blob, `session-${sessionId}.${uploadExt}`);
        }

        const resp = await roomFetch(`/api/rooms/${sessionId}/recording/stop`, { method: 'POST', body: fd });
        const d = await resp.json().catch(() => ({}));
        if (resp.ok && d.recording?.status === 'ready') {
          setRecordingMsg(isFa ? 'ضبط شد و فایل MP4 در داشبورد ذخیره شد.' : 'MP4 recording saved to dashboard library.');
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
            ? 'برای ضبط صدا، دسترسی میکروفون لازم است.'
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

  const joinedParticipants = useMemo(() => participants.filter((p) => p.status === 'joined'), [participants]);
  const waitingParticipants = useMemo(() => participants.filter((p) => p.status === 'waiting'), [participants]);
  const raisedHands = useMemo(() => joinedParticipants.filter((p) => p.handRaised), [joinedParticipants]);
  const myBreakoutForMemo = breakouts.find((b) => b.id === me?.breakoutRoomId);
  const stageCapParticipants = useMemo(
    () =>
      myBreakoutForMemo
        ? joinedParticipants.filter((p) => p.breakoutRoomId === myBreakoutForMemo.id)
        : joinedParticipants.filter((p) => !p.breakoutRoomId),
    [joinedParticipants, myBreakoutForMemo],
  );
  const orderedSpeakerParticipants = useMemo(() => {
    if (stageCapParticipants.length <= 1) return stageCapParticipants;
    const activeSpeaker =
      (speakingKey ? stageCapParticipants.find((p) => p.participantKey === speakingKey) : undefined) ||
      stageCapParticipants.find((p) => p.role === 'host') ||
      stageCapParticipants[0];
    return [activeSpeaker, ...stageCapParticipants.filter((p) => p.id !== activeSpeaker.id)];
  }, [stageCapParticipants, speakingKey]);

  // Early Lobby / Error Gates
  if (infoLoading) {
    return <RoomLoadingScreen locale={locale} />;
  }

  if (infoError || !roomInfo || roomInfo.status !== 'active' || roomInfo.orgDisabled) {
    return (
      <RoomUnavailableScreen
        locale={locale}
        infoError={infoError}
        roomStatus={roomInfo?.status}
        onBack={() => navigate(firebaseUser ? '/dashboard' : '/')}
        backLabel={isFa ? 'بازگشت' : 'Go Back'}
      />
    );
  }

  if (kickedMessage) {
    return (
      <RoomKickedScreen
        locale={locale}
        message={kickedMessage}
        onBack={() => navigate(firebaseUser ? '/dashboard' : '/')}
        backLabel={firebaseUser ? t.dashboard : t.navHome}
      />
    );
  }

  if (!roomToken) {
    const needsAuthFirst = (!firebaseUser || isGuest) && (roomInfo.joinPolicy === 'authenticated' || !roomInfo.guestEnabled);
    return (
      <PreJoinLobby
        locale={locale}
        theme={theme}
        onToggleLocale={() => setLocale(locale === 'fa' ? 'en' : 'fa')}
        onToggleTheme={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
        onNavigateHome={() => navigate('/')}
        onOpenAuth={onOpenAuth}
        onOpenWebinars={(id) => navigate(`/webinars?event=${id}`)}
        roomInfo={roomInfo}
        sessionId={sessionId}
        needsAuthFirst={needsAuthFirst}
        displayName={displayName}
        setDisplayName={setDisplayName}
        passcode={passcode}
        setPasscode={setPasscode}
        ticketCodeInput={ticketCodeInput}
        setTicketCodeInput={setTicketCodeInput}
        audioOnly={audioOnly}
        setAudioOnly={setAudioOnly}
        micEnabled={micEnabled}
        camEnabled={camEnabled}
        onTogglePreviewMic={() => {
          const next = !micEnabled;
          localStreamRef.current?.getAudioTracks().forEach((tr) => {
            tr.enabled = next;
          });
          setMicEnabled(next);
        }}
        onTogglePreviewCam={() => {
          if (audioOnly) setAudioOnly(false);
          const next = audioOnly ? true : !camEnabled;
          if (!next) {
            if (localStreamRef.current) {
              for (const tr of localStreamRef.current.getVideoTracks()) {
                try {
                  tr.stop();
                } catch {
                  // ignore
                }
                try {
                  localStreamRef.current.removeTrack(tr);
                } catch {
                  // ignore
                }
              }
            }
            if (previewVideoRef.current) {
              previewVideoRef.current.srcObject = null;
            }
            setCamEnabled(false);
            return;
          }

          setCamEnabled(true);
          const hasLive = localStreamRef.current?.getVideoTracks().some((t) => t.readyState === 'live');
          if (hasLive) {
            localStreamRef.current?.getVideoTracks().forEach((tr) => {
              tr.enabled = true;
            });
            if (previewVideoRef.current && localStreamRef.current) {
              previewVideoRef.current.srcObject = localStreamRef.current;
            }
            return;
          }
          if (navigator.mediaDevices?.getUserMedia) {
            void navigator.mediaDevices
              .getUserMedia({ video: cameraConstraintsForDevice(selectedCamId) })
              .then((camStream) => {
                const vTrack = camStream.getVideoTracks()[0];
                if (!vTrack) return;
                if (!localStreamRef.current) localStreamRef.current = new MediaStream();
                localStreamRef.current.addTrack(vTrack);
                if (previewVideoRef.current) {
                  previewVideoRef.current.srcObject = localStreamRef.current;
                }
              })
              .catch(() => {});
          }
        }}
        previewVideoRef={previewVideoRef}
        localStreamRef={localStreamRef}
        deviceWarning={deviceWarning}
        micLevel={micLevel}
        audioInputs={audioInputs}
        videoInputs={videoInputs}
        audioOutputs={audioOutputs}
        selectedMicId={selectedMicId}
        setSelectedMicId={setSelectedMicId}
        selectedCamId={selectedCamId}
        setSelectedCamId={setSelectedCamId}
        selectedSpeakerId={selectedSpeakerId}
        setSelectedSpeakerId={setSelectedSpeakerId}
        joinError={joinError}
        joining={joining}
        onJoinSubmit={handleJoinRoom}
      />
    );
  }

  if (waitingInLobby) {
    return <RoomWaitingLobby locale={locale} session={session} onLeave={() => void handleLeaveRoom()} />;
  }

  const canDrawWhiteboard = Boolean(isHostOrMod || me?.canDrawWhiteboard);
  const myBreakout = myBreakoutForMemo;
  stageContextRef.current = { stageTab, tileCount: stageCapParticipants.length };

  const isMobileViewport = workspaceWidthPx < 768;
  const isTabletViewport = workspaceWidthPx >= 768 && workspaceWidthPx < 1024;
  const isTabletLandscape = isTabletViewport && workspaceWidthPx > workspaceHeightPx;

  const gridCounts = computeAdaptiveGrid(
    cameraBoxSize.width,
    cameraBoxSize.height,
    Math.max(1, stageCapParticipants.length),
  );
  const compactTile = stageCapParticipants.length > 6;
  const speakerStripCount = Math.max(1, stageCapParticipants.length - 1);
  const speakerStripRows = speakerStripCount > 8 ? Math.ceil(speakerStripCount / 8) : 1;
  const speakerStripCols = Math.ceil(speakerStripCount / speakerStripRows);

  const showParticipantStripOnStage =
    !stageFullscreen &&
    stageTab !== 'video' &&
    !personalLayout.hiddenZones.strip &&
    stageCapParticipants.length > 0;
  const stripBesideStage = showParticipantStripOnStage && personalLayout.stripPlacement === 'side' && !isMobileViewport;
  const sidePanelVisible = Boolean(sidePanel) && !(workspaceWidthPx >= 768 && personalLayout.hiddenZones.panel);
  const clampedWorkspace = clampWorkspaceWidths(
    workspaceWidthPx,
    personalLayout.sidePanelWidthPx,
    personalLayout.stripSizePx,
    sidePanelVisible,
    stripBesideStage,
  );

  const zoneOrderMap: Record<'stage' | 'strip' | 'panel', number> = {
    stage: personalLayout.zoneOrder.indexOf('stage') + 1,
    strip: personalLayout.zoneOrder.indexOf('strip') + 1,
    panel: personalLayout.zoneOrder.indexOf('panel') + 1,
  };

  const handleStartResizeSidePanel = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const initialW = clampedWorkspace.panelWidth;
    const isRtl = document.documentElement.dir === 'rtl';
    const sideOrder = zoneOrderMap.panel;
    const stageOrder = zoneOrderMap.stage;
    const onLeftVisually = isRtl ? sideOrder > stageOrder : sideOrder < stageOrder;
    const sign = onLeftVisually ? 1 : -1;

    const onMove = (ev: PointerEvent) => {
      const next = Math.max(280, Math.min(520, initialW + (ev.clientX - startX) * sign));
      updatePersonalLayout((prev) => ({ ...prev, sidePanelWidthPx: Math.round(next) }));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleStartResizeStrip = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const initialSize = personalLayout.stripPlacement === 'side' ? clampedWorkspace.stripSideWidth : personalLayout.stripSizePx;
    const isRtl = document.documentElement.dir === 'rtl';
    const stripOrder = zoneOrderMap.strip;
    const stageOrder = zoneOrderMap.stage;
    const onLeftVisually = isRtl ? stripOrder > stageOrder : stripOrder < stageOrder;
    const signX = onLeftVisually ? 1 : -1;

    const onMove = (ev: PointerEvent) => {
      const next =
        personalLayout.stripPlacement === 'side'
          ? Math.max(128, Math.min(320, initialSize + (ev.clientX - startX) * signX))
          : Math.max(128, Math.min(240, initialSize - (ev.clientY - startY)));
      updatePersonalLayout((prev) => ({ ...prev, stripSizePx: Math.round(next) }));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const renderTile = (p: RoomParticipant, compact = false, showExpand = false) => {
    const isMe = p.id === me?.id;
    const remoteStream = remoteStreams[p.participantKey];

    return (
      <ParticipantTile
        key={p.id}
        participant={p}
        isMe={isMe}
        isSpeaking={speakingKey === p.participantKey}
        compact={compact}
        locale={locale}
        micEnabled={micEnabled}
        camEnabled={camEnabled}
        audioOnly={audioOnly}
        localStream={localStreamRef.current}
        remoteStream={remoteStream}
        watermarkName={session?.watermarkEnabled ? (me?.displayName ?? undefined) : undefined}
        diagnosticsActive={showDiagnostics && canViewDiagnostics}
        localVideoRef={localVideoRef}
        onVideoTelemetry={handleVideoTelemetryUpdate}
        showExpandToggle={showExpand}
        isExpanded={stageFullscreen}
        onToggleExpand={showExpand ? () => setStageFullscreen((v) => !v) : undefined}
      />
    );
  };

  return (
    <div className="vorn-meeting-shell relative h-[100dvh] max-h-[100dvh] flex flex-col overflow-hidden">
      {/* Minimal Calm Room Top Bar (hidden when stage fullscreen is active) */}
      {!stageFullscreen && (
        <RoomTopBar
          locale={locale}
          theme={theme}
          onToggleLocale={() => setLocale(locale === 'fa' ? 'en' : 'fa')}
          onToggleTheme={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          session={session}
          sessionId={sessionId}
          orgMeta={orgMeta}
          roomInfo={roomInfo}
          isHost={me?.role === 'host'}
          joinedCount={joinedParticipants.length}
          activeRecording={activeRecording}
          copiedInvite={copiedInvite}
          onCopyInvite={() => {
            navigator.clipboard.writeText(`${window.location.origin}/room/${sessionId}`);
            setCopiedInvite(true);
            setTimeout(() => setCopiedInvite(false), 1800);
          }}
          e2eeKey={e2eeKey}
          onOpenSecurity={() => setSecurityModalOpen(true)}
          canViewDiagnostics={canViewDiagnostics}
          wsStatus={wsStatus}
          showDiagnostics={showDiagnostics}
          onToggleDiagnostics={() => {
            const next = !showDiagnostics;
            if (next) void getRtcEngine().collectDiagnostics();
            setShowDiagnostics(next);
          }}
          onOpenDeviceSettings={() => setShowDeviceSettings(true)}
          onOpenParticipants={() => setSidePanel((cur) => (cur === 'participants' ? null : 'participants'))}
          customizeLayoutOpen={customizeLayoutMode}
          onToggleCustomizeLayout={() => setCustomizeLayoutMode((v) => !v)}
          onOpenLayoutModal={() => setLayoutEditorOpen(true)}
          stageFullscreen={stageFullscreen}
          onToggleStageFullscreen={() => setStageFullscreen((v) => !v)}
          onSwitchHybridMode={(mode) => void handleModerate('switch_mode', undefined, { mode })}
          onRequestEndSession={() => setConfirmEndModal(true)}
          stageTab={stageTab}
          onSelectStageTab={setStageTab}
          activeFilePreview={activeFilePreview}
          activePresentationAsset={activePresentationAsset}
        />
      )}

      {/* Quiet Customize-Layout Bar (shown only when Customize Mode is toggled on) */}
      {customizeLayoutMode && (
        <div className="relative z-20 px-4 py-1.5 bg-[var(--meeting-surface-elevated)] border-b border-[var(--meeting-border-strong)] text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[var(--meeting-text)]">
            <Sliders className="w-3.5 h-3.5 text-[var(--vornroom-primary)]" />
            <span className="font-medium">
              {isFa
                ? 'حالت تنظیم چیدمان شخصی فعال است (تغییرات فقط برای شما ذخیره می‌شود)'
                : 'Personal Layout Mode (local to your view only)'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              variant="secondary"
              size="xs"
              onClick={() =>
                updatePersonalLayout((prev) => ({
                  ...prev,
                  stripPlacement: prev.stripPlacement === 'side' ? 'bottom' : 'side',
                }))
              }
            >
              {personalLayout.stripPlacement === 'side'
                ? isFa
                  ? 'نوار افراد به پایین'
                  : 'Move Strip Bottom'
                : isFa
                  ? 'نوار افراد به کنار'
                  : 'Move Strip Side'}
            </Button>
            <Button
              variant="secondary"
              size="xs"
              onClick={() =>
                updatePersonalLayout((prev) => ({
                  ...prev,
                  hiddenZones: { ...prev.hiddenZones, strip: !prev.hiddenZones.strip },
                }))
              }
            >
              {!personalLayout.hiddenZones.strip
                ? isFa
                  ? 'مخفی کردن نوار افراد'
                  : 'Hide Strip'
                : isFa
                  ? 'نمایش نوار افراد'
                  : 'Show Strip'}
            </Button>
            <Button
              variant="secondary"
              size="xs"
              onClick={() =>
                updatePersonalLayout((prev) => ({
                  ...prev,
                  zoneOrder: [...prev.zoneOrder].reverse(),
                }))
              }
            >
              {isFa ? 'جابجایی چپ/راست' : 'Swap Sides'}
            </Button>
            <Button variant="secondary" size="xs" onClick={() => setLayoutEditorOpen(true)}>
              {isFa ? 'پیش‌تنظیم‌ها…' : 'Presets…'}
            </Button>
            <Button variant="primary" size="xs" onClick={() => setCustomizeLayoutMode(false)}>
              {isFa ? 'تأیید' : 'Done'}
            </Button>
          </div>
        </div>
      )}

      {/* Room Status / Breakout / Notice Banner */}
      {(activeRecording || session?.aiConsentEnabled || myBreakout || breakoutBanner || roomNotice) && (
        <div className="relative z-10 px-4 py-1.5 bg-[var(--meeting-surface)]/80 border-b border-[var(--meeting-border)] text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3">
            {activeRecording && (
              <span className="text-rose-400 font-semibold">
                {isFa ? 'جلسه در حال ضبط است' : 'Session recording active.'}
              </span>
            )}
            {session?.aiConsentEnabled && (
              <span className="text-[var(--vornroom-primary)] font-medium">{t.privacyConsentNote}</span>
            )}
            {myBreakout && (
              <span className="font-semibold text-fuchsia-200">
                {isFa ? `گروه «${myBreakout.name}»` : `Breakout Room: ${myBreakout.name}`}
              </span>
            )}
            {breakoutBanner && (
              <span className="font-semibold text-amber-300">
                {isFa ? 'پیام مدرس:' : 'Broadcast:'} {breakoutBanner}
              </span>
            )}
            {roomNotice && (
              <span className="inline-flex items-center gap-1.5 text-[var(--meeting-text)] font-medium">
                <span>{roomNotice}</span>
                <button type="button" onClick={() => setRoomNotice('')} className="cursor-pointer opacity-70 hover:opacity-100">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
          </div>
          {myBreakout && (
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="xs"
                onClick={async () => {
                  const r = await roomFetch(`/api/rooms/${sessionId}/breakouts/help`, {
                    method: 'POST',
                    body: JSON.stringify({ breakoutRoomId: myBreakout.id }),
                  });
                  if (r.ok) showNotice(isFa ? 'درخواست کمک برای مدرس ارسال شد.' : 'Help request sent to host.');
                }}
              >
                {isFa ? 'درخواست کمک' : 'Request Help'}
              </Button>
              <Button
                variant="primary"
                size="xs"
                onClick={async () => {
                  const r = await roomFetch(`/api/rooms/${sessionId}/breakouts/assign`, {
                    method: 'POST',
                    body: JSON.stringify({ participantId: me?.id, breakoutRoomId: null }),
                  });
                  if (r.ok) void loadRoomState();
                  else showNotice(isFa ? 'بازگشت به اتاق اصلی انجام نشد.' : 'Unable to return to main room.');
                }}
              >
                {isFa ? 'برگشت به اتاق اصلی' : 'Return to Main'}
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Main Adaptive Workspace: Stage + Optional Participant Strip + Contextual Side Panel */}
      <div ref={workspaceRowRef} className="relative z-10 flex-1 min-h-0 flex flex-row overflow-hidden">
        <div
          style={{ order: zoneOrderMap.stage * 10 }}
          className={`flex-1 min-w-0 flex overflow-hidden ${
            showParticipantStripOnStage && personalLayout.stripPlacement === 'bottom' ? 'flex-col' : 'flex-row'
          }`}
        >
          <section className="flex-1 min-w-0 min-h-0 flex flex-col p-2 sm:p-3 gap-2 overflow-hidden">
            {/* Compact Mobile Stage Switcher (only shown when board/file exist or on video switcher) */}
            {!stageFullscreen && (session?.enabledTools?.['whiteboard'] !== false || activeFilePreview || activePresentationAsset) && (
              <div className="flex items-center justify-between gap-2 shrink-0 md:hidden">
                <div className="inline-flex items-center gap-1 p-0.5 rounded-[11px] bg-[var(--meeting-surface)] border border-[var(--meeting-border)] overflow-x-auto max-w-full fv-palette-scroll-hide">
                  <button
                    type="button"
                    onClick={() => setStageTab('video')}
                    aria-pressed={stageTab === 'video'}
                    className={`min-h-[38px] px-2.5 rounded-[9px] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                      stageTab === 'video' ? 'bg-[var(--vornroom-plum)] text-white' : 'text-[var(--meeting-muted)]'
                    }`}
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                    <span>{isFa ? 'ویدیو' : 'Stage'}</span>
                  </button>
                  {session?.enabledTools?.['whiteboard'] !== false && (
                    <button
                      type="button"
                      onClick={() => setStageTab('whiteboard')}
                      aria-pressed={stageTab === 'whiteboard'}
                      className={`min-h-[38px] px-2.5 rounded-[9px] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                        stageTab === 'whiteboard' ? 'bg-[var(--vornroom-plum)] text-white' : 'text-[var(--meeting-muted)]'
                      }`}
                    >
                      <PenTool className="w-3.5 h-3.5" />
                      <span>{isFa ? 'تخته' : 'Board'}</span>
                    </button>
                  )}
                  {(activeFilePreview || activePresentationAsset) && (
                    <button
                      type="button"
                      onClick={() => setStageTab('file')}
                      aria-pressed={stageTab === 'file'}
                      className={`min-h-[38px] px-2.5 rounded-[9px] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                        stageTab === 'file' ? 'bg-[var(--vornroom-plum)] text-white' : 'text-[var(--meeting-muted)]'
                      }`}
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span className="truncate max-w-[105px]">
                        {activeFilePreview?.asset.filename || activePresentationAsset?.filename}
                      </span>
                    </button>
                  )}
                </div>
                {stageTab === 'video' && (
                  <Button variant="secondary" size="xs" className="min-h-[38px]" onClick={() => setLayoutMode(layoutMode === 'grid' ? 'speaker' : 'grid')}>
                    {layoutMode === 'grid' ? (isFa ? 'سخنران' : 'Speaker') : isFa ? 'شبکه‌ای' : 'Grid'}
                  </Button>
                )}
              </div>
            )}

            {stageFullscreen && (
              <div className="flex items-center justify-between gap-2 shrink-0">
                <span className="text-xs font-medium text-[var(--meeting-muted)] truncate">{session?.title}</span>
                <button
                  type="button"
                  onClick={() => setStageFullscreen(false)}
                  aria-label={isFa ? 'خروج از تمام‌صفحه' : 'Exit fullscreen stage'}
                  className="min-h-[40px] px-3 rounded-[10px] bg-[var(--meeting-surface-elevated)] border border-[var(--meeting-border-strong)] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>{isFa ? 'خروج از تمام‌صفحه' : 'Exit Full Stage'}</span>
                </button>
              </div>
            )}

            {!stageFullscreen && stageTab === 'video' && (
              <div className="hidden md:flex items-center justify-end gap-2 shrink-0">
                <Button variant="secondary" size="xs" onClick={() => setLayoutMode(layoutMode === 'grid' ? 'speaker' : 'grid')}>
                  {layoutMode === 'grid' ? (isFa ? 'نمای سخنران' : 'Speaker View') : isFa ? 'نمای شبکه‌ای' : 'Grid View'}
                </Button>
                <Button
                  variant="secondary"
                  size="xs"
                  iconOnly
                  aria-label={isFa ? 'بزرگ‌نمایی صحنه' : 'Expand stage'}
                  onClick={() => setStageFullscreen(true)}
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            )}

            {/* Stage Content */}
            <div className="relative flex-1 min-h-0 overflow-hidden">
              {stageTab === 'whiteboard' && (
                <Suspense fallback={<StageLoadingFallback label={isFa ? 'در حال بارگذاری تخته سفید…' : 'Loading whiteboard…'} />}>
                  <LazyWhiteboardCanvas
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
                </Suspense>
              )}

              {stageTab === 'file' && (activePresentationAsset || activeFilePreview) && (
                <Card padding="none" className="h-full flex flex-col overflow-hidden bg-[var(--meeting-surface)] border-[var(--meeting-border)]">
                  <div className="px-4 py-2 border-b border-[var(--meeting-border)] flex items-center justify-between text-xs gap-3 shrink-0">
                    <div className="min-w-0 flex items-center gap-2">
                      <FileText className="w-4 h-4 shrink-0 text-[var(--vornroom-primary)]" />
                      <span className="font-semibold truncate text-[var(--meeting-text)]">
                        {activeFilePreview?.asset.filename || activePresentationAsset?.filename}
                      </span>
                      {activePresentationAsset && !activeFilePreview && (
                        <StatusBadge tone="success">{isFa ? 'ارائه زنده' : 'Live presentation'}</StatusBadge>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {activeFilePreview && (
                        <Button variant="secondary" size="xs" onClick={() => setFitWidth(!fitWidth)}>
                          {fitWidth ? (isFa ? 'اندازه واقعی' : 'Actual Size') : isFa ? 'هم‌اندازه صفحه' : 'Fit Width'}
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="xs"
                        className="text-rose-400"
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
                        title={
                          activePresentationAsset && !activeFilePreview && !isHostOrMod
                            ? isFa
                              ? 'فقط مدرس می‌تواند ارائه را ببندد'
                              : 'Only the presenter can close the presentation'
                            : undefined
                        }
                      >
                        {isFa ? 'بستن' : 'Close'}
                      </Button>
                    </div>
                  </div>
                  <div className="flex-1 min-h-0 overflow-hidden bg-[var(--meeting-bg)] p-2 md:p-3">
                    {activeFilePreview ? (
                      activeFilePreview.asset.mimeType.startsWith('image/') ? (
                        <div className="w-full h-full overflow-auto flex items-center justify-center">
                          <img
                            src={activeFilePreview.url}
                            alt={activeFilePreview.asset.filename}
                            className={fitWidth ? 'max-w-full max-h-full object-contain' : 'max-w-none'}
                          />
                        </div>
                      ) : (
                        <iframe
                          title={activeFilePreview.asset.filename}
                          src={activeFilePreview.url}
                          className="w-full h-full min-h-[320px] rounded-[var(--vr-radius-md)] border-0 bg-white"
                        />
                      )
                    ) : activePresentationAsset ? (
                      presentationUrl ? (
                        <Suspense fallback={<StageLoadingFallback label={isFa ? 'در حال بارگذاری PDF…' : 'Loading PDF viewer…'} />}>
                          <LazyPdfPresentation
                            asset={activePresentationAsset}
                            url={presentationUrl}
                            locale={locale}
                            canDraw={canDrawWhiteboard}
                            isPresenter={isPresenter}
                            canSwitchViewMode={me?.role !== 'host'}
                            authorKey={me?.participantKey || ''}
                            presenterView={presenterView}
                            viewMode={pdfViewMode}
                            localView={localPdfView}
                            onChangeViewMode={handleChangePdfViewMode}
                            onReturnToPresenter={handleReturnToPresenter}
                            onUpdatePresenterView={handleUpdatePresenterView}
                            onUpdateLocalView={setLocalPdfView}
                            ops={wbOps}
                            remoteDrafts={remoteDrafts}
                            remoteLasers={remoteLasers}
                            onEmitOp={(op) =>
                              emitWs('wb:op', {
                                pageIndex: op.pageIndex,
                                objectId: op.objectId,
                                opType: op.opType,
                                data: op.payload,
                                documentAssetId: activePresentationAsset.id,
                              })
                            }
                            onEmitDraft={(pageIndex, objectId, shape) =>
                              emitWs('wb:draft', {
                                pageIndex,
                                objectId,
                                shape,
                                documentAssetId: activePresentationAsset.id,
                              })
                            }
                            onEmitLaser={(pageIndex, x, y, active) =>
                              emitWs('wb:laser', {
                                pageIndex,
                                x,
                                y,
                                active,
                                documentAssetId: activePresentationAsset.id,
                              })
                            }
                            isFullscreen={stageFullscreen}
                            onToggleFullscreen={() => setStageFullscreen((v) => !v)}
                          />
                        </Suspense>
                      ) : (
                        <StageLoadingFallback
                          label={presentationUrlError || (isFa ? 'در حال بارگذاری سند برای همه…' : 'Loading the shared presentation…')}
                        />
                      )
                    ) : null}
                  </div>
                </Card>
              )}

              {stageTab === 'video' && (
                <div className={`h-full min-h-0 flex gap-2 overflow-hidden ${screenSharing ? 'flex-col lg:flex-row' : 'flex-col'}`}>
                  {screenSharing && (
                    <div className="relative flex-[2.2] min-h-0 min-w-0 rounded-[16px] overflow-hidden bg-[var(--meeting-surface-card)] border border-white/15 flex items-center justify-center">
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
                      <div className="absolute top-3 start-3 px-2.5 py-1 rounded-[9px] bg-[var(--vornroom-plum)] text-white text-xs font-semibold">
                        {isFa ? 'در حال اشتراک صفحه' : 'Sharing screen'}
                      </div>
                    </div>
                  )}

                  {isMobileViewport && layoutMode === 'speaker' && orderedSpeakerParticipants.length > 0 ? (
                    <div ref={cameraGridHostRef} className="flex-1 min-h-0 min-w-0 flex flex-col gap-2 overflow-hidden">
                      <div className="flex-1 min-h-0 min-w-0">
                        {renderTile(orderedSpeakerParticipants[0], false, true)}
                      </div>
                      {!stageFullscreen && orderedSpeakerParticipants.length > 1 && (
                        orderedSpeakerParticipants.length <= 3 ? (
                          <div
                            className={`h-[126px] xs:h-[138px] shrink-0 grid gap-2 overflow-hidden ${
                              orderedSpeakerParticipants.length === 2 ? 'grid-cols-1' : 'grid-cols-2'
                            }`}
                          >
                            {orderedSpeakerParticipants.slice(1).map((p) => renderTile(p, true))}
                          </div>
                        ) : (
                          <div className="h-[122px] shrink-0 flex gap-2 overflow-x-auto snap-x fv-palette-scroll-hide">
                            {orderedSpeakerParticipants.slice(1).map((p) => (
                              <div key={p.id} className="w-[44%] min-w-[138px] h-full shrink-0 snap-start">
                                {renderTile(p, true)}
                              </div>
                            ))}
                          </div>
                        )
                      )}
                    </div>
                  ) : isTabletLandscape && layoutMode === 'speaker' && orderedSpeakerParticipants.length > 1 ? (
                    <div
                      ref={cameraGridHostRef}
                      className="flex-1 min-h-0 min-w-0 grid gap-2.5 overflow-hidden"
                      style={{
                        gridTemplateColumns: stageFullscreen ? '1fr' : 'minmax(0, 1fr) 232px',
                        gridTemplateRows: '1fr',
                      }}
                    >
                      <div className="min-h-0 min-w-0 h-full">
                        {renderTile(orderedSpeakerParticipants[0], false, true)}
                      </div>
                      {!stageFullscreen && (
                        <div className="min-h-0 min-w-0 flex flex-col gap-2.5 overflow-y-auto fv-palette-scroll-hide">
                          {orderedSpeakerParticipants.slice(1).map((p) => (
                            <div key={p.id} className="h-36 shrink-0">
                              {renderTile(p, true)}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div
                      ref={cameraGridHostRef}
                      className="flex-1 min-h-0 min-w-0 overflow-hidden grid gap-2"
                      style={
                        layoutMode === 'speaker' && orderedSpeakerParticipants.length > 1 && !stageFullscreen
                          ? {
                              gridTemplateColumns: '1fr',
                              gridTemplateRows: 'minmax(0, 3fr) minmax(0, 1fr)',
                            }
                          : stageFullscreen && layoutMode === 'speaker' && orderedSpeakerParticipants.length > 0
                            ? {
                                gridTemplateColumns: '1fr',
                                gridTemplateRows: '1fr',
                              }
                            : {
                                gridTemplateColumns: `repeat(${gridCounts.cols}, minmax(0, 1fr))`,
                                gridTemplateRows: `repeat(${gridCounts.rows}, minmax(0, 1fr))`,
                              }
                      }
                    >
                      {stageFullscreen && layoutMode === 'speaker' && orderedSpeakerParticipants.length > 0 ? (
                        renderTile(orderedSpeakerParticipants[0], false, true)
                      ) : layoutMode === 'speaker' && orderedSpeakerParticipants.length > 1 ? (
                        <>
                          {renderTile(orderedSpeakerParticipants[0], false, true)}
                          <div
                            className="min-h-0 min-w-0 grid gap-2 overflow-hidden"
                            style={{
                              gridTemplateColumns: `repeat(${speakerStripCols}, minmax(0, 1fr))`,
                              gridTemplateRows: `repeat(${speakerStripRows}, minmax(0, 1fr))`,
                            }}
                          >
                            {orderedSpeakerParticipants.slice(1).map((p) => renderTile(p, true))}
                          </div>
                        </>
                      ) : (
                        stageCapParticipants.map((p) => renderTile(p, compactTile))
                      )}
                    </div>
                  )}

                  {/* Mobile quick chevron toggle between Spotlight & Grid matching showcase */}
                  {isMobileViewport && !stageFullscreen && orderedSpeakerParticipants.length > 1 && (
                    <div className="flex justify-center shrink-0 pt-0.5">
                      <button
                        type="button"
                        onClick={() => setLayoutMode(layoutMode === 'grid' ? 'speaker' : 'grid')}
                        aria-label={layoutMode === 'grid' ? (isFa ? 'نمای سخنران' : 'Switch to speaker view') : isFa ? 'نمای شبکه‌ای' : 'Expand grid view'}
                        className="h-7 px-5 rounded-full bg-[var(--meeting-surface-elevated)]/90 border border-[var(--meeting-border)] text-[var(--meeting-muted)] hover:text-white inline-flex items-center justify-center cursor-pointer"
                      >
                        {layoutMode === 'grid' ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* Mobile Participant Horizontal Snap Strip below Whiteboard / PDF */}
          {showParticipantStripOnStage && isMobileViewport && (
            <div className="md:hidden flex flex-row border-t w-full items-stretch shrink-0 border-[var(--meeting-border)] bg-[var(--meeting-surface)]/85 px-2 py-1.5 gap-2 overflow-x-auto snap-x fv-palette-scroll-hide h-[106px]">
              {stageCapParticipants.slice(0, 6).map((p) => (
                <div key={p.id} className="w-36 h-full shrink-0 snap-start">
                  {renderTile(p, true)}
                </div>
              ))}
            </div>
          )}

          {/* Participant Strip Below Whiteboard / PDF Stage on Tablet/Desktop */}
          {showParticipantStripOnStage && !isMobileViewport && personalLayout.stripPlacement === 'bottom' && (
            <>
              {customizeLayoutMode && (
                <div
                  role="separator"
                  aria-label={isFa ? 'تغییر اندازه نوار شرکت‌کنندگان' : 'Resize participant strip'}
                  onPointerDown={handleStartResizeStrip}
                  className="hidden md:block vorn-resize-handle-row shrink-0"
                />
              )}
              <div
                className="hidden md:flex flex-row border-t w-full items-stretch shrink-0 border-[var(--meeting-border)] bg-[var(--meeting-surface)]/80 p-2 gap-2 overflow-auto fv-palette-scroll"
                style={{ height: `${Math.max(128, Math.min(220, personalLayout.stripSizePx))}px` }}
              >
                {stageCapParticipants.slice(0, 6).map((p) => (
                  <div key={p.id} className="w-44 h-full shrink-0">
                    {renderTile(p, true)}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Participant Strip Beside Stage (Independently Orderable in Local Workspace — Tablet Landscape & Desktop) */}
        {stripBesideStage && (
          <>
            {customizeLayoutMode && (
              <div
                role="separator"
                style={{ order: zoneOrderMap.strip * 10 + (zoneOrderMap.strip < zoneOrderMap.stage ? 1 : -1) }}
                aria-label={isFa ? 'تغییر اندازه نوار شرکت‌کنندگان' : 'Resize participant strip'}
                onPointerDown={handleStartResizeStrip}
                className="hidden md:block vorn-resize-handle shrink-0"
              />
            )}
            <div
              style={{
                order: zoneOrderMap.strip * 10,
                width: `${clampedWorkspace.stripSideWidth}px`,
              }}
              className="hidden md:flex flex-col shrink-0 border-x border-[var(--meeting-border)] bg-[var(--meeting-surface)]/80 p-2 gap-2 overflow-auto fv-palette-scroll h-full"
            >
              {stageCapParticipants.slice(0, 6).map((p) => (
                <div key={p.id} className="h-36 w-full shrink-0">
                  {renderTile(p, true)}
                </div>
              ))}
            </div>
          </>
        )}

        {/* Desktop/Tablet Resize Divider for Side Panel when Customize Layout Mode is active */}
        {sidePanel && customizeLayoutMode && (
          <div
            role="separator"
            style={{ order: zoneOrderMap.panel * 10 + (zoneOrderMap.panel < zoneOrderMap.stage ? 1 : -1) }}
            aria-label={isFa ? 'تغییر اندازه پنل کناری' : 'Resize side panel'}
            onPointerDown={handleStartResizeSidePanel}
            className="hidden md:block vorn-resize-handle shrink-0"
          />
        )}

        {/* Contextual Side Panel (Responsive bottom-sheet on mobile, resizable on desktop) */}
        {sidePanel && (
          <RoomSidePanel
            sidePanel={sidePanel}
            onClose={() => setSidePanel(null)}
            locale={locale}
            isHostOrMod={isHostOrMod}
            me={me}
            session={session}
            sessionId={sessionId}
            joinedParticipants={joinedParticipants}
            waitingParticipants={waitingParticipants}
            raisedHands={raisedHands}
            onModerate={handleModerate}
            chatMsgs={chatMsgs}
            decryptedChatMap={decryptedChatMap}
            isEncryptedPayload={isEncryptedPayload}
            chatRecipientKey={chatRecipientKey}
            setChatRecipientKey={setChatRecipientKey}
            chatInput={chatInput}
            setChatInput={setChatInput}
            onSendChat={handleSendChat}
            onDeleteChat={(messageId) => emitWs('chat:delete', { messageId })}
            chatEndRef={chatEndRef}
            qaInput={qaInput}
            setQaInput={setQaInput}
            qaAnonymous={qaAnonymous}
            setQaAnonymous={setQaAnonymous}
            qaList={qaList}
            qaAnswerDrafts={qaAnswerDrafts}
            setQaAnswerDrafts={setQaAnswerDrafts}
            onSubmitQa={handleSubmitQa}
            onUpdateQa={handleUpdateQa}
            pollQuestion={pollQuestion}
            setPollQuestion={setPollQuestion}
            pollOptionsText={pollOptionsText}
            setPollOptionsText={setPollOptionsText}
            pollAllowMulti={pollAllowMulti}
            setPollAllowMulti={setPollAllowMulti}
            pollIsQuiz={pollIsQuiz}
            setPollIsQuiz={setPollIsQuiz}
            pollCorrectIdx={pollCorrectIdx}
            setPollCorrectIdx={setPollCorrectIdx}
            pollTimer={pollTimer}
            setPollTimer={setPollTimer}
            pollFormError={pollFormError}
            pollsList={pollsList}
            onCreatePoll={handleCreatePoll}
            onVotePoll={handleVotePoll}
            onClosePoll={async (pollId) => {
              await roomFetch(`/api/rooms/${sessionId}/polls/${pollId}/close`, { method: 'POST' });
              void loadRoomState();
            }}
            assets={assets}
            uploadVisibility={uploadVisibility}
            setUploadVisibility={setUploadVisibility}
            uploadAllowDownload={uploadAllowDownload}
            setUploadAllowDownload={setUploadAllowDownload}
            uploadingFiles={uploadingFiles}
            uploadProgress={uploadProgress}
            isDraggingFiles={isDraggingFiles}
            setIsDraggingFiles={setIsDraggingFiles}
            fileError={fileError}
            onUploadFiles={handleUploadFiles}
            onUploadFileInput={handleUploadFile}
            onOpenAsset={handleOpenAsset}
            onDownloadAsset={async (a) => {
              const r = await roomFetch(`/api/rooms/${sessionId}/files/${a.id}/signed-url`);
              const d = await r.json();
              if (d.url) {
                const link = document.createElement('a');
                link.href = d.url;
                link.download = a.filename;
                link.click();
              }
            }}
            breakouts={breakouts}
            breakoutNamesText={breakoutNamesText}
            setBreakoutNamesText={setBreakoutNamesText}
            breakoutAutoAssign={breakoutAutoAssign}
            setBreakoutAutoAssign={setBreakoutAutoAssign}
            broadcastText={broadcastText}
            setBroadcastText={setBroadcastText}
            onCreateBreakouts={handleCreateBreakouts}
            onVisitBreakout={async (breakoutId) => {
              await roomFetch(`/api/rooms/${sessionId}/breakouts/assign`, {
                method: 'POST',
                body: JSON.stringify({ participantId: me?.id, breakoutRoomId: breakoutId }),
              });
              void loadRoomState();
            }}
            onBroadcastBreakouts={async () => {
              if (!broadcastText.trim()) return;
              const r = await roomFetch(`/api/rooms/${sessionId}/breakouts/broadcast`, {
                method: 'POST',
                body: JSON.stringify({ message: broadcastText.trim() }),
              });
              if (!r.ok) {
                showNotice(isFa ? 'پیام ارسال نشد.' : 'Broadcast failed.');
                return;
              }
              setBroadcastText('');
            }}
            onCloseBreakouts={async () => {
              const r = await roomFetch(`/api/rooms/${sessionId}/breakouts/close`, { method: 'POST' });
              if (r.ok) void loadRoomState();
              else showNotice(isFa ? 'گروه‌ها بسته نشدند.' : 'Unable to close breakouts.');
            }}
            aiArtifacts={aiArtifacts}
            aiClipRecording={aiClipRecording}
            aiNotesOverride={aiNotesOverride}
            setAiNotesOverride={setAiNotesOverride}
            aiBusy={aiBusy}
            aiError={aiError}
            onToggleAiConsent={async (enabled) => {
              const r = await roomFetch(`/api/rooms/${sessionId}/ai/consent`, {
                method: 'POST',
                body: JSON.stringify({ enabled }),
              });
              if (r.ok) void loadRoomState();
              else showNotice(isFa ? 'وضعیت هوش مصنوعی تغییر نکرد.' : 'Unable to update AI consent.');
            }}
            onToggleAiAudioClip={handleToggleAiAudioClip}
            onUploadAudioForTranscribe={handleUploadAudioForTranscribe}
            onRunAiAnalysis={handleRunAiAnalysis}
            style={{
              order: zoneOrderMap.panel * 10,
              ...(workspaceWidthPx >= 768 ? { width: `${clampedWorkspace.panelWidth}px` } : {}),
            }}
          />
        )}
      </div>

      {/* Calm Minimal Bottom Control Dock */}
      <RoomControlBar
        locale={locale}
        session={session}
        isHostOrMod={isHostOrMod}
        micEnabled={micEnabled}
        camEnabled={camEnabled}
        audioOnly={audioOnly}
        screenSharing={screenSharing}
        handRaised={Boolean(me?.handRaised)}
        activeRecording={Boolean(activeRecording)}
        recordingBusy={recordingBusy}
        sidePanel={sidePanel}
        stageTab={stageTab}
        joinedCount={joinedParticipants.length}
        hasActivePresentation={Boolean(activeFilePreview || activePresentationAsset)}
        panelOrder={personalLayout.mobilePanelOrder}
        customizeLayoutOpen={customizeLayoutMode}
        onToggleMic={() => void toggleMic()}
        onToggleCam={() => void toggleCam()}
        onToggleScreenShare={() => void toggleScreenShare()}
        onToggleAudioOnly={() => void toggleAudioOnly()}
        onToggleHand={() => emitWs('hand:toggle', { raised: !me?.handRaised })}
        onSendReaction={(emoji) => emitWs('reaction:send', { emoji })}
        onToggleRecording={() => void handleToggleRecording()}
        onSelectSidePanel={setSidePanel}
        onSelectStageTab={setStageTab}
        onOpenLayoutSettings={() => setLayoutEditorOpen(true)}
        onOpenDeviceSettings={() => setShowDeviceSettings(true)}
        onLeaveRoom={() => void handleLeaveRoom()}
      />

      {/* Floating Reactions */}
      <div className="fixed bottom-20 end-3 sm:end-6 z-[95] flex flex-col gap-1.5 pointer-events-none">
        {reactions.map((r) => (
          <div
            key={r.id}
            className="vr-card-elevated vr-animate-modal px-3 py-2 text-xs font-semibold flex items-center gap-2"
          >
            <span className="text-lg leading-none">{r.emoji}</span>
            <span>{r.senderName}</span>
          </div>
        ))}
      </div>

      {/* Recording Status Toast */}
      {recordingMsg && (
        <div className="vr-card-elevated vr-animate-modal fixed bottom-20 start-4 z-[90] px-4 py-2.5 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[var(--vr-accent)] shrink-0" />
          <span>{recordingMsg}</span>
          <button type="button" onClick={() => setRecordingMsg('')} className="cursor-pointer text-[var(--vr-muted)] hover:text-[var(--vr-ink)]">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Session Security & AES-256-GCM E2EE Modal */}
      <Modal
        open={securityModalOpen}
        onClose={() => setSecurityModalOpen(false)}
        title={isFa ? 'امنیت و رمزنگاری جلسه' : 'Session Security & E2EE'}
        size="sm"
      >
        <div className="space-y-4">
          <div className="p-3.5 rounded-[var(--vr-radius-md)] vr-card-subtle space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--vr-muted)]">{isFa ? 'رمزنگاری ارتباط همتا:' : 'Media Transport:'}</span>
              <span className="font-mono-tabular font-semibold text-[var(--vr-success)]">DTLS-SRTP + TLS</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--vr-muted)]">{isFa ? 'فریم‌های رمزنگاری E2EE:' : 'Encoded Frame E2EE:'}</span>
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
            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--vr-border)]">
              <span className="text-[var(--vr-muted)]">{isFa ? 'کد تأیید امنیت (SAS):' : 'Verification Code (SAS):'}</span>
              <span dir="ltr" className="font-mono-tabular font-bold tracking-widest text-[var(--vr-primary)] dark:text-[var(--vr-peach)]">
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
                    ? 'قفل رمزنگاری E2EE برای چت و جلسه فعال شد.'
                    : 'Session AES-256-GCM E2EE lock enabled.',
                );
                setSecurityModalOpen(false);
              } finally {
                setE2eeBusy(false);
              }
            }}
            className="space-y-3"
          >
            <FormField
              label={
                <span className="inline-flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-[var(--vr-accent)]" />
                  <span>{isFa ? 'کلید خصوصی رمزنگاری سرتاسری (اختیاری)' : 'Shared Room E2EE Passphrase (Optional)'}</span>
                </span>
              }
              hint={
                isFa
                  ? 'پیام‌های گفتگو با الگوریتم AES-256-GCM درون مرورگر رمزنگاری می‌شوند و فقط دارندگان این کلید متن را می‌بینند.'
                  : 'Chat payloads are encrypted client-side with PBKDF2-SHA256 + AES-256-GCM. Share the same passphrase out-of-band.'
              }
            >
              <PasswordInput
                inputSize="sm"
                value={e2eePassphrase}
                onChange={(e) => setE2eePassphrase(e.target.value)}
                placeholder={isFa ? 'عبارت رمز مشترک…' : 'Shared secret passphrase…'}
              />
            </FormField>

            <div className="flex items-center justify-end gap-2 pt-2">
              {e2eeKey && (
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => {
                    setE2eeKey(null);
                    setE2eeSasCode(null);
                    setE2eePassphrase('');
                    setSecurityModalOpen(false);
                  }}
                >
                  {isFa ? 'حذف کلید' : 'Clear Key'}
                </Button>
              )}
              <Button type="submit" variant="primary" size="sm" loading={e2eeBusy} disabled={!e2eePassphrase.trim()}>
                {isFa ? 'فعال‌سازی کلید E2EE' : 'Activate E2EE Lock'}
              </Button>
            </div>
          </form>
        </div>
      </Modal>

      {/* Confirm End Session */}
      <ConfirmDialog
        open={confirmEndModal}
        onClose={() => setConfirmEndModal(false)}
        onConfirm={() => void handleEndSessionForAll()}
        title={isFa ? 'جلسه برای همه پایان یابد؟' : 'End session for all participants?'}
        description={
          isFa
            ? 'اتاق برای همه بسته می‌شود و گزارش حضور و غیاب نهایی ذخیره می‌گردد.'
            : 'This closes the room for everyone and finalizes attendance logs.'
        }
        confirmLabel={t.endSession}
        cancelLabel={isFa ? 'انصراف' : 'Cancel'}
        destructive
        busy={endingSession}
      />

      {/* Personal Workspace Layout Editor (Local-Only) */}
      <PersonalLayoutEditor
        open={layoutEditorOpen}
        onClose={() => setLayoutEditorOpen(false)}
        locale={locale}
        config={personalLayout}
        customizeMode={customizeLayoutMode}
        onToggleCustomizeMode={() => setCustomizeLayoutMode((v) => !v)}
        onSelectPreset={handleApplyLayoutPreset}
        onUpdateConfig={(updater) => updatePersonalLayout(updater)}
        onResetLayout={() => {
          const reset = savePersonalLayoutConfig(layoutScopeKey, createPresetLayoutConfig('gallery_view'));
          setPersonalLayout(reset);
          setLayoutMode(LAYOUT_PRESETS[reset.preset].videoMode);
          setCustomizeLayoutMode(false);
        }}
      />

      {/* Lazy-loaded Connection Diagnostics & Export Modal (Authorized Super Admins only) */}
      {canViewDiagnostics && showDiagnostics && (
        <Suspense fallback={null}>
          <LazyConnectionDiagnosticsPanel
            open={showDiagnostics}
            onClose={() => setShowDiagnostics(false)}
            locale={locale}
            isHostOrMod={isHostOrMod}
            myKey={me?.participantKey ?? ''}
            myBreakoutRoomId={me?.breakoutRoomId ?? null}
            wsStatus={wsStatus}
            audioOnly={audioOnly}
            micEnabled={micEnabled}
            camEnabled={camEnabled}
            localAudioTrackState={
              localStreamRef.current?.getAudioTracks()[0]?.readyState === 'live'
                ? 'live'
                : localStreamRef.current?.getAudioTracks()[0]
                  ? 'ended'
                  : 'none'
            }
            localAudioTrackEnabled={localStreamRef.current?.getAudioTracks()[0]?.enabled ?? null}
            localVideoTrackState={
              localStreamRef.current?.getVideoTracks()[0]?.readyState === 'live'
                ? 'live'
                : localStreamRef.current?.getVideoTracks()[0]
                  ? 'ended'
                  : 'none'
            }
            localVideoTrackEnabled={localStreamRef.current?.getVideoTracks()[0]?.enabled ?? null}
            deviceWarning={deviceWarning}
            audioPlaybackBlocked={audioPlaybackBlocked}
            onResumeAudio={() => void resumeRemoteAudio()}
            iceDiagnostics={iceDiagnostics}
            signalingStatus={signalingStatus}
            webrtcDiagnostics={webrtcDiagnostics}
            remoteAudioTelemetry={remoteAudioTelemetry}
            remoteVideoTelemetry={remoteVideoTelemetry}
            participants={joinedParticipants}
            audioInputs={audioInputs}
            videoInputs={videoInputs}
            audioOutputs={audioOutputs}
            selectedMicId={selectedMicId}
            onSelectMicId={(id) => void switchAudioDeviceInRoom(id)}
            selectedCamId={selectedCamId}
            onSelectCamId={(id) => void switchVideoDeviceInRoom(id)}
            selectedSpeakerId={selectedSpeakerId}
            onSelectSpeakerId={(id) => setSelectedSpeakerId(id)}
            onRefreshDiagnostics={() => getRtcEngine().collectDiagnostics()}
          />
        </Suspense>
      )}

      {/* Non-Diagnostic In-Room Audio & Video Device Settings Modal */}
      {!canViewDiagnostics && (
        <Modal
          open={showDeviceSettings}
          onClose={() => setShowDeviceSettings(false)}
          title={isFa ? 'تنظیمات صدا و تصویر' : 'Audio & Video Settings'}
          size="sm"
        >
          <div className="space-y-3">
            <div>
              <label className="block text-xs text-[var(--meeting-muted)] mb-1">
                {isFa ? 'میکروفون' : 'Microphone'}
              </label>
              <Select
                aria-label="In-room Microphone"
                selectSize="sm"
                value={selectedMicId}
                onChange={(e) => void switchAudioDeviceInRoom(e.target.value)}
              >
                <option value="">{isFa ? 'میکروفون پیش‌فرض' : 'Default Mic'}</option>
                {audioInputs.map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `Mic ${i + 1}`}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="block text-xs text-[var(--meeting-muted)] mb-1">
                {isFa ? 'دوربین' : 'Camera'}
              </label>
              <Select
                aria-label="In-room Camera"
                selectSize="sm"
                value={selectedCamId}
                onChange={(e) => void switchVideoDeviceInRoom(e.target.value)}
              >
                <option value="">{isFa ? 'دوربین پیش‌فرض' : 'Default Camera'}</option>
                {videoInputs.map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `Camera ${i + 1}`}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="block text-xs text-[var(--meeting-muted)] mb-1">
                {isFa ? 'بلندگو / خروجی صدا' : 'Speaker Output'}
              </label>
              <Select
                aria-label="In-room Speaker"
                selectSize="sm"
                value={selectedSpeakerId}
                onChange={(e) => setSelectedSpeakerId(e.target.value)}
              >
                <option value="">{isFa ? 'بلندگوی پیش‌فرض' : 'Default Speaker'}</option>
                {audioOutputs.map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `Speaker ${i + 1}`}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        </Modal>
      )}

      {/* Audio Autoplay Resume Prompt */}
      {audioPlaybackBlocked && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[120]">
          <Button variant="primary" size="sm" onClick={() => void resumeRemoteAudio()}>
            {isFa ? 'برای شنیدن صدای کلاس کلیک کنید' : 'Click to enable class audio'}
          </Button>
        </div>
      )}

      {Object.entries(remoteStreams).map(([key, stream]) => (
        <RemoteAudio
          key={key}
          participantKey={key}
          stream={stream}
          speakerId={selectedSpeakerId}
          diagnosticsActive={showDiagnostics && canViewDiagnostics}
          onElement={registerRemoteAudioElement}
          onPlaybackStateChange={updateRemoteAudioPlaybackState}
          onAudioTelemetry={handleAudioTelemetryUpdate}
        />
      ))}
    </div>
  );
};
