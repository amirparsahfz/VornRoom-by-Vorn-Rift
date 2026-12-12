import React, { useMemo } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Download,
  Mic,
  Radio,
  RefreshCw,
  Server,
  ShieldAlert,
  Volume2,
  Wifi,
  WifiOff,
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

interface ConnectionDiagnosticsPanelProps {
  open: boolean;
  onClose: () => void;
  locale: 'fa' | 'en';
  isHostOrMod: boolean;
  wsStatus: 'connecting' | 'connected' | 'reconnecting' | 'disconnected';
  audioOnly: boolean;
  micEnabled: boolean;
  camEnabled: boolean;
  localAudioTrackState: 'live' | 'ended' | 'none';
  localVideoTrackState: 'live' | 'ended' | 'none';
  deviceWarning: string;
  audioPlaybackBlocked: boolean;
  onResumeAudio: () => void;
  iceDiagnostics: IceServerDiagnostics | null;
  signalingStatus: SignalingHealthSummary | null;
  webrtcDiagnostics: WebRtcEngineDiagnostics | null;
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
  onRefreshDiagnostics: () => void;
}

export const ConnectionDiagnosticsPanel: React.FC<ConnectionDiagnosticsPanelProps> = ({
  open,
  onClose,
  locale,
  isHostOrMod,
  wsStatus,
  audioOnly,
  micEnabled,
  camEnabled,
  localAudioTrackState,
  localVideoTrackState,
  deviceWarning,
  audioPlaybackBlocked,
  onResumeAudio,
  iceDiagnostics,
  signalingStatus,
  webrtcDiagnostics,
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

  const participantNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of participants) {
      map.set(p.participantKey, p.displayName);
    }
    return map;
  }, [participants]);

  const handleExportSafeJson = () => {
    const safeReport = {
      exportedAt: new Date().toISOString(),
      environment: {
        secureContext: typeof window !== 'undefined' ? window.isSecureContext : false,
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
      },
      websocket: {
        status: wsStatus,
        outboundQueueLength: webrtcDiagnostics?.outboundQueueLength ?? 0,
        pendingAckCount: webrtcDiagnostics?.pendingAckCount ?? 0,
      },
      signalingArchitecture: signalingStatus
        ? {
            mode: signalingStatus.mode,
            redisConfigured: signalingStatus.redisConfigured,
            connected: signalingStatus.connected,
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
            warnings: iceDiagnostics.warnings,
          }
        : null,
      localMedia: {
        audioOnly,
        micEnabled,
        camEnabled,
        localAudioTrackState,
        localVideoTrackState,
        audioPlaybackBlocked,
        deviceWarning: deviceWarning || null,
      },
      networkSummary: webrtcDiagnostics
        ? {
            peerCount: webrtcDiagnostics.peerCount,
            totalDownKbps: webrtcDiagnostics.totalDownKbps,
            avgRttMs: webrtcDiagnostics.avgRttMs,
            maxLossPct: webrtcDiagnostics.maxLossPct,
          }
        : null,
      peers: isHostOrMod
        ? (webrtcDiagnostics?.peers ?? []).map((p) => ({
            peerKey: p.targetKey,
            generation: p.generation,
            role: p.role,
            polite: p.polite,
            signalingState: p.signalingState,
            iceGatheringState: p.iceGatheringState,
            iceConnectionState: p.iceConnectionState,
            connectionState: p.connectionState,
            queuedRemoteCandidatesCount: p.queuedRemoteCandidatesCount,
            iceRestartAttempts: p.iceRestartAttempts,
            recreateAttempts: p.recreateAttempts,
            recoveryExhausted: p.recoveryExhausted,
            remoteAudioTrack: p.remoteAudioTrack,
            remoteVideoTrack: p.remoteVideoTrack,
            stats: p.stats,
            warnings: p.warnings,
          }))
        : [],
    };

    const blob = new Blob([JSON.stringify(safeReport, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `vornroom-diagnostics-${Date.now()}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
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
                {signalingStatus.mode === 'redis_pubsub' ? 'Redis Pub/Sub' : 'Single-Instance Signaling'}
              </StatusBadge>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="xs"
              leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={onRefreshDiagnostics}
            >
              {isFa ? 'به‌روزرسانی' : 'Refresh'}
            </Button>
            <Button
              variant="primary"
              size="xs"
              leftIcon={<Download className="w-3.5 h-3.5" />}
              onClick={handleExportSafeJson}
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
                    سرور TURN روی سرور تنظیم نشده است؛ در شبکه‌های دارای فایروال یا NAT سخت، برقراری صدا و تصویر ممکن است نیاز به TURN داشته باشد.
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

        {/* Overview Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Card padding="sm" className="space-y-1.5 text-xs">
            <div className="text-[var(--vr-muted)] font-medium flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-[var(--vr-accent)]" />
              <span>{isFa ? 'کیفیت شبکه و صف سیگنال' : 'Network & Signaling Queue'}</span>
            </div>
            <div className="font-mono-tabular font-semibold">
              {webrtcDiagnostics
                ? `${webrtcDiagnostics.totalDownKbps} kbps · ${webrtcDiagnostics.avgRttMs} ms RTT · ${webrtcDiagnostics.maxLossPct}% loss`
                : '—'}
            </div>
            <div className="text-[11px] text-[var(--vr-muted)]">
              {isFa ? 'صف ارسال:' : 'Outbound queue:'} {webrtcDiagnostics?.outboundQueueLength ?? 0} ·{' '}
              {isFa ? 'در انتظار تأیید:' : 'Pending ACK:'} {webrtcDiagnostics?.pendingAckCount ?? 0}
            </div>
          </Card>

          <Card padding="sm" className="space-y-1.5 text-xs">
            <div className="text-[var(--vr-muted)] font-medium flex items-center gap-1.5">
              <Mic className="w-3.5 h-3.5 text-[var(--vr-accent)]" />
              <span>{isFa ? 'وضعیت دستگاه محلی' : 'Local Capture Tracks'}</span>
            </div>
            <div className="font-semibold">
              {isFa ? 'میکروفون:' : 'Mic:'} {micEnabled ? (isFa ? 'روشن' : 'On') : isFa ? 'بسته' : 'Muted'} ({localAudioTrackState})
            </div>
            <div className="text-[11px] text-[var(--vr-muted)]">
              {isFa ? 'دوربین:' : 'Cam:'} {camEnabled && !audioOnly ? (isFa ? 'روشن' : 'On') : isFa ? 'بسته' : 'Off'} ({localVideoTrackState})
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

        {/* Per-Peer Telemetry (Host / Moderator detailed diagnostics) */}
        {isHostOrMod ? (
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
                  const name = participantNameMap.get(peer.targetKey) || peer.targetKey;
                  const isHealthy = peer.connectionState === 'connected' && (peer.iceConnectionState === 'connected' || peer.iceConnectionState === 'completed');
                  return (
                    <Card key={peer.targetKey} padding="sm" className="space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          {isHealthy ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-[var(--vr-success)] shrink-0" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5 text-[var(--vr-warning)] shrink-0" />
                          )}
                          <span className="font-semibold truncate">{name}</span>
                          <span className="text-[11px] text-[var(--vr-muted)] font-mono-tabular">
                            ({peer.role} · gen#{peer.generation})
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge tone={isHealthy ? 'success' : peer.connectionState === 'failed' ? 'danger' : 'warning'}>
                            PC: {peer.connectionState}
                          </StatusBadge>
                          <StatusBadge tone={peer.iceConnectionState === 'connected' || peer.iceConnectionState === 'completed' ? 'success' : 'neutral'}>
                            ICE: {peer.iceConnectionState}
                          </StatusBadge>
                          {peer.stats && (
                            <StatusBadge tone={peer.stats.usingTurnRelay ? 'primary' : 'neutral'}>
                              {peer.stats.usingTurnRelay ? 'TURN Relay' : `Path: ${peer.stats.localCandidateType}`}
                            </StatusBadge>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] text-[var(--vr-muted)]">
                        <div>
                          Signaling: <strong className="text-[var(--vr-ink)]">{peer.signalingState}</strong>
                        </div>
                        <div>
                          Audio RX:{' '}
                          <strong className="text-[var(--vr-ink)]">
                            {peer.remoteAudioTrack.hasTrack
                              ? `${peer.remoteAudioTrack.readyState}${peer.remoteAudioTrack.muted ? ' (muted)' : ''}`
                              : 'none'}
                          </strong>
                        </div>
                        <div>
                          Video RX:{' '}
                          <strong className="text-[var(--vr-ink)]">
                            {peer.remoteVideoTrack.hasTrack
                              ? `${peer.remoteVideoTrack.readyState}${peer.remoteVideoTrack.muted ? ' (muted)' : ''}`
                              : 'none'}
                          </strong>
                        </div>
                        <div>
                          Restarts: <strong className="text-[var(--vr-ink)]">{peer.iceRestartAttempts}/{peer.recreateAttempts}</strong>
                        </div>
                      </div>

                      {peer.stats && (
                        <div className="text-[11px] font-mono-tabular text-[var(--vr-muted)] bg-[var(--vr-surface-subtle)] rounded-[var(--vr-radius-sm)] px-2.5 py-1.5 flex flex-wrap gap-x-4 gap-y-1">
                          <span>Audio In: {peer.stats.audioInPackets} pkt ({peer.stats.audioInKbps} kbps)</span>
                          <span>Video In: {peer.stats.videoInPackets} pkt ({peer.stats.videoInKbps} kbps{peer.stats.videoResolution ? ` · ${peer.stats.videoResolution}` : ''})</span>
                          <span>Out A/V: {peer.stats.audioOutPackets}/{peer.stats.videoOutPackets} pkt</span>
                          <span>RTT: {peer.stats.rttMs} ms · Loss: {peer.stats.packetLossPct}%</span>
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
        ) : (
          <Card padding="sm" className="text-xs text-[var(--vr-muted)]">
            {isFa
              ? 'جزئیات کامل همتایان برای مدرس و ناظر جلسه قابل مشاهده است. می‌توانید خروجی JSON وضعیت اتصال خود را برای پشتیبانی ارسال کنید.'
              : 'Detailed per-peer diagnostics are shown to hosts and moderators. You can export your safe local diagnostics JSON for support.'}
          </Card>
        )}
      </div>
    </Modal>
  );
};
