import React from 'react';
import { Hand, Maximize2, Mic, MicOff, Minimize2, RefreshCw } from 'lucide-react';
import type { RoomParticipant } from '../../shared/types.ts';
import type { RemoteVideoRenderTelemetry } from './ConnectionDiagnosticsPanel.tsx';
import { RemoteVideo } from './RemoteMediaRenderers.tsx';

interface ParticipantTileProps {
  participant: RoomParticipant;
  isMe: boolean;
  isSpeaking: boolean;
  compact?: boolean;
  locale: 'fa' | 'en';
  micEnabled: boolean;
  camEnabled: boolean;
  audioOnly: boolean;
  localStream: MediaStream | null;
  remoteStream?: MediaStream;
  watermarkName?: string;
  diagnosticsActive: boolean;
  localVideoRef: React.MutableRefObject<HTMLVideoElement | null>;
  onVideoTelemetry: (participantKey: string, telemetry: RemoteVideoRenderTelemetry | null) => void;
  showExpandToggle?: boolean;
  isExpanded?: boolean;
  onToggleExpand?: () => void;
}

export const ParticipantTile: React.FC<ParticipantTileProps> = React.memo(
  ({
    participant: p,
    isMe,
    isSpeaking,
    compact = false,
    locale,
    micEnabled,
    camEnabled,
    audioOnly,
    localStream,
    remoteStream,
    watermarkName,
    diagnosticsActive,
    localVideoRef,
    onVideoTelemetry,
    showExpandToggle = false,
    isExpanded = false,
    onToggleExpand,
  }) => {
    const isFa = locale === 'fa';
    const isReconnecting = !isMe && p.connectionStatus === 'reconnecting';
    const hasLiveLocalVideo = Boolean(localStream?.getVideoTracks().some((tr) => tr.readyState === 'live'));
    const hasLiveRemoteVideo = Boolean(remoteStream?.getVideoTracks().some((tr) => tr.readyState === 'live'));
    const showLocalCam = isMe && camEnabled && !audioOnly && hasLiveLocalVideo;
    const showRemoteCam =
      !isMe && !isReconnecting && !audioOnly && hasLiveRemoteVideo && (Boolean(p.videoEnabled) || Boolean(p.screenSharing));

    const micIsOn = isMe ? micEnabled : Boolean(p.audioEnabled);

    return (
      <div
        className={`participant-view relative min-h-0 min-w-0 w-full h-full rounded-[20px] overflow-hidden bg-[var(--meeting-surface-card,#191521)] border flex items-center justify-center transition-[border-color,box-shadow] duration-150 ${
          isSpeaking
            ? 'border-[var(--vornroom-primary,#A855F7)] ring-2 ring-[var(--vornroom-primary,#A855F7)]/55 shadow-[0_0_24px_rgba(168,85,247,0.22)]'
            : p.role === 'host'
              ? 'border-[var(--vornroom-plum,#7135A5)]/60'
              : 'border-[var(--meeting-border,rgba(187,165,204,0.12))]'
        }`}
      >
        {showLocalCam ? (
          <video
            ref={(el) => {
              localVideoRef.current = el;
              if (el && localStream && el.srcObject !== localStream) {
                el.srcObject = localStream;
              }
            }}
            autoPlay
            playsInline
            muted
            className="w-full h-full object-cover scale-x-[-1]"
          />
        ) : showRemoteCam && remoteStream ? (
          <RemoteVideo
            participantKey={p.participantKey}
            stream={remoteStream}
            diagnosticsActive={diagnosticsActive}
            onVideoTelemetry={onVideoTelemetry}
          />
        ) : (
          <div className="camera-placeholder flex flex-col items-center justify-center gap-3 text-[var(--meeting-text,#F5F1F8)] px-2 text-center">
            <div
              className={`${
                compact ? 'w-11 h-11 text-sm' : 'speaker-avatar'
              } rounded-full bg-[var(--vornroom-plum,#7135A5)]/85 text-white border border-[var(--meeting-lavender,#BBA5CC)]/25 flex items-center justify-center font-semibold select-none shadow-sm`}
            >
              {p.displayName.slice(0, 1).toUpperCase()}
            </div>
            {!compact && (
              <span className="text-[11px] text-[var(--meeting-muted,#A69BAC)] inline-flex items-center gap-1">
                {isReconnecting ? (
                  <>
                    <RefreshCw className="w-3 h-3 animate-spin text-amber-300" />
                    <span>{isFa ? 'در حال اتصال مجدد…' : 'Reconnecting…'}</span>
                  </>
                ) : p.audioEnabled ? (
                  isFa ? 'فقط صدا' : 'Audio'
                ) : isFa ? (
                  'دوربین بسته'
                ) : (
                  'Camera off'
                )}
              </span>
            )}
          </div>
        )}

        {watermarkName && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-10 select-none">
            <span className="text-[var(--meeting-text,#F5F1F8)] text-base font-semibold -rotate-12">{watermarkName}</span>
          </div>
        )}

        {/* Bottom-start clean name + mic badge matching showcase */}
        <div
          className={`absolute ${
            compact ? 'bottom-1.5 start-1.5 end-1.5 text-[11px]' : 'bottom-2.5 start-2.5 end-2.5 text-xs'
          } flex items-center justify-between gap-1.5 text-[var(--meeting-text,#F5F1F8)] pointer-events-none`}
        >
          <div className="px-2 py-1 rounded-[9px] bg-[#0B0910]/80 border border-white/10 flex items-center gap-1.5 min-w-0 max-w-full">
            {micIsOn ? (
              <Mic className="w-3 h-3 text-[var(--meeting-success,#34D399)] shrink-0" />
            ) : (
              <MicOff className="w-3 h-3 text-[var(--meeting-danger,#F05270)] shrink-0" />
            )}
            {p.role === 'host' && !compact && (
              <span className="text-[var(--meeting-lavender,#BBA5CC)] font-medium shrink-0">{isFa ? 'مدرس ·' : 'Host ·'}</span>
            )}
            <span className="truncate max-w-[120px] font-medium">{p.displayName}</span>
            {p.handRaised && <Hand className="w-3 h-3 text-amber-300 shrink-0" />}
          </div>

          {showExpandToggle && onToggleExpand && (
            <button
              type="button"
              onClick={onToggleExpand}
              aria-label={isExpanded ? (isFa ? 'کوچک‌نمایی صحنه' : 'Exit expanded stage') : isFa ? 'بزرگ‌نمایی صحنه' : 'Expand speaker stage'}
              className="pointer-events-auto min-w-[44px] min-h-[44px] -m-1.5 p-1.5 inline-flex items-center justify-center cursor-pointer"
            >
              <span className="h-8 w-8 rounded-[9px] bg-[#0B0910]/80 border border-white/15 flex items-center justify-center hover:bg-white/15 transition-colors">
                {isExpanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              </span>
            </button>
          )}
        </div>
      </div>
    );
  },
);

ParticipantTile.displayName = 'ParticipantTile';
