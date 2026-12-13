import React from 'react';
import { Hand, Mic, MicOff, RefreshCw } from 'lucide-react';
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
  }) => {
    const isFa = locale === 'fa';
    const isReconnecting = !isMe && p.connectionStatus === 'reconnecting';
    const hasLiveLocalVideo = Boolean(localStream?.getVideoTracks().some((tr) => tr.readyState === 'live'));
    const hasLiveRemoteVideo = Boolean(remoteStream?.getVideoTracks().some((tr) => tr.readyState === 'live'));
    const showLocalCam = isMe && camEnabled && !audioOnly && hasLiveLocalVideo;
    const showRemoteCam =
      !isMe && !isReconnecting && !audioOnly && hasLiveRemoteVideo && (Boolean(p.videoEnabled) || Boolean(p.screenSharing));

    return (
      <div
        className={`relative min-h-0 min-w-0 w-full h-full rounded-[14px] overflow-hidden bg-[var(--meeting-surface,#17151D)] border flex items-center justify-center transition-colors ${
          isSpeaking
            ? 'border-emerald-400/90 ring-1 ring-emerald-400/60'
            : p.role === 'host'
              ? 'border-[var(--vornroom-primary,#935073)]/45'
              : 'border-[var(--meeting-border,rgba(245,241,246,0.09))]'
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
            className="w-full h-full object-contain scale-x-[-1]"
          />
        ) : showRemoteCam && remoteStream ? (
          <RemoteVideo
            participantKey={p.participantKey}
            stream={remoteStream}
            diagnosticsActive={diagnosticsActive}
            onVideoTelemetry={onVideoTelemetry}
          />
        ) : (
          <div className="flex flex-col items-center gap-1.5 text-[var(--meeting-text,#F5F1F6)] px-2 text-center">
            <div
              className={`${
                compact ? 'w-10 h-10 text-sm' : 'w-14 h-14 text-lg'
              } rounded-full bg-[var(--vornroom-plum,#502D55)] text-white border border-white/15 flex items-center justify-center font-semibold select-none`}
            >
              {p.displayName.slice(0, 1)}
            </div>
            {!compact && (
              <span className="text-[11px] text-[var(--meeting-muted,#A49BAA)] inline-flex items-center gap-1">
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
            <span className="text-[var(--meeting-text,#F5F1F6)] text-base font-semibold -rotate-12">{watermarkName}</span>
          </div>
        )}

        <div
          className={`absolute ${
            compact ? 'bottom-1.5 start-1.5 end-1.5 text-[11px]' : 'bottom-2.5 start-2.5 end-2.5 text-xs'
          } flex items-center justify-between gap-1 text-[var(--meeting-text,#F5F1F6)] pointer-events-none`}
        >
          <div className="px-2 py-0.5 rounded-[8px] bg-[#101014]/75 border border-white/10 flex items-center gap-1.5 min-w-0">
            {p.role === 'host' && !compact && (
              <span className="text-[#E3BED1] font-medium shrink-0">{isFa ? 'مدرس · ' : 'Host · '}</span>
            )}
            <span className="truncate max-w-[120px] font-medium">{p.displayName}</span>
            {p.handRaised && <Hand className="w-3 h-3 text-amber-300 shrink-0" />}
          </div>
          <div
            className={`${
              compact ? 'h-6 w-6' : 'h-7 w-7'
            } rounded-[8px] bg-[#101014]/75 border border-white/10 flex items-center justify-center shrink-0`}
          >
            {(isMe ? micEnabled : p.audioEnabled) ? (
              <Mic className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <MicOff className="w-3.5 h-3.5 text-rose-400" />
            )}
          </div>
        </div>
      </div>
    );
  },
);

ParticipantTile.displayName = 'ParticipantTile';
