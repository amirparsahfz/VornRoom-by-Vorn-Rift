# Security Summary

VornRoom handles multi-tenant organization workspaces, real-time audio/video rooms, Toman webinar ticketing, file sharing, session recordings, and outbound webhook integrations. Below is a summary of the security architecture and final hardening applied across transport, data access, media processing, and deployment:

1. **Tenant & Session Isolation (Access Control Hardening)**
   - Workspace routes resolve organization membership and verify exact `sessionId` → `organizationId` and `breakoutRoomId` → `sessionId` ownership before reading or mutating invitations, attendance corrections, webinar coupons, or breakout room assignments.
   - Room operations require signed HMAC-SHA256 room tokens (`x-room-token`) bound to `sessionId`, `organizationId`, and `participantId`, verified in constant time (`crypto.timingSafeEqual`).
   - WebSocket upgrades validate request origins against `APP_URL` / localhost rules (`verifyClient`), enforce a 256 KB message payload cap, rate-limit chat bursts, validate `wb:op` action types and page bounds (`0..9`), and restrict WebRTC `webrtc:signal` relays to verified active peers inside the same room.

2. **Client-Side End-to-End Session Encryption (AES-256-GCM + DTLS-SRTP)**
   - WebRTC peer media streams negotiate DTLS-SRTP transport encryption with deterministic 6-character Short Authentication Strings (SAS) computed over the room session context (`src/lib/roomCrypto.ts`).
   - Participants can lock a session with an optional shared room passphrase to derive a 256-bit **AES-256-GCM** key (`PBKDF2-SHA256`, 100,000 iterations, session-scoped salt):
     - Room chat messages are encrypted client-side (`e2ee:v1:<iv>:<ciphertext>`) before crossing WebSockets or touching persistence, so plaintext stays hidden from observers without the key.
     - Supported Chromium browsers attach WebRTC Encoded Media Transforms (`createEncodedStreams`) to encrypt/decrypt outgoing and incoming media frames with the shared AES-GCM key.

3. **Outbound Webhook SSRF & Transport Protection**
   - Webhook registration (`POST /api/orgs/:orgId/webhooks`) and delivery (`dispatchWebhookEvent`) enforce strict HTTPS URLs, forbid embedded credentials, resolve hostnames via DNS (`node:dns/promises`), and block loopback (`127.0.0.0/8`, `::1`), RFC1918 private subnets, link-local / cloud metadata (`169.254.0.0/16`), CGNAT (`100.64.0.0/10`), IPv6 ULA (`fc00::/7`), and IPv4-mapped IPv6 addresses (`::ffff:...`).
   - Webhook requests disable automatic HTTP redirects (`redirect: 'error'`) and attach HMAC-SHA256 payload signatures (`X-VornRoom-Signature`).

4. **Upload, Transcoding & HTTP Header Hardening**
   - Media uploads inspect binary container magic headers (`%PDF`, PNG, JPEG, WebP, MP4 `ftyp`, WebM `0x1A45DFA3`) and confine all disk paths inside `STORAGE_ROOT` via `resolveSafeStoragePath`.
   - Recording stop transcodes uploads through `execFile` (`ffmpeg` without shell interpolation) into sandboxed H.264/AAC `.mp4` files with `+faststart`, served alongside `X-Content-Type-Options: nosniff` and sandbox CSP headers for inline assets.
   - Express removes `X-Powered-By` and adds `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, scoped `Permissions-Policy`, and production HSTS.

---

## PoC Verification

All checks were executed against the compiled TypeScript codebase, live Express server on port `3000`, and real PostgreSQL database after final changes:

1. **Persian Spelling Audit (`بلیت` → `بلیط`)**
   - Command: `grep -rn 'بلیت' src/ index.html handoff.md || echo "ZERO_MATCHES"`
   - Output: `ZERO_MATCHES`
   - API Check (`GET /api/public/plans`): returned `بلیط‌فروشی وبینار و تیم‌های چندمدرسی` and `0` matches for `بلیت`.

2. **MP4 Recording Transcode Verification**
   - Synthetic WebM media (`320x240` VP8 video + Vorbis audio) passed through `transcodeVideoBufferToMp4(webm, 'test-rec-1', '/tmp/vorn_out.mp4')`.
   - Output: `MP4 sizeBytes: 14044 ftyp header: ftyp detected: { valid: true, mime: 'video/mp4' }`

3. **SSRF DNS/IP Guard Verification**
   - Executed `assertSafeWebhookUrl` against internal and insecure targets:
     - `https://127.0.0.1:3000/hook` → blocked (`true`)
     - `https://169.254.169.254/latest/meta-data/` → blocked (`true`)
     - `https://[::1]/hook` → blocked (`true`)
     - `http://example.com/hook` → blocked (`true`)

4. **Health, Security Headers & 404 Routing**
   - `GET /api/health` → `200 OK`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `{"ok":true,"service":"vornroom","db":"connected"}`.
   - `GET /api/does-not-exist` → `404` JSON `{"error":"API endpoint not found"}`.
   - SPA unknown routes and invalid `/room/` paths resolve to `NotFoundPage`.

5. **Build & Type Verification**
   - `npm run build` (`compile_applet`) succeeded cleanly.
   - `tsc --noEmit` (`lint_applet`) exited with code `0` and zero warnings/errors.
