# VornRoom WebRTC Audio/Video & Signaling Architecture

This document explains how real-time WebRTC audio, video, screen sharing, signaling, TURN relay traversal, and Railway scaling operate in VornRoom, as well as the scaling limits of peer-to-peer mesh and the migration path to a Selective Forwarding Unit (SFU).

---

## 1. Signaling Lifecycle & Collision-Free Negotiation (`src/lib/webrtcManager.ts`)

### Deterministic Initial Offer Ownership
For any two joined, online participants in the same room/breakout with keys `A` and `B` (`A !== B`):
- **Initiator (`shouldInitiate = myKey < targetKey`)**: creates the initial `RTCPeerConnection`, adds `audio` and `video` transceivers (`sendrecv`), and initiates the initial SDP offer via the serialized negotiation queue.
- **Responder (`!shouldInitiate`, `polite = myKey > targetKey`)**: suppresses any initial `onnegotiationneeded` offer while `!initialNegotiationComplete`, accepts the incoming remote offer, applies queued ICE candidates, and replies with an SDP answer.

### Serialized Negotiation Queue & Perfect Negotiation
- Every local `createOffer()` and every incoming `webrtc:signal` (`offer`, `answer`, `candidate`, `endOfCandidates`) executes strictly in order inside `state.chain`.
- Simultaneous renegotiation collisions use W3C Perfect Negotiation:
  - Polite peer (`myKey > targetKey`) performs explicit rollback (`setLocalDescription({ type: 'rollback' })`) before applying the incoming offer.
  - Impolite peer (`myKey < targetKey`) ignores colliding offers (`ignoreOffer = true`) while its own offer is in flight.
- Every `RTCPeerConnection` has a monotonically increasing `generation` (`pcGen`), included in outbound signals so signals from closed or replaced connections are discarded rather than corrupting active negotiations.

### Reliable Outbound Signaling Queue
- If the WebSocket is temporarily disconnected or reconnecting, `WebRtcRoomEngine` queues outbound SDP/ICE messages in a bounded FIFO queue (max 200 items, evicting oldest ICE candidates before ever dropping an SDP offer/answer).
- Each signal carries a unique `signalId`. The server acknowledges delivery (`webrtc:signal_ack`) or reports rejection (`webrtc:signal_rejected`: `peer_offline`, `breakout_mismatch`, `not_joined`, `session_closed`).
- Queued signals are flushed in FIFO order upon WebSocket reconnect if their `pcGen` matches the active connection.

### Breakout Room Isolation
- **Server enforcement (`src/server/ws.ts`)**: `webrtc:signal` verifies in PostgreSQL that both sender and target are `status === 'joined'` in the same `sessionId` and share the exact same `breakoutRoomId` (or both `null` for the main room). Cross-breakout signals are rejected with `breakout_mismatch`.
- **Client enforcement**: breakout transitions trigger immediate `breakout:sync` broadcasts; peers immediately drop all PeerConnections outside their active `breakoutRoomId`.

---

## 2. TURN Server Provisioning Guide (`src/server/ice.ts`)

WebRTC connections between participants behind symmetric NATs, cellular carriers (4G/LTE/5G), or strict corporate/university firewalls require a TURN relay. STUN alone cannot establish media in these topologies.

### Recommended Option A: Ephemeral TURN REST Credentials (`coturn` + `TURN_SECRET`)
1. Deploy `coturn` on a dedicated VM/VPS with a public static IPv4/IPv6 address and open ports:
   - `3478/udp` and `3478/tcp` (STUN/TURN)
   - `443/tcp` or `5349/tcp` (TURNS over TLS for restrictive TLS-only firewalls)
   - UDP media relay range (e.g. `49152-65535/udp`)
2. Configure `/etc/turnserver.conf`:
   ```ini
   listening-port=3478
   tls-listening-port=5349
   use-auth-secret
   static-auth-secret=<STRONG_RANDOM_SECRET>
   realm=turn.yourdomain.com
   cert=/etc/letsencrypt/live/turn.yourdomain.com/fullchain.pem
   pkey=/etc/letsencrypt/live/turn.yourdomain.com/privkey.pem
   no-loopback-peers
   no-multicast-peers
   ```
3. Set VornRoom environment variables (server-side only, never exposed in frontend code):
   ```env
   TURN_URLS=turn:turn.yourdomain.com:3478?transport=udp,turn:turn.yourdomain.com:3478?transport=tcp,turns:turn.yourdomain.com:5349?transport=tcp
   TURN_SECRET=<STRONG_RANDOM_SECRET>
   TURN_TTL_SECONDS=43200
   ```
   The server generates short-lived HMAC-SHA1 credentials per participant (`<unix-expiry>:<participantKey>`). `TURN_SECRET` never leaves the server.

### Option B: Static Credentials or Managed TURN JSON
- Static credentials: set `TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL`.
- Managed provider (Metered, Twilio, Cloudflare Calls, Xirsys): set `ICE_SERVERS_JSON` with the provider's JSON array of STUN/TURN entries (`urls`, `username`, `credential`).

When no TURN server is configured, `/api/rooms/:sessionId/ice-servers`, `/api/health/live`, and the in-room Connection Diagnostics Panel surface the explicit warning:
> `TURN relay is not configured. Some networks may not establish media connections.`

---

## 3. Railway Environment Variables & Single-Replica vs Multi-Replica WebSocket Scaling

### Exact Railway Production Variables
| Variable | Required? | Purpose |
|---|---|---|
| `DATABASE_URL` | Required | PostgreSQL connection string |
| `ROOM_TOKEN_SECRET` | Required | Signs room & WebSocket join tokens |
| `TURN_URLS` + `TURN_SECRET` (or `TURN_USERNAME` + `TURN_CREDENTIAL`, or `ICE_SERVERS_JSON`) | Required for NAT/firewall reliability | Enables UDP, TCP, and TLS TURN relay |
| `STUN_URLS` | Optional | Custom STUN URLs (defaults to Google STUN) |
| `TURN_TTL_SECONDS` | Optional | Short-lived REST credential TTL (`60`–`86400`, default `43200`) |
| `REDIS_URL` | Required ONLY if replicas > 1 | Enables cross-instance WebSocket signaling Pub/Sub |

### Architecture Modes (`src/server/signalingBus.ts` + `src/server/ws.ts`)
- **Single-Instance Mode (default when `REDIS_URL` is unset)**:
  - All active WebSocket clients and presence states live in memory in the Node.js process.
  - **Requirement**: On Railway, the app service **must run with 1 replica** when `REDIS_URL` is not configured. Scaling horizontally without `REDIS_URL` splits room participants across processes so WebSocket signals fail to reach peers on other replicas.
- **Multi-Instance Mode (when `REDIS_URL` is set)**:
  - `src/server/signalingBus.ts` connects to Redis (`redis://` or `rediss://`) via a zero-dependency RESP2 Pub/Sub client on channel `vornroom:ws:signaling:v1`.
  - Room broadcasts, participant-targeted `webrtc:signal` packets, kicks, room closes, and presence updates synchronize across all Node.js replicas automatically.
  - Note: Local-instance in-memory state (`createInMemoryDatabase`) is only for local development when `DATABASE_URL` is absent; production multi-replica deployments must use PostgreSQL + `REDIS_URL`.

You can inspect the active signaling and TURN status at `/api/health/live`, `/api/health`, and `/api/admin/health`.

---

## 4. P2P Mesh Limits & SFU Migration Architecture Plan (LiveKit / mediasoup)

### Current P2P Full-Mesh Topology Limits
In VornRoom's current peer-to-peer mesh topology, every participant uploads and downloads separate RTP streams directly with every other joined participant in the same room/breakout (`N - 1` peer connections per user):
- **Practical ceiling**: reliable up to **~4–6 simultaneous video publishers** (or ~8–12 mostly audio participants depending on client CPU and residential uplink bandwidth).
- Above ~6 active cameras, client upstream bandwidth (`(N - 1) * bitrate`) and video encoding CPU saturate mobile devices and laptops.

### Target SFU Architecture (Recommended Next Stage for Large Classes & Webinars)
To support 25–500+ participants reliably without client uplink exhaustion, introduce a Selective Forwarding Unit (SFU) such as **LiveKit** or **mediasoup**:

1. **Control Plane Integration (`src/server/routes.ts`)**:
   - Add a `MEDIA_TOPOLOGY=mesh|sfu` feature flag or per-session threshold (`template === 'webinar'` or `participants > 6`).
   - Issue scoped SFU room join JWTs from `/api/rooms/:sessionId/join` (or `/sfu-token`) mapped from existing `roomToken` roles (`host`, `moderator`, `participant`, `guest`) and `breakoutRoomId` (each breakout maps to an isolated SFU room `${sessionId}:${breakoutRoomId}`).
2. **Client Transport Abstraction (`src/lib/webrtcManager.ts`)**:
   - Keep `LiveRoom.tsx` decoupled behind an interface (`MediaRoomAdapter`) implemented by both `WebRtcRoomEngine` (P2P mesh) and a future `SfuRoomAdapter` (LiveKit SDK or mediasoup-client).
   - Host moderation (`mute_all`, `force_mute`, `force_cam`, `remove`) updates both DB state and the SFU server track-mute API.
3. **Server-Side Recording & Simulcast**:
   - In SFU mode, publishers send 1 multi-layer simulcast stream (`low`/`med`/`high`) to the SFU, and the SFU forwards only the needed resolution to each subscriber's viewport.
   - Server-side egress (LiveKit Egress or GStreamer/FFmpeg RTP ingest) replaces client-side `MediaRecorder` for reliable full-class recordings.
