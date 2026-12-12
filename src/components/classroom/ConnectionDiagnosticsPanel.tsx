import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  Mic,
  Radio,
  RefreshCw,
  Server,
  ShieldAlert,
  Volume2,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import type { IceServerDiagnostics, WebRtcEngineDiagnostics } from '../../lib/webrtcManager.ts';
import type { RoomParticipant } from '../../shared/types.ts';
import { PerformanceModeSelect } from '../PerformanceModeSelect.tsx';
import { AlertBanner, Button, Card, Modal, Select, StatusBadge } from '../ui/index.ts';

export interface SignalingHealthSummary {
  mode: 'redis_pubsub' | 'single_instance';
  redisConfigured: boolean;
  connected: boolean;
  instanceId?: string;
  warning: string | null;
}

export interface RemoteAudioPlaybackTelemetry {
  elementAttached: boolean;
  paused: boolean | null;
  muted: boolean | null;
  volume: number | null;
  readyState: number | null;
  autoplayBlocked: boolean;
  playbackActive: boolean;
  updatedAt: string;
}

export interface RemoteVideoRenderTelemetry {
  elementAttached: boolean;
  paused: boolean | null;
  videoWidth: number | null;
  videoHeight: number | null;
  totalVideoFrames: number | null;
  framesRenderedVerified: boolean;
  updatedAt: string;
}

export type ConnectionStageId =
  | 'websocket'
  | 'sdp'
  | 'ice'
  | 'remote_audio_rtp'
  | 'remote_video_rtp'
  | 'audio_playback'
  | 'video_rendered';

export type ConnectionStageStatus = 'pass' | 'waiting' | 'warn' | 'fail' | 'na';

export interface ConnectionStageReport {
  id: ConnectionStageId;
  order: number;
  labelEn: string;
  labelFa: string;
  status: ConnectionStageStatus;
  detailEn: string;
  detailFa: string;
  actionEn: string | null;
  actionFa: string | null;
}

export interface ConnectionDiagnosticsPanelProps {
  open: boolean;
  onClose: () => void;
  locale: 'fa' | 'en';
  isHostOrMod: boolean;
  myKey: string;
  myBreakoutRoomId: string | null;
  wsStatus: 'connecting' | 'connected' | 'reconnecting' | 'disconnected';
  audioOnly: boolean;
  micEnabled: boolean;
  camEnabled: boolean;
  localAudioTrackState: 'live' | 'ended' | 'none';
  localAudioTrackEnabled: boolean | null;
  localVideoTrackState: 'live' | 'ended' | 'none';
  localVideoTrackEnabled: boolean | null;
  deviceWarning: string;
  audioPlaybackBlocked: boolean;
  onResumeAudio: () => void;
  iceDiagnostics: IceServerDiagnostics | null;
  signalingStatus: SignalingHealthSummary | null;
  webrtcDiagnostics: WebRtcEngineDiagnostics | null;
  remoteAudioTelemetry: Record<string, RemoteAudioPlaybackTelemetry>;
  remoteVideoTelemetry: Record<string, RemoteVideoRenderTelemetry>;
  participants: RoomParticipant[];
  audioInputs: MediaDeviceInfo[];
  videoInputs: MediaDeviceInfo[];
  audioOutputs: MediaDeviceInfo[];
  selectedMicId: string;
  onSelectMicId: (id: string) => void;
  selectedCamId: string;
  onSelectCamId: (id: string) => void;
  selectedSpeakerId: string;
  onSelectSpeakerId: (id: string) => void;
  onRefreshDiagnostics: () => Promise<WebRtcEngineDiagnostics | null>;
}

export function buildConnectionStages(input: {
  wsStatus: 'connecting' | 'connected' | 'reconnecting' | 'disconnected';
  audioOnly: boolean;
  audioPlaybackBlocked: boolean;
  iceDiagnostics: IceServerDiagnostics | null;
  signalingStatus: SignalingHealthSummary | null;
  webrtcDiagnostics: WebRtcEngineDiagnostics | null;
  remoteAudioTelemetry: Record<string, RemoteAudioPlaybackTelemetry>;
  remoteVideoTelemetry: Record<string, RemoteVideoRenderTelemetry>;
  peerParticipants: RoomParticipant[];
}): ConnectionStageReport[] {
  const {
    wsStatus,
    audioOnly,
    audioPlaybackBlocked,
    iceDiagnostics,
    signalingStatus,
    webrtcDiagnostics,
    remoteAudioTelemetry,
    remoteVideoTelemetry,
    peerParticipants,
  } = input;

  const peers = webrtcDiagnostics?.peers ?? [];
  const hasRemoteOnlinePeers = peerParticipants.some((p) => p.isOnline);
  const participantByKey = new Map(peerParticipants.map((p) => [p.participantKey, p]));

  // 1. WebSocket connected
  const wsStage: ConnectionStageReport =
    wsStatus === 'connected'
      ? {
          id: 'websocket',
          order: 1,
          labelEn: '1. WebSocket Connected',
          labelFa: '۱. اتصال WebSocket',
          status: 'pass',
          detailEn:
            signalingStatus?.mode === 'redis_pubsub'
              ? 'Signaling socket open (Redis Pub/Sub mode).'
              : 'Signaling socket open (single-instance memory mode).',
          detailFa:
            signalingStatus?.mode === 'redis_pubsub'
              ? 'سوکت سیگنالینگ متصل است (حالت چندنمونه‌ای Redis).'
              : 'سوکت سیگنالینگ متصل است (حالت تک‌نمونه‌ای).',
          actionEn: null,
          actionFa: null,
        }
      : wsStatus === 'reconnecting' || wsStatus === 'connecting'
        ? {
            id: 'websocket',
            order: 1,
            labelEn: '1. WebSocket Connected',
            labelFa: '۱. اتصال WebSocket',
            status: 'waiting',
            detailEn: `WebSocket is ${wsStatus}. Outbound queue: ${webrtcDiagnostics?.outboundQueueLength ?? 0}.`,
            detailFa: `وضعیت WebSocket: ${wsStatus}. صف ارسال: ${webrtcDiagnostics?.outboundQueueLength ?? 0}.`,
            actionEn: 'Wait for automatic reconnect or check internet/VPN connectivity.',
            actionFa: 'منتظر اتصال مجدد بمانید یا اتصال اینترنت را بررسی کنید.',
          }
        : {
            id: 'websocket',
            order: 1,
            labelEn: '1. WebSocket Connected',
            labelFa: '۱. اتصال WebSocket',
            status: 'fail',
            detailEn: 'Signaling WebSocket is disconnected.',
            detailFa: 'اتصال WebSocket سیگنالینگ قطع است.',
            actionEn:
              'Verify network/proxy allows WSS upgrades and that Railway runs 1 replica unless REDIS_URL is configured.',
            actionFa:
              'بررسی کنید شبکه اجازه WSS را بدهد و در صورت نبود Redis سرور در حالت تک‌نمونه باشد.',
          };

  // 2. SDP negotiation successful
  let sdpStage: ConnectionStageReport;
  if (!hasRemoteOnlinePeers && peers.length === 0) {
    sdpStage = {
      id: 'sdp',
      order: 2,
      labelEn: '2. SDP Negotiation',
      labelFa: '۲. تبادل SDP',
      status: 'na',
      detailEn: 'No other online participants in this room/breakout yet.',
      detailFa: 'هنوز شرکت‌کننده آنلاین دیگری در این اتاق یا گروه حضور ندارد.',
      actionEn: null,
      actionFa: null,
    };
  } else if (peers.length === 0) {
    sdpStage = {
      id: 'sdp',
      order: 2,
      labelEn: '2. SDP Negotiation',
      labelFa: '۲. تبادل SDP',
      status: 'waiting',
      detailEn: 'Online participant detected; awaiting PeerConnection creation or remote offer.',
      detailFa: 'شرکت‌کننده آنلاین شناسایی شد؛ در انتظار ایجاد PeerConnection یا دریافت Offer.',
      actionEn:
        wsStatus !== 'connected'
          ? 'Restore WebSocket signaling first.'
          : 'Check signaling queue and verify both participants belong to the same breakout.',
      actionFa: 'ابتدا اتصال WebSocket و هم‌گروهی بودن شرکت‌کنندگان را بررسی کنید.',
    };
  } else {
    const negotiatedPeers = peers.filter(
      (p) =>
        p.initialNegotiationComplete &&
        p.signalingState === 'stable' &&
        p.localDescription.present &&
        p.remoteDescription.present,
    );
    const peerError = peers.find((p) => p.lastError)?.lastError ?? null;
    if (negotiatedPeers.length === peers.length) {
      sdpStage = {
        id: 'sdp',
        order: 2,
        labelEn: '2. SDP Negotiation',
        labelFa: '۲. تبادل SDP',
        status: 'pass',
        detailEn: `Offer/answer complete across ${negotiatedPeers.length}/${peers.length} peer(s); signalingState=stable.`,
        detailFa: `تبادل SDP برای ${negotiatedPeers.length} از ${peers.length} همتا کامل شد.`,
        actionEn: null,
        actionFa: null,
      };
    } else if (peerError) {
      sdpStage = {
        id: 'sdp',
        order: 2,
        labelEn: '2. SDP Negotiation',
        labelFa: '۲. تبادل SDP',
        status: 'fail',
        detailEn: `SDP negotiation error: ${peerError}`,
        detailFa: `خطای تبادل SDP: ${peerError}`,
        actionEn: 'Check pending ACKs, participant breakout state, and reload if signaling remains stuck.',
        actionFa: 'صف سیگنالینگ و وضعیت حضور همتا را بررسی کنید.',
      };
    } else {
      sdpStage = {
        id: 'sdp',
        order: 2,
        labelEn: '2. SDP Negotiation',
        labelFa: '۲. تبادل SDP',
        status: 'waiting',
        detailEn: `SDP exchange in progress (${negotiatedPeers.length}/${peers.length} stable).`,
        detailFa: `در حال تبادل SDP (${negotiatedPeers.length} از ${peers.length} پایدار).`,
        actionEn: 'Ensure WebSocket stays open and no single-replica split exists.',
        actionFa: 'از پایداری WebSocket و تک‌نمونه‌ای بودن سرور (بدون Redis) مطمئن شوید.',
      };
    }
  }

  // 3. ICE connected
  let iceStage: ConnectionStageReport;
  if (peers.length === 0) {
    iceStage = {
      id: 'ice',
      order: 3,
      labelEn: '3. ICE Connected',
      labelFa: '۳. اتصال شبکه ICE',
      status: 'na',
      detailEn: 'No active PeerConnections to check.',
      detailFa: 'هیچ PeerConnection فعالی وجود ندارد.',
      actionEn: null,
      actionFa: null,
    };
  } else {
    const failedPeers = peers.filter((p) => p.iceConnectionState === 'failed' || p.connectionState === 'failed');
    const connectedPeers = peers.filter(
      (p) => p.iceConnectionState === 'connected' || p.iceConnectionState === 'completed',
    );
    if (failedPeers.length > 0) {
      iceStage = {
        id: 'ice',
        order: 3,
        labelEn: '3. ICE Connected',
        labelFa: '۳. اتصال شبکه ICE',
        status: 'fail',
        detailEn: `${failedPeers.length}/${peers.length} peer connection(s) failed ICE (${failedPeers[0]?.iceConnectionState}).`,
        detailFa: `اتصال ICE برای ${failedPeers.length} همتا ناموفق بود.`,
        actionEn: !iceDiagnostics?.hasTurn
          ? 'Configure a TURN server (UDP/TCP/TLS) on the backend. STUN alone fails behind symmetric NAT or firewalls.'
          : 'Verify TURN server reachability (3478 UDP/TCP, 5349 TLS) and TURN credentials.',
        actionFa: !iceDiagnostics?.hasTurn
          ? 'سرور TURN روی سرور تنظیم نشده است. برای NAT سخت و فایروال، TURN الزامی است.'
          : 'دسترس‌پذیری سرور TURN و صحت کلید احراز هویت را بررسی کنید.',
      };
    } else if (connectedPeers.length === peers.length) {
      const relayCount = connectedPeers.filter((p) => p.stats?.usingTurnRelay === true).length;
      const rtt = webrtcDiagnostics?.avgRttMs;
      iceStage = {
        id: 'ice',
        order: 3,
        labelEn: '3. ICE Connected',
        labelFa: '۳. اتصال شبکه ICE',
        status: 'pass',
        detailEn: `ICE connected (${connectedPeers.length}/${peers.length}${relayCount > 0 ? `, ${relayCount} via TURN` : ''}${rtt !== null && rtt !== undefined ? `, RTT ${rtt} ms` : ''}).`,
        detailFa: `اتصال ICE برقرار شد (${connectedPeers.length} همتا${rtt !== null && rtt !== undefined ? ` · تأخیر ${rtt} ms` : ''}).`,
        actionEn: null,
        actionFa: null,
      };
    } else {
      iceStage = {
        id: 'ice',
        order: 3,
        labelEn: '3. ICE Connected',
        labelFa: '۳. اتصال شبکه ICE',
        status: 'waiting',
        detailEn: `ICE checking/connecting (${connectedPeers.length}/${peers.length} connected).`,
        detailFa: `در حال بررسی مسیرهای ICE (${connectedPeers.length} از ${peers.length} متصل).`,
        actionEn: !iceDiagnostics?.hasTurn
          ? 'STUN-only mode: if ICE stalls in checking, configure TURN relay.'
          : 'Allow UDP/TCP 3478 or TLS 5349 traffic on client firewall.',
        actionFa: !iceDiagnostics?.hasTurn
          ? 'در حالت بدون TURN، اگر اتصال متوقف ماند باید سرور TURN تنظیم شود.'
          : 'ترافیک پورت‌های TURN را در فایروال بررسی کنید.',
      };
    }
  }

  const connectedPeers = peers.filter(
    (p) => p.iceConnectionState === 'connected' || p.iceConnectionState === 'completed',
  );

  // 4. Remote audio packets arriving
  let audioRtpStage: ConnectionStageReport;
  if (peers.length === 0) {
    audioRtpStage = {
      id: 'remote_audio_rtp',
      order: 4,
      labelEn: '4. Remote Audio RTP',
      labelFa: '۴. دریافت بسته‌های صدا',
      status: 'na',
      detailEn: 'No remote peers connected.',
      detailFa: 'همتای از راه دور متصل نیست.',
      actionEn: null,
      actionFa: null,
    };
  } else if (connectedPeers.length === 0) {
    audioRtpStage = {
      id: 'remote_audio_rtp',
      order: 4,
      labelEn: '4. Remote Audio RTP',
      labelFa: '۴. دریافت بسته‌های صدا',
      status: 'waiting',
      detailEn: 'Waiting for ICE connection before inbound audio RTP can arrive.',
      detailFa: 'در انتظار برقراری ICE برای دریافت بسته‌های RTP صدا.',
      actionEn: iceStage.actionEn,
      actionFa: iceStage.actionFa,
    };
  } else {
    const audioReceivingPeers = connectedPeers.filter((p) => (p.stats?.audioInPackets ?? 0) > 0);
    const anyRemoteAudioIntended = connectedPeers.some((p) => participantByKey.get(p.targetKey)?.audioEnabled);
    if (audioReceivingPeers.length > 0) {
      const totalPkts = audioReceivingPeers.reduce((acc, p) => acc + (p.stats?.audioInPackets ?? 0), 0);
      audioRtpStage = {
        id: 'remote_audio_rtp',
        order: 4,
        labelEn: '4. Remote Audio RTP',
        labelFa: '۴. دریافت بسته‌های صدا',
        status: 'pass',
        detailEn: `Receiving audio RTP packets (${totalPkts} packets across ${audioReceivingPeers.length} peer(s)).`,
        detailFa: `دریافت بسته‌های RTP صدا فعال است (${totalPkts} بسته).`,
        actionEn: null,
        actionFa: null,
      };
    } else if (!anyRemoteAudioIntended) {
      audioRtpStage = {
        id: 'remote_audio_rtp',
        order: 4,
        labelEn: '4. Remote Audio RTP',
        labelFa: '۴. دریافت بسته‌های صدا',
        status: 'na',
        detailEn: 'Remote participant(s) report microphone muted; 0 inbound audio packets.',
        detailFa: 'میکروفون شرکت‌کنندگان مقابل بسته است؛ بسته صدایی ارسال نمی‌شود.',
        actionEn: 'Ask the remote participant to unmute their microphone to test audio RTP.',
        actionFa: 'برای تست، از همتا بخواهید میکروفون خود را باز کند.',
      };
    } else {
      audioRtpStage = {
        id: 'remote_audio_rtp',
        order: 4,
        labelEn: '4. Remote Audio RTP',
        labelFa: '۴. دریافت بسته‌های صدا',
        status: 'fail',
        detailEn: 'ICE is connected, but 0 inbound audio RTP packets are arriving despite remote mic enabled.',
        detailFa: 'اتصال ICE برقرار است، اما با وجود باز بودن میکروفون مقابل، هیچ بسته RTP صدایی دریافت نمی‌شود.',
        actionEn: 'Verify the remote sender audio track is live (not null/ended) and check UDP/TURN media path.',
        actionFa: 'زنده بودن ترک میکروفون فرستنده و مسیر TURN/UDP را بررسی کنید.',
      };
    }
  }

  // 5. Remote video packets arriving
  let videoRtpStage: ConnectionStageReport;
  if (peers.length === 0 || audioOnly) {
    videoRtpStage = {
      id: 'remote_video_rtp',
      order: 5,
      labelEn: '5. Remote Video RTP',
      labelFa: '۵. دریافت بسته‌های تصویر',
      status: 'na',
      detailEn: audioOnly ? 'Local client is in audio-only mode.' : 'No remote peers connected.',
      detailFa: audioOnly ? 'حالت فقط-صدا روی دستگاه شما فعال است.' : 'همتای از راه دور متصل نیست.',
      actionEn: null,
      actionFa: null,
    };
  } else if (connectedPeers.length === 0) {
    videoRtpStage = {
      id: 'remote_video_rtp',
      order: 5,
      labelEn: '5. Remote Video RTP',
      labelFa: '۵. دریافت بسته‌های تصویر',
      status: 'waiting',
      detailEn: 'Waiting for ICE connection before inbound video RTP can arrive.',
      detailFa: 'در انتظار برقراری ICE برای دریافت بسته‌های RTP تصویر.',
      actionEn: iceStage.actionEn,
      actionFa: iceStage.actionFa,
    };
  } else {
    const videoReceivingPeers = connectedPeers.filter((p) => (p.stats?.videoInPackets ?? 0) > 0);
    const anyRemoteVideoIntended = connectedPeers.some((p) => {
      const rp = participantByKey.get(p.targetKey);
      return Boolean(rp?.videoEnabled || rp?.screenSharing);
    });
    if (videoReceivingPeers.length > 0) {
      const totalPkts = videoReceivingPeers.reduce((acc, p) => acc + (p.stats?.videoInPackets ?? 0), 0);
      videoRtpStage = {
        id: 'remote_video_rtp',
        order: 5,
        labelEn: '5. Remote Video RTP',
        labelFa: '۵. دریافت بسته‌های تصویر',
        status: 'pass',
        detailEn: `Receiving video RTP packets (${totalPkts} packets across ${videoReceivingPeers.length} peer(s)).`,
        detailFa: `دریافت بسته‌های RTP تصویر فعال است (${totalPkts} بسته).`,
        actionEn: null,
        actionFa: null,
      };
    } else if (!anyRemoteVideoIntended) {
      videoRtpStage = {
        id: 'remote_video_rtp',
        order: 5,
        labelEn: '5. Remote Video RTP',
        labelFa: '۵. دریافت بسته‌های تصویر',
        status: 'na',
        detailEn: 'Remote participant camera/screen share is off; 0 inbound video packets.',
        detailFa: 'دوربین یا اشتراک صفحه طرف مقابل خاموش است.',
        actionEn: null,
        actionFa: null,
      };
    } else {
      videoRtpStage = {
        id: 'remote_video_rtp',
        order: 5,
        labelEn: '5. Remote Video RTP',
        labelFa: '۵. دریافت بسته‌های تصویر',
        status: 'fail',
        detailEn: 'ICE is connected and remote camera/screen is on, but 0 video RTP packets are arriving.',
        detailFa: 'ICE متصل و دوربین مقابل روشن است، اما هیچ بسته RTP تصویری دریافت نمی‌شود.',
        actionEn: 'Check remote camera track state, outbound bitrate cap, or TURN relay UDP/TCP connectivity.',
        actionFa: 'وضعیت ترک دوربین فرستنده و محدودیت پهنای باند یا TURN را بررسی کنید.',
      };
    }
  }

  // 6. Audio playback active
  let audioPlaybackStage: ConnectionStageReport;
  const audioTelEntries = Object.values(remoteAudioTelemetry);
  const activeAudioPlayback = audioTelEntries.some((t) => t.playbackActive);
  const pausedAudioElement = audioTelEntries.some((t) => t.elementAttached && t.paused === true);

  if (peers.length === 0) {
    audioPlaybackStage = {
      id: 'audio_playback',
      order: 6,
      labelEn: '6. Audio Playback Active',
      labelFa: '۶. پخش فعال صدا',
      status: 'na',
      detailEn: 'No remote audio streams attached.',
      detailFa: 'هیچ جریان صدای از راه دوری متصل نیست.',
      actionEn: null,
      actionFa: null,
    };
  } else if (audioPlaybackBlocked) {
    audioPlaybackStage = {
      id: 'audio_playback',
      order: 6,
      labelEn: '6. Audio Playback Active',
      labelFa: '۶. پخش فعال صدا',
      status: 'fail',
      detailEn: 'Browser autoplay policy blocked audio playback.',
      detailFa: 'سیاست مرورگر مانع پخش خودکار صدا شد.',
      actionEn: 'Click "Enable Audio Playback" to unlock audio output.',
      actionFa: 'روی دکمه «فعال‌سازی پخش صدا» کلیک کنید.',
    };
  } else if (audioRtpStage.status === 'pass' && activeAudioPlayback) {
    audioPlaybackStage = {
      id: 'audio_playback',
      order: 6,
      labelEn: '6. Audio Playback Active',
      labelFa: '۶. پخش فعال صدا',
      status: 'pass',
      detailEn: 'Remote <audio> element is playing with inbound audio RTP packets arriving.',
      detailFa: 'پخش صدای شرکت‌کنندگان با دریافت بسته‌های RTP فعال است.',
      actionEn: null,
      actionFa: null,
    };
  } else if (audioRtpStage.status === 'pass' && pausedAudioElement) {
    audioPlaybackStage = {
      id: 'audio_playback',
      order: 6,
      labelEn: '6. Audio Playback Active',
      labelFa: '۶. پخش فعال صدا',
      status: 'warn',
      detailEn: 'Inbound audio RTP packets are arriving, but <audio> element is paused.',
      detailFa: 'بسته‌های صدا می‌رسد اما المان پخش صدا متوقف (paused) است.',
      actionEn: 'Click "Enable Audio Playback" or check speaker device output selection.',
      actionFa: 'روی دکمه فعال‌سازی صدا کلیک کنید یا خروجی بلندگو را بررسی نمایید.',
    };
  } else {
    audioPlaybackStage = {
      id: 'audio_playback',
      order: 6,
      labelEn: '6. Audio Playback Active',
      labelFa: '۶. پخش فعال صدا',
      status: audioRtpStage.status === 'na' ? 'na' : 'waiting',
      detailEn:
        audioRtpStage.status === 'na'
          ? 'Audio element ready; waiting for remote speaker to unmute.'
          : 'Audio element attached and unblocked, awaiting inbound audio RTP.',
      detailFa:
        audioRtpStage.status === 'na'
          ? 'المان پخش آماده است؛ در انتظار باز شدن میکروفون مقابل.'
          : 'المان پخش بدون مسدودی آماده است و منتظر رسیدن بسته‌های صداست.',
      actionEn: audioRtpStage.actionEn,
      actionFa: audioRtpStage.actionFa,
    };
  }

  // 7. Video frames rendered
  let videoRenderedStage: ConnectionStageReport;
  const videoTelEntries = Object.values(remoteVideoTelemetry);
  const renderedByElement = videoTelEntries.some((t) => t.framesRenderedVerified);
  const decodedByStats = connectedPeers.some((p) => (p.stats?.videoFramesDecoded ?? 0) > 0);

  if (peers.length === 0 || audioOnly || videoRtpStage.status === 'na') {
    videoRenderedStage = {
      id: 'video_rendered',
      order: 7,
      labelEn: '7. Video Frames Rendered',
      labelFa: '۷. رندر فریم‌های تصویر',
      status: 'na',
      detailEn: videoRtpStage.detailEn,
      detailFa: videoRtpStage.detailFa,
      actionEn: null,
      actionFa: null,
    };
  } else if (renderedByElement || decodedByStats) {
    const sample = videoTelEntries.find((t) => t.framesRenderedVerified);
    const dims = sample?.videoWidth && sample?.videoHeight ? `${sample.videoWidth}x${sample.videoHeight}` : null;
    const frames = sample?.totalVideoFrames ?? connectedPeers.find((p) => (p.stats?.videoFramesDecoded ?? 0) > 0)?.stats?.videoFramesDecoded ?? null;
    videoRenderedStage = {
      id: 'video_rendered',
      order: 7,
      labelEn: '7. Video Frames Rendered',
      labelFa: '۷. رندر فریم‌های تصویر',
      status: 'pass',
      detailEn: `Remote video frames rendered${dims ? ` (${dims})` : ''}${frames !== null ? ` · ${frames} frames` : ''}.`,
      detailFa: `فریم‌های تصویر از راه دور در حال نمایش است${dims ? ` (${dims})` : ''}.`,
      actionEn: null,
      actionFa: null,
    };
  } else if (videoRtpStage.status === 'pass') {
    videoRenderedStage = {
      id: 'video_rendered',
      order: 7,
      labelEn: '7. Video Frames Rendered',
      labelFa: '۷. رندر فریم‌های تصویر',
      status: 'warn',
      detailEn: 'Inbound video RTP packets are arriving, but 0 decoded/rendered frames reported yet.',
      detailFa: 'بسته‌های RTP تصویر دریافت می‌شود اما هنوز فریم رمزشده‌ای روی صفحه نمایش داده نشده است.',
      actionEn: 'Switch to the Video stage tab or wait for the next keyframe (PLI).',
      actionFa: 'به تب ویدیو بروید یا چند ثانیه برای دریافت کلیدفریم (Keyframe) صبر کنید.',
    };
  } else {
    videoRenderedStage = {
      id: 'video_rendered',
      order: 7,
      labelEn: '7. Video Frames Rendered',
      labelFa: '۷. رندر فریم‌های تصویر',
      status: 'waiting',
      detailEn: 'Awaiting inbound video RTP packets before frames can render.',
      detailFa: 'در انتظار دریافت بسته‌های تصویر برای رندر فریم‌ها.',
      actionEn: videoRtpStage.actionEn,
      actionFa: videoRtpStage.actionFa,
    };
  }

  return [wsStage, sdpStage, iceStage, audioRtpStage, videoRtpStage, audioPlaybackStage, videoRenderedStage];
}

export const ConnectionDiagnosticsPanel: React.FC<ConnectionDiagnosticsPanelProps> = ({
  open,
  onClose,
  locale,
  isHostOrMod,
  myKey,
  myBreakoutRoomId,
  wsStatus,
  audioOnly,
  micEnabled,
  camEnabled,
  localAudioTrackState,
  localAudioTrackEnabled,
  localVideoTrackState,
  localVideoTrackEnabled,
  deviceWarning,
  audioPlaybackBlocked,
  onResumeAudio,
  iceDiagnostics,
  signalingStatus,
  webrtcDiagnostics,
  remoteAudioTelemetry,
  remoteVideoTelemetry,
  participants,
  audioInputs,
  videoInputs,
  audioOutputs,
  selectedMicId,
  onSelectMicId,
  selectedCamId,
  onSelectCamId,
  selectedSpeakerId,
  onSelectSpeakerId,
  onRefreshDiagnostics,
}) => {
  const isFa = locale === 'fa';
  const [exporting, setExporting] = useState(false);

  const participantNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of participants) {
      map.set(p.participantKey, p.displayName);
    }
    return map;
  }, [participants]);

  const peerScopeParticipants = useMemo(
    () =>
      participants.filter(
        (p) =>
          p.status === 'joined' &&
          p.participantKey !== myKey &&
          (p.breakoutRoomId ?? null) === (myBreakoutRoomId ?? null),
      ),
    [participants, myKey, myBreakoutRoomId],
  );

  const connectionStages = useMemo(
    () =>
      buildConnectionStages({
        wsStatus,
        audioOnly,
        audioPlaybackBlocked,
        iceDiagnostics,
        signalingStatus,
        webrtcDiagnostics,
        remoteAudioTelemetry,
        remoteVideoTelemetry,
        peerParticipants: peerScopeParticipants,
      }),
    [
      wsStatus,
      audioOnly,
      audioPlaybackBlocked,
      iceDiagnostics,
      signalingStatus,
      webrtcDiagnostics,
      remoteAudioTelemetry,
      remoteVideoTelemetry,
      peerScopeParticipants,
    ],
  );

  const handleExportSafeJson = async () => {
    setExporting(true);
    try {
      const freshDiagnostics = (await onRefreshDiagnostics().catch(() => null)) ?? webrtcDiagnostics;
      const freshStages = buildConnectionStages({
        wsStatus,
        audioOnly,
        audioPlaybackBlocked,
        iceDiagnostics,
        signalingStatus,
        webrtcDiagnostics: freshDiagnostics,
        remoteAudioTelemetry,
        remoteVideoTelemetry,
        peerParticipants: peerScopeParticipants,
      });

      const safeReport = {
        exportedAt: new Date().toISOString(),
        environment: {
          secureContext: typeof window !== 'undefined' ? window.isSecureContext : false,
          userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
        },
        websocket: {
          status: wsStatus,
          outboundQueueLength: freshDiagnostics?.outboundQueueLength ?? 0,
          pendingAckCount: freshDiagnostics?.pendingAckCount ?? 0,
        },
        signalingArchitecture: signalingStatus
          ? {
              mode: signalingStatus.mode,
              redisConfigured: signalingStatus.redisConfigured,
              connected: signalingStatus.connected,
              singleReplicaRequired: !signalingStatus.redisConfigured,
              warning: signalingStatus.warning,
            }
          : null,
        turnConfiguration: iceDiagnostics
          ? {
              hasTurn: iceDiagnostics.hasTurn,
              mode: iceDiagnostics.mode,
              stunCount: iceDiagnostics.stunCount,
              turnCount: iceDiagnostics.turnCount,
              supportsUdpRelay: iceDiagnostics.supportsUdpRelay,
              supportsTcpRelay: iceDiagnostics.supportsTcpRelay,
              supportsTlsRelay: iceDiagnostics.supportsTlsRelay,
              credentialExpiresAt: iceDiagnostics.credentialExpiresAt,
              reliableConnectivitySupported: iceDiagnostics.hasTurn,
              warnings: iceDiagnostics.warnings,
            }
          : null,
        localMedia: {
          audioOnly,
          micEnabled,
          camEnabled,
          localAudioTrackState,
          localAudioTrackEnabled,
          localVideoTrackState,
          localVideoTrackEnabled,
          localVideoIntentSummary:
            localVideoTrackState === 'live' && (!camEnabled || localVideoTrackEnabled === false)
              ? 'camera_track_live_but_paused_by_user'
              : localVideoTrackState === 'live'
                ? 'camera_active'
                : 'no_live_video_track',
          audioPlaybackBlocked,
          deviceWarning: deviceWarning || null,
        },
        connectionStages: freshStages.map((s) => ({
          id: s.id,
          order: s.order,
          label: s.labelEn,
          status: s.status,
          detail: s.detailEn,
          action: s.actionEn,
        })),
        networkSummary: freshDiagnostics
          ? {
              peerCount: freshDiagnostics.peerCount,
              activePeerConnectionCount: freshDiagnostics.activePeerConnectionCount,
              totalCreatedPeerConnections: freshDiagnostics.totalCreatedPeerConnections,
              totalClosedPeerConnections: freshDiagnostics.totalClosedPeerConnections,
              invalidatedSessionCount: freshDiagnostics.invalidatedSessionCount,
              reconnectionCount: freshDiagnostics.reconnectionCount,
              localRoomSessionId: freshDiagnostics.localRoomSessionId || null,
              totalDownKbps: freshDiagnostics.totalDownKbps,
              avgRttMs: freshDiagnostics.avgRttMs,
              maxLossPct: freshDiagnostics.maxLossPct,
            }
          : null,
        lifecycleEvents: freshDiagnostics?.lifecycleEvents ?? [],
        peers: (freshDiagnostics?.peers ?? []).map((p) => {
          const audioTel = remoteAudioTelemetry[p.targetKey] ?? null;
          const videoTel = remoteVideoTelemetry[p.targetKey] ?? null;
          return {
            participantId: p.participantId,
            generation: p.generation,
            remoteRoomSessionId: p.remoteRoomSessionId,
            remotePcGen: p.remotePcGen,
            role: p.role,
            polite: p.polite,
            signalingState: p.signalingState,
            iceGatheringState: p.iceGatheringState,
            iceConnectionState: p.iceConnectionState,
            connectionState: p.connectionState,
            localDescription: p.localDescription,
            remoteDescription: p.remoteDescription,
            initialOfferStarted: p.initialOfferStarted,
            initialNegotiationComplete: p.initialNegotiationComplete,
            makingOffer: p.makingOffer,
            audioSender: p.audioSender,
            videoSender: p.videoSender,
            audioReceiver: p.audioReceiver,
            videoReceiver: p.videoReceiver,
            queuedRemoteCandidatesCount: p.queuedRemoteCandidatesCount,
            iceRestartAttempts: p.iceRestartAttempts,
            recreateAttempts: p.recreateAttempts,
            recoveryExhausted: p.recoveryExhausted,
            remoteAudioTrack: p.remoteAudioTrack,
            remoteVideoTrack: p.remoteVideoTrack,
            incomingRtp: p.stats
              ? {
                  audio: {
                    reportPresent: p.stats.hasInboundAudioReport,
                    packetsReceived: p.stats.audioInPackets,
                    packetsLost: p.stats.audioInPacketsLost,
                    bytesReceived: p.stats.audioInBytes,
                    bitrateKbps: p.stats.audioInKbps,
                    audioLevel: p.stats.audioLevel,
                  },
                  video: {
                    reportPresent: p.stats.hasInboundVideoReport,
                    packetsReceived: p.stats.videoInPackets,
                    packetsLost: p.stats.videoInPacketsLost,
                    bytesReceived: p.stats.videoInBytes,
                    bitrateKbps: p.stats.videoInKbps,
                    framesDecoded: p.stats.videoFramesDecoded,
                    resolution: p.stats.videoResolution,
                  },
                }
              : null,
            outgoingRtp: p.stats
              ? {
                  audio: {
                    reportPresent: p.stats.hasOutboundAudioReport,
                    packetsSent: p.stats.audioOutPackets,
                    bytesSent: p.stats.audioOutBytes,
                    bitrateKbps: p.stats.audioOutKbps,
                  },
                  video: {
                    reportPresent: p.stats.hasOutboundVideoReport,
                    packetsSent: p.stats.videoOutPackets,
                    bytesSent: p.stats.videoOutBytes,
                    bitrateKbps: p.stats.videoOutKbps,
                    framesEncoded: p.stats.videoFramesEncoded,
                  },
                }
              : null,
            selectedCandidatePair: p.stats?.selectedCandidatePair ?? null,
            candidateType: p.stats
              ? {
                  local: p.stats.localCandidateType,
                  remote: p.stats.remoteCandidateType,
                  protocol: p.stats.transportProtocol,
                  usingTurnRelay: p.stats.usingTurnRelay,
                }
              : null,
            currentRttMs: p.stats?.rttMs ?? null,
            packetLossPct: p.stats?.packetLossPct ?? null,
            bitrateKbps: p.stats
              ? {
                  audioIn: p.stats.audioInKbps,
                  videoIn: p.stats.videoInKbps,
                  audioOut: p.stats.audioOutKbps,
                  videoOut: p.stats.videoOutKbps,
                }
              : null,
            remotePlayback: {
              audio: audioTel,
              video: videoTel,
            },
            lastError: p.lastError,
            lastIceCandidateError: p.lastIceCandidateError,
            warnings: p.warnings,
          };
        }),
      };

      const blob = new Blob([JSON.stringify(safeReport, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `vornroom-diagnostics-${Date.now()}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } finally {
      setExporting(false);
    }
  };

  const renderStageIcon = (status: ConnectionStageStatus) => {
    if (status === 'pass') return <CheckCircle2 className="w-4 h-4 text-[var(--vr-success)] shrink-0" />;
    if (status === 'fail') return <XCircle className="w-4 h-4 text-[var(--vr-danger)] shrink-0" />;
    if (status === 'warn') return <AlertTriangle className="w-4 h-4 text-[var(--vr-warning)] shrink-0" />;
    if (status === 'waiting') return <Clock className="w-4 h-4 text-[var(--vr-accent)] shrink-0" />;
    return <span className="w-4 h-4 inline-flex items-center justify-center text-[10px] text-[var(--vr-muted)]">—</span>;
  };

  const renderStageBadge = (status: ConnectionStageStatus) => {
    const tone =
      status === 'pass'
        ? 'success'
        : status === 'fail'
          ? 'danger'
          : status === 'warn'
            ? 'warning'
            : 'neutral';
    const label =
      status === 'pass'
        ? isFa ? 'تأیید شده' : 'Verified'
        : status === 'fail'
          ? isFa ? 'خطا' : 'Failed'
          : status === 'warn'
            ? isFa ? 'هشدار' : 'Warning'
            : status === 'waiting'
              ? isFa ? 'در انتظار' : 'Waiting'
              : isFa ? 'غیرفعال' : 'N/A';
    return <StatusBadge tone={tone}>{label}</StatusBadge>;
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isFa ? 'عیب‌یابی اتصال صدا، تصویر و شبکه' : 'Audio, Video & Network Diagnostics'}
      size="lg"
    >
      <div className="space-y-4">
        {/* Top Action & Status Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--vr-border)]">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge
              tone={wsStatus === 'connected' ? 'success' : wsStatus === 'reconnecting' ? 'warning' : 'danger'}
              icon={wsStatus === 'connected' ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
            >
              WS: {wsStatus}
            </StatusBadge>
            <StatusBadge
              tone={iceDiagnostics?.hasTurn ? 'success' : 'warning'}
              icon={<Server className="w-3 h-3" />}
            >
              {iceDiagnostics?.hasTurn
                ? `TURN Active (${iceDiagnostics.mode})`
                : isFa
                  ? 'فقط STUN (بدون TURN)'
                  : 'STUN Only (No TURN)'}
            </StatusBadge>
            {signalingStatus && (
              <StatusBadge tone={signalingStatus.mode === 'redis_pubsub' ? 'success' : 'neutral'}>
                {signalingStatus.mode === 'redis_pubsub'
                  ? 'Redis Pub/Sub'
                  : 'Single-Instance (1 Replica Required)'}
              </StatusBadge>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="xs"
              leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={() => void onRefreshDiagnostics()}
            >
              {isFa ? 'به‌روزرسانی' : 'Refresh'}
            </Button>
            <Button
              variant="primary"
              size="xs"
              loading={exporting}
              leftIcon={<Download className="w-3.5 h-3.5" />}
              onClick={() => void handleExportSafeJson()}
            >
              {isFa ? 'خروجی JSON امن' : 'Export Diagnostics JSON'}
            </Button>
          </div>
        </div>

        {/* Critical Warnings */}
        {iceDiagnostics && !iceDiagnostics.hasTurn && (
          <AlertBanner tone="warning">
            <div className="flex items-start gap-2 text-xs">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-semibold">
                  TURN relay is not configured. Some networks may not establish media connections.
                </div>
                {isFa && (
                  <div className="opacity-90">
                    سرور TURN روی سرور تنظیم نشده است؛ در شبکه‌های دارای فایروال یا NAT سخت، اتصال تنها با STUN قابل اتکا نیست.
                  </div>
                )}
              </div>
            </div>
          </AlertBanner>
        )}

        {audioPlaybackBlocked && (
          <AlertBanner tone="danger">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Volume2 className="w-4 h-4 shrink-0" />
                {isFa
                  ? 'مرورگر پخش خودکار صدای شرکت‌کنندگان را مسدود کرده است.'
                  : 'Browser autoplay policy blocked remote audio playback.'}
              </span>
              <Button variant="primary" size="xs" onClick={onResumeAudio}>
                {isFa ? 'فعال‌سازی پخش صدا' : 'Enable Audio Playback'}
              </Button>
            </div>
          </AlertBanner>
        )}

        {deviceWarning && (
          <AlertBanner tone="warning">
            <div className="flex items-center gap-2 text-xs">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>{deviceWarning}</span>
            </div>
          </AlertBanner>
        )}

        {/* 7-Stage Connection Pipeline */}
        <Card padding="sm" className="space-y-2">
          <div className="text-xs font-semibold text-[var(--vr-ink)]">
            {isFa ? 'مراحل هفت‌گانه برقراری صدا و تصویر' : '7-Stage Media Connectivity Pipeline'}
          </div>
          <div className="grid grid-cols-1 gap-1.5">
            {connectionStages.map((stage) => (
              <div
                key={stage.id}
                className="flex flex-col sm:flex-row sm:items-start justify-between gap-1.5 px-2.5 py-2 rounded-[var(--vr-radius-sm)] bg-[var(--vr-surface-subtle)] border border-[var(--vr-border)] text-xs"
              >
                <div className="flex items-start gap-2 min-w-0">
                  <div className="mt-0.5">{renderStageIcon(stage.status)}</div>
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-semibold text-[var(--vr-ink)]">
                      {isFa ? stage.labelFa : stage.labelEn}
                    </div>
                    <div className="text-[11px] text-[var(--vr-muted)]">
                      {isFa ? stage.detailFa : stage.detailEn}
                    </div>
                    {(isFa ? stage.actionFa : stage.actionEn) && (
                      <div className="text-[11px] text-[var(--vr-warning)] font-medium">
                        {isFa ? `راهکار: ${stage.actionFa}` : `Action: ${stage.actionEn}`}
                      </div>
                    )}
                  </div>
                </div>
                <div className="shrink-0 self-start">{renderStageBadge(stage.status)}</div>
              </div>
            ))}
          </div>
        </Card>

        {/* Overview Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Card padding="sm" className="space-y-1.5 text-xs">
            <div className="text-[var(--vr-muted)] font-medium flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-[var(--vr-accent)]" />
              <span>{isFa ? 'کیفیت شبکه و صف سیگنال' : 'Network & Signaling Queue'}</span>
            </div>
            <div className="font-mono-tabular font-semibold">
              {webrtcDiagnostics
                ? `${webrtcDiagnostics.totalDownKbps !== null ? `${webrtcDiagnostics.totalDownKbps} kbps` : 'N/A'} · ${webrtcDiagnostics.avgRttMs !== null ? `${webrtcDiagnostics.avgRttMs} ms RTT` : 'RTT N/A'} · ${webrtcDiagnostics.maxLossPct !== null ? `${webrtcDiagnostics.maxLossPct}% loss` : 'Loss N/A'}`
                : '—'}
            </div>
            <div className="text-[11px] text-[var(--vr-muted)]">
              {isFa ? 'صف ارسال:' : 'Outbound queue:'} {webrtcDiagnostics?.outboundQueueLength ?? 0} ·{' '}
              {isFa ? 'در انتظار تأیید:' : 'Pending ACK:'} {webrtcDiagnostics?.pendingAckCount ?? 0}
            </div>
            {webrtcDiagnostics && (
              <div className="text-[10px] font-mono-tabular text-[var(--vr-muted)]">
                PCs active/created/closed: {webrtcDiagnostics.activePeerConnectionCount}/
                {webrtcDiagnostics.totalCreatedPeerConnections}/{webrtcDiagnostics.totalClosedPeerConnections} · Reconnects:{' '}
                {webrtcDiagnostics.reconnectionCount}
              </div>
            )}
          </Card>

          <Card padding="sm" className="space-y-1.5 text-xs">
            <div className="text-[var(--vr-muted)] font-medium flex items-center gap-1.5">
              <Mic className="w-3.5 h-3.5 text-[var(--vr-accent)]" />
              <span>{isFa ? 'وضعیت دستگاه محلی' : 'Local Capture Tracks'}</span>
            </div>
            <div className="font-semibold">
              {isFa ? 'میکروفون:' : 'Mic:'} {micEnabled ? (isFa ? 'روشن' : 'On') : isFa ? 'بسته' : 'Muted'} ({localAudioTrackState}
              {localAudioTrackEnabled !== null ? `, enabled=${String(localAudioTrackEnabled)}` : ''})
            </div>
            <div className="text-[11px] text-[var(--vr-muted)]">
              {isFa ? 'دوربین:' : 'Cam:'} {camEnabled && !audioOnly ? (isFa ? 'روشن' : 'On') : isFa ? 'بسته' : 'Off'} ({localVideoTrackState}
              {localVideoTrackEnabled !== null ? `, enabled=${String(localVideoTrackEnabled)}` : ''})
            </div>
          </Card>

          <Card padding="sm" className="space-y-2 text-xs">
            <div className="text-[var(--vr-muted)] font-medium flex items-center gap-1.5">
              <Radio className="w-3.5 h-3.5 text-[var(--vr-accent)]" />
              <span>{isFa ? 'پروفایل مصرف پهنای باند' : 'Bandwidth Profile'}</span>
            </div>
            <PerformanceModeSelect compact />
          </Card>
        </div>

        {/* In-Room Live Device Switcher */}
        <Card padding="sm" className="space-y-2.5">
          <div className="text-xs font-semibold text-[var(--vr-ink)]">
            {isFa ? 'تغییر مستقیم میکروفون، دوربین و بلندگو داخل اتاق' : 'In-Room Device Selection'}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[11px] text-[var(--vr-muted)] mb-1">
                {isFa ? 'میکروفون' : 'Microphone'}
              </label>
              <Select
                aria-label="In-room Microphone"
                selectSize="sm"
                value={selectedMicId}
                onChange={(e) => onSelectMicId(e.target.value)}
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
              <label className="block text-[11px] text-[var(--vr-muted)] mb-1">
                {isFa ? 'دوربین' : 'Camera'}
              </label>
              <Select
                aria-label="In-room Camera"
                selectSize="sm"
                value={selectedCamId}
                onChange={(e) => onSelectCamId(e.target.value)}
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
              <label className="block text-[11px] text-[var(--vr-muted)] mb-1">
                {isFa ? 'بلندگو / خروجی صدا' : 'Speaker Output'}
              </label>
              <Select
                aria-label="In-room Speaker"
                selectSize="sm"
                value={selectedSpeakerId}
                onChange={(e) => onSelectSpeakerId(e.target.value)}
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
        </Card>

        {/* Per-Peer Telemetry */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span>
              {isFa
                ? `وضعیت همتایان متصل (${webrtcDiagnostics?.peers.length ?? 0})`
                : `Peer Connection Diagnostics (${webrtcDiagnostics?.peers.length ?? 0})`}
            </span>
            {iceDiagnostics && (
              <span className="text-[11px] text-[var(--vr-muted)] font-normal">
                UDP: {iceDiagnostics.supportsUdpRelay ? '✓' : '—'} · TCP: {iceDiagnostics.supportsTcpRelay ? '✓' : '—'} · TLS:{' '}
                {iceDiagnostics.supportsTlsRelay ? '✓' : '—'}
              </span>
            )}
          </div>

          {!webrtcDiagnostics || webrtcDiagnostics.peers.length === 0 ? (
            <Card padding="sm" className="text-xs text-[var(--vr-muted)] text-center py-4">
              {isFa
                ? 'در حال حاضر همتای فعالی در همین اتاق/گروه متصل نیست.'
                : 'No active remote peers in your current room or breakout.'}
            </Card>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {webrtcDiagnostics.peers.map((peer) => {
                const displayLabel = isHostOrMod
                  ? participantNameMap.get(peer.targetKey) || peer.participantId
                  : peer.participantId;
                const isHealthy =
                  peer.connectionState === 'connected' &&
                  (peer.iceConnectionState === 'connected' || peer.iceConnectionState === 'completed');
                const audioTel = remoteAudioTelemetry[peer.targetKey];
                const videoTel = remoteVideoTelemetry[peer.targetKey];
                return (
                  <Card key={peer.targetKey} padding="sm" className="space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {isHealthy ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-[var(--vr-success)] shrink-0" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 text-[var(--vr-warning)] shrink-0" />
                        )}
                        <span className="font-semibold truncate">{displayLabel}</span>
                        <span className="text-[11px] text-[var(--vr-muted)] font-mono-tabular">
                          ({peer.role} · gen#{peer.generation}
                          {peer.remotePcGen > 0 ? `/r#${peer.remotePcGen}` : ''})
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge tone={isHealthy ? 'success' : peer.connectionState === 'failed' ? 'danger' : 'warning'}>
                          PC: {peer.connectionState}
                        </StatusBadge>
                        <StatusBadge
                          tone={
                            peer.iceConnectionState === 'connected' || peer.iceConnectionState === 'completed'
                              ? 'success'
                              : 'neutral'
                          }
                        >
                          ICE: {peer.iceConnectionState}
                        </StatusBadge>
                        {peer.stats?.selectedCandidatePair && (
                          <StatusBadge tone={peer.stats.usingTurnRelay ? 'primary' : 'neutral'}>
                            {peer.stats.usingTurnRelay
                              ? 'TURN Relay'
                              : `Path: ${peer.stats.localCandidateType ?? 'unknown'}`}
                          </StatusBadge>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] text-[var(--vr-muted)]">
                      <div>
                        Signaling: <strong className="text-[var(--vr-ink)]">{peer.signalingState}</strong>
                      </div>
                      <div>
                        SDP L/R:{' '}
                        <strong className="text-[var(--vr-ink)]">
                          {peer.localDescription.type ?? 'none'}/{peer.remoteDescription.type ?? 'none'}
                        </strong>
                      </div>
                      <div>
                        Audio TX/RX:{' '}
                        <strong className="text-[var(--vr-ink)]">
                          {peer.audioSender.trackState}/{peer.audioReceiver.trackState}
                        </strong>
                      </div>
                      <div>
                        Video TX/RX:{' '}
                        <strong className="text-[var(--vr-ink)]">
                          {peer.videoSender.trackState}/{peer.videoReceiver.trackState}
                        </strong>
                      </div>
                    </div>

                    {peer.stats && (
                      <div className="text-[11px] font-mono-tabular text-[var(--vr-muted)] bg-[var(--vr-surface-subtle)] rounded-[var(--vr-radius-sm)] px-2.5 py-1.5 flex flex-wrap gap-x-4 gap-y-1">
                        <span>
                          Audio In: {peer.stats.audioInPackets ?? 'N/A'} pkt ({peer.stats.audioInKbps !== null ? `${peer.stats.audioInKbps} kbps` : 'N/A'})
                        </span>
                        <span>
                          Video In: {peer.stats.videoInPackets ?? 'N/A'} pkt ({peer.stats.videoInKbps !== null ? `${peer.stats.videoInKbps} kbps` : 'N/A'}
                          {peer.stats.videoResolution ? ` · ${peer.stats.videoResolution}` : ''})
                        </span>
                        <span>
                          Out A/V: {peer.stats.audioOutPackets ?? 'N/A'}/{peer.stats.videoOutPackets ?? 'N/A'} pkt
                        </span>
                        <span>
                          RTT: {peer.stats.rttMs !== null ? `${peer.stats.rttMs} ms` : 'N/A'} · Loss:{' '}
                          {peer.stats.packetLossPct !== null ? `${peer.stats.packetLossPct}%` : 'N/A'}
                        </span>
                        <span>
                          Playback/Frames: {audioTel?.playbackActive ? 'Audio OK' : 'Audio idle'} /{' '}
                          {videoTel?.framesRenderedVerified ? `${videoTel.videoWidth}x${videoTel.videoHeight}` : '0 frames'}
                        </span>
                      </div>
                    )}

                    {(peer.lastError || peer.warnings.length > 0) && (
                      <div className="text-[11px] text-[var(--vr-warning)] space-y-0.5">
                        {peer.lastError && <div>{peer.lastError}</div>}
                        {peer.warnings.map((w, idx) => (
                          <div key={idx}>• {w}</div>
                        ))}
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
};
