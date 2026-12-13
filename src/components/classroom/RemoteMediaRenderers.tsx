import React, { useEffect, useRef } from 'react';
import type { RemoteAudioPlaybackTelemetry, RemoteVideoRenderTelemetry } from './ConnectionDiagnosticsPanel.tsx';

interface RemoteVideoProps {
  participantKey: string;
  stream: MediaStream;
  diagnosticsActive: boolean;
  onVideoTelemetry: (participantKey: string, telemetry: RemoteVideoRenderTelemetry | null) => void;
}

export const RemoteVideo: React.FC<RemoteVideoProps> = React.memo(
  ({ participantKey, stream, diagnosticsActive, onVideoTelemetry }) => {
    const ref = useRef<HTMLVideoElement | null>(null);

    useEffect(() => {
      const el = ref.current;
      if (!el) return;
      if (el.srcObject !== stream) {
        el.srcObject = stream;
      }

      const emitTelemetry = () => {
        if (!diagnosticsActive) return;
        const quality =
          typeof el.getVideoPlaybackQuality === 'function' ? el.getVideoPlaybackQuality() : null;
        const totalFrames = quality ? quality.totalVideoFrames : null;
        const width = el.videoWidth > 0 ? el.videoWidth : null;
        const height = el.videoHeight > 0 ? el.videoHeight : null;
        onVideoTelemetry(participantKey, {
          elementAttached: true,
          paused: el.paused,
          videoWidth: width,
          videoHeight: height,
          totalVideoFrames: totalFrames,
          framesRenderedVerified: Boolean((width && height) || (totalFrames !== null && totalFrames > 0)),
          updatedAt: new Date().toISOString(),
        });
      };

      const ensurePlay = () => {
        void el.play().catch(() => {});
        if (diagnosticsActive) emitTelemetry();
      };
      ensurePlay();

      const videoTracks = stream.getVideoTracks();
      for (const tr of videoTracks) {
        tr.addEventListener('unmute', ensurePlay);
      }
      stream.addEventListener('addtrack', ensurePlay);

      let pollId: number | null = null;
      if (diagnosticsActive) {
        el.addEventListener('loadeddata', emitTelemetry);
        el.addEventListener('playing', emitTelemetry);
        el.addEventListener('resize', emitTelemetry);
        pollId = window.setInterval(() => {
          if (!document.hidden) emitTelemetry();
        }, 2000);
      }

      return () => {
        if (pollId !== null) window.clearInterval(pollId);
        for (const tr of videoTracks) {
          tr.removeEventListener('unmute', ensurePlay);
        }
        stream.removeEventListener('addtrack', ensurePlay);
        if (diagnosticsActive) {
          el.removeEventListener('loadeddata', emitTelemetry);
          el.removeEventListener('playing', emitTelemetry);
          el.removeEventListener('resize', emitTelemetry);
          onVideoTelemetry(participantKey, null);
        }
        el.srcObject = null;
      };
    }, [participantKey, stream, diagnosticsActive, onVideoTelemetry]);

    return (
      <video
        ref={ref}
        data-remote-video={participantKey}
        autoPlay
        playsInline
        muted
        className="w-full h-full object-contain bg-[#120F17]"
      />
    );
  },
);

RemoteVideo.displayName = 'RemoteVideo';

interface RemoteAudioProps {
  participantKey: string;
  stream: MediaStream;
  speakerId?: string;
  diagnosticsActive: boolean;
  onElement: (participantKey: string, element: HTMLAudioElement | null) => void;
  onPlaybackStateChange: (participantKey: string, blocked: boolean) => void;
  onAudioTelemetry: (participantKey: string, telemetry: RemoteAudioPlaybackTelemetry | null) => void;
}

export const RemoteAudio: React.FC<RemoteAudioProps> = React.memo(
  ({
    participantKey,
    stream,
    speakerId,
    diagnosticsActive,
    onElement,
    onPlaybackStateChange,
    onAudioTelemetry,
  }) => {
    const ref = useRef<HTMLAudioElement | null>(null);

    useEffect(() => {
      const el = ref.current as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | null;
      if (!el) return;
      onElement(participantKey, el);
      if (el.srcObject !== stream) {
        el.srcObject = stream;
      }
      if (speakerId && typeof el.setSinkId === 'function') {
        void el.setSinkId(speakerId).catch(() => {});
      }

      let isBlocked = false;
      const emitTelemetry = () => {
        if (!diagnosticsActive) return;
        const liveAudioCount = stream.getAudioTracks().filter((t) => t.readyState === 'live').length;
        const active = Boolean(
          liveAudioCount > 0 && !isBlocked && !el.paused && !el.muted && el.volume > 0,
        );
        onAudioTelemetry(participantKey, {
          elementAttached: true,
          paused: el.paused,
          muted: el.muted,
          volume: el.volume,
          readyState: el.readyState,
          autoplayBlocked: isBlocked,
          playbackActive: active,
          updatedAt: new Date().toISOString(),
        });
      };

      const audioTracks = stream.getAudioTracks();
      const tryPlay = () => {
        if (stream.getAudioTracks().filter((t) => t.readyState === 'live').length === 0) {
          isBlocked = false;
          onPlaybackStateChange(participantKey, false);
          emitTelemetry();
          return;
        }
        void el
          .play()
          .then(() => {
            isBlocked = false;
            onPlaybackStateChange(participantKey, false);
            emitTelemetry();
          })
          .catch(() => {
            isBlocked = true;
            onPlaybackStateChange(participantKey, true);
            emitTelemetry();
          });
      };

      tryPlay();
      for (const tr of audioTracks) {
        tr.addEventListener('unmute', tryPlay);
      }
      stream.addEventListener('addtrack', tryPlay);
      document.addEventListener('pointerdown', tryPlay);
      document.addEventListener('keydown', tryPlay);

      if (diagnosticsActive) {
        el.addEventListener('playing', emitTelemetry);
        el.addEventListener('pause', emitTelemetry);
        el.addEventListener('volumechange', emitTelemetry);
        el.addEventListener('waiting', emitTelemetry);
      }

      return () => {
        for (const tr of audioTracks) {
          tr.removeEventListener('unmute', tryPlay);
        }
        stream.removeEventListener('addtrack', tryPlay);
        document.removeEventListener('pointerdown', tryPlay);
        document.removeEventListener('keydown', tryPlay);
        if (diagnosticsActive) {
          el.removeEventListener('playing', emitTelemetry);
          el.removeEventListener('pause', emitTelemetry);
          el.removeEventListener('volumechange', emitTelemetry);
          el.removeEventListener('waiting', emitTelemetry);
          onAudioTelemetry(participantKey, null);
        }
        onPlaybackStateChange(participantKey, false);
        el.srcObject = null;
        onElement(participantKey, null);
      };
    }, [participantKey, stream, speakerId, diagnosticsActive, onElement, onPlaybackStateChange, onAudioTelemetry]);

    return (
      <audio
        ref={(el) => {
          ref.current = el;
          onElement(participantKey, el);
        }}
        data-remote-audio={participantKey}
        autoPlay
        className="hidden"
      />
    );
  },
);

RemoteAudio.displayName = 'RemoteAudio';
