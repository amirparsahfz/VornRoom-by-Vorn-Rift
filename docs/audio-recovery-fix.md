# Audio track recovery fix

## Scope

This change targets a failure mode where the local camera/video track remains live while the microphone/audio track has ended or is missing. The previous in-room bootstrap treated either live track as proof that media was ready and returned early, so a healthy video track could prevent microphone reacquisition.

## Changes

- Media bootstrap now checks audio and video tracks independently.
- A missing microphone can be reacquired without stopping a healthy camera track; a missing camera can be reacquired without stopping a healthy microphone track.
- Existing live tracks are reconciled with the current user mute/camera state and synchronized to the RTC engine.
- Ended audio tracks update local microphone state and publish the unavailable media state to the room.
- The microphone control uses the actual live/enabled MediaStreamTrack state rather than relying only on possibly stale React state.
- When the microphone is re-enabled and its track is missing, a new audio track is requested and synchronized with existing peer senders.
- Replaced audio tracks are removed before being stopped; ended-event handlers ignore tracks that are no longer part of the current local stream.

## Validation status

- TypeScript transpile/parser checks: passed for `LiveRoom.tsx`, `webrtcManager.ts`, and `ws.ts`.
- Full TypeScript type-check and production build: not verified in this environment because project dependencies were not installed; `npm install` timed out and `node_modules` was unavailable.
- Real two-browser microphone transmission test: not available in this environment and must be performed after deployment.

This patch does not modify WebRTC signaling, ICE/TURN configuration, server presence, database schemas, or room permissions.
