# VornRoom — Engineering & AI Handoff Specification

> **Purpose of this document:** Complete architectural, database, API, WebSocket, frontend, security, and design-system reference so any AI agent or senior engineer can immediately maintain, debug, extend, or scale **VornRoom**.

---

## 1. Product Overview

**VornRoom** is a multi-tenant, Persian-first (RTL default + English LTR toggle) live online learning, webinar, and team-meeting SaaS platform supporting up to **100 participants per room**, **Toman (تومان)** currency formatting, **Jalali (`jalaali-js`)** calendar formatting, interactive whiteboard collaboration, breakout rooms, server-timestamped attendance analytics, manual browser recording, and consent-gated Gemini AI transcription/summarization.

- **Brand Name:** `VornRoom` (luxury cursive wordmark rendered via `.font-vorn-wordmark` in `Pinyon Script` / `Cormorant Garamond`, wrapped in `dir="ltr"` so it stays upright and symmetrical in RTL Persian layouts).
- **Default Locale & Direction:** `fa` (`dir="rtl"`), switchable live to `en` (`dir="ltr"`).
- **Theme System:** Light (`#F8F4E9` Ivory Dusk canvas) & Dark (`#160A1A` Deep Plum Night canvas) via Tailwind v4 `@custom-variant dark (&:where(.dark, .dark *));` controlled by `<html class="dark">`.

---

## 2. Tech Stack & Dependencies (`package.json`)

- **Frontend:** React `^19.0.1`, TypeScript `^7.0.2`, Vite `^8.3.0`, Tailwind CSS v4 (`@tailwindcss/vite ^4.3.3`), `motion/react` (`motion ^12.23.24`), `lucide-react` (`^0.546.0`), `jalaali-js` (`^2.0.1`), `firebase` (`^13.5.0`).
- **Backend:** Express `^4.21.2` (`server.ts` entrypoint on port `3000`, mounting Vite middleware in dev), WebSockets via `ws` (`^8.23.2`), `tsx` (`^4.21.0`), `multer` (`^2.5.0`) for multipart uploads, `exceljs` (`^4.4.0`) for attendance XLSX exports.
- **Database & ORM:** PostgreSQL (Cloud SQL, provisioned in `us-west2`) via `pg` (`^8.23.1`) + `drizzle-orm` (`^0.45.4`) + `drizzle-kit` (`^0.31.11`).
- **Auth & AI:** `firebase-admin` (`^14.6.0`) for Firebase ID token verification + `@google/genai` (`^3.9.0`) for audio transcription and structured post-session analysis.

### NPM Scripts
- `npm run dev` — Starts `tsx server.ts` (Express + WebSocket `/ws` + Vite middleware on port 3000; HMR disabled via `DISABLE_HMR` compatibility).
- `npm run build` — Runs `vite build` to output static bundle in `dist/`.
- `npm run start` — Runs `tsx server.ts` (`NODE_ENV=production` serves `dist/`).
- `npm run lint` — Runs `tsc --noEmit`.

---

## 3. Environment & Runtime Provisioning

Defined in `.env.example` (never hardcode secrets or expose keys to browser):
- `GEMINI_API_KEY`: Server-side secret injected via AI Studio Secrets / environment for `@google/genai`.
- `APP_URL`: Public service URL.
- `ROOM_TOKEN_SECRET`: Secret for HMAC-SHA256 room tokens and signed asset/recording download tokens (dev fallback exists in `src/server/security.ts`).
- `WEBHOOK_SIGNING_SECRET`: Secret for signing outbound LMS webhooks (`X-VornRoom-Signature`, `X-VornRoom-Event`).
- `DATABASE_URL` / Cloud SQL connection env vars used by `src/db/index.ts` and `src/db/drizzle.config.ts`.
- `firebase-applet-config.json`: Client Firebase Web config (in project root, loaded by `src/lib/firebase.ts`).
- **Local Disk Storage:** Uploaded PDFs, images, organization logos, and WebM recordings are stored under `./storage` (`STORAGE_ROOT` in `src/server/security.ts`).

---

## 4. Repository File Map

```text
/server.ts                          # HTTP server + Express + WS gateway + Vite/dist serving (port 3000)
/firebase-applet-config.json        # Firebase client config
/index.html                         # Fonts (Vazirmatn, Plus Jakarta Sans, JetBrains Mono, Pinyon Script, Cormorant Garamond) & meta
/src/index.css                      # Violet Dusk theme variables, .fv-glass layers, .vd-btn-primary, .vd-orb-a/b/c, .font-vorn-wordmark
/src/main.tsx                       # React mount
/src/App.tsx                        # Client router (/ , /classes, /webinars, /pricing, /help, /about, /dashboard, /room/:id)

/src/db/
  drizzle.config.ts                 # Drizzle Kit config
  index.ts                          # PostgreSQL Pool & Drizzle client instance
  schema.ts                         # 28 PostgreSQL tables + relations

/src/middleware/
  auth.ts                           # requireAuth & optionalAuth (Firebase Admin token check + auto user upsert; 1st user = super admin)

/src/server/
  routes.ts                         # Complete REST API (~3,100 lines)
  ws.ts                             # Real-time WebSocket gateway (/ws?token=...)
  security.ts                       # HMAC room/download tokens, scrypt passcodes, sha256 API keys, MIME magic-byte check, path traversal & SSRF guards
  seed.ts                           # Plans seeding, default org/roles bootstrap on first sign-in
  gemini.ts                         # Consent-gated Gemini transcription & structured JSON analysis

/src/shared/
  capabilities.ts                   # 25 RBAC capabilities, 4 permission groups, 5 built-in roles, 4 session templates, 7 room tools
  i18n.ts                           # COPY.fa / COPY.en strings, Toman/Number/Jalali-DateTime/Duration formatters
  types.ts                          # Shared TS interfaces for frontend & API payloads

/src/lib/
  firebase.ts                       # Firebase Auth initialization, Google OAuth popup signIn, authFetch() wrapper
  firebase-admin.ts                 # Server-side Firebase Admin initialization

/src/context/
  AppContext.tsx                    # Global auth, profile, activeOrg, locale (fa/en), theme (light/dark/system), SPA navigation

/src/components/
  PublicLayout.tsx                  # Sticky Violet Dusk glass header, ambient orbs, layoutId nav underline, mobile drawer, footer
  PublicPages.tsx                   # Home, Classes, Webinars, Pricing (skeleton + period pill), Help (feedback votes), About/Contact
  AuthAndOnboarding.tsx             # Spring glass Google Sign-In modal + Post-login workspace creation form
  OrganizerDashboard.tsx            # 8-tab multi-tenant console (Sessions, Members/CSV, Roles/RBAC, Attendance/Charts, Recordings/AI, Billing Sandbox, API/Audit, Super Admin)
  LiveRoom.tsx                      # Pre-join device test, waiting lobby, active room stage (Video mesh / Whiteboard / PDF-Image viewer), 7 side drawers, bottom dock
  WhiteboardCanvas.tsx              # Multi-page HTML5 canvas (Pen, Eraser, Line, Arrow, Rect, Ellipse, Diamond, Text RTL/LTR, Select/Move, Laser, Grid, Backdrop PDF/Image, PNG export)
```

---

## 5. Database Schema (28 PostgreSQL Tables — `src/db/schema.ts`)

| # | Table | Purpose |
|---|---|---|
| 1 | `users` | Authenticated platform users (`uid`, `email`, `displayName`, `preferredLocale`, `preferredTheme`, `isSuperAdmin`) |
| 2 | `identity_provider_accounts` | Linked OAuth provider subjects |
| 3 | `plans` | Subscription tiers (`free`, `pro`, `institute`) with Toman pricing & seat/member/storage/AI quotas |
| 4 | `organizations` | Multi-tenant workspaces (`name`, `slug`, `workspaceType`, `logoUrl`, `emergencyDisabled`, `ownerUserId`) |
| 5 | `roles` | Built-in (`isSystem: true`) and custom org RBAC roles with `capabilities: string[]` |
| 6 | `organization_memberships` | Org members, pending email invites, role FK, tags, status, expiration |
| 7 | `sessions` | Live rooms (`template`: `class`/`webinar`/`meeting`/`hybrid`, `joinPolicy`, `passwordHash`, `maxParticipants`, `enabledTools` JSON, `aiConsentEnabled`, `status`) |
| 8 | `session_participants` | Active/waiting/removed room participants (`role`, `roomCapabilities`, `handRaised`, `micMutedByHost`, `camDisabledByHost`, `canDrawWhiteboard`, `breakoutRoomId`) |
| 9 | `invitations` | Session-level email/SMS invite tokens (`token`, `revoked`, `deliveryStatus`) |
| 10 | `attendance_segments` | Server-timestamped `joinedAt` / `leftAt` intervals per participantKey (auto-opened & closed by WS gateway) |
| 11 | `attendance_corrections` | Audited manual minute deltas with mandatory `reason` and `correctedByUserId` |
| 12 | `breakout_rooms` | Sub-rooms (`name`, `status`, `helpRequested`) |
| 13 | `chat_messages` | Public and optional 1:1 DM messages (`recipientKey`, soft `deleted` moderation flag) |
| 14 | `qa_questions` | Moderated Q&A (`isAnonymous`, `status`: `pending`/`approved`/`answered`/`dismissed`, `upvotes`, `answerText`) |
| 15 | `polls` | Live polls & quick quizzes (`options`, `allowMultiple`, `isQuiz`, `correctOptionIndex`, `timerSeconds`) |
| 16 | `poll_responses` | Participant votes per poll (`selectedIndexes`) |
| 17 | `whiteboard_operations` | Persisted multi-page sequence-ordered vector board ops (`pageIndex`, `seq`, `objectId`, `opType`, `payload`) |
| 18 | `uploaded_assets` | Shared/private PDF & image uploads (`storageKey`, `visibility`, `allowDownload`, `scanStatus`) |
| 19 | `recordings` | Manual WebM recordings (`captureMode`, `status`, `storageKey`, `durationSeconds`, `sizeBytes`) |
| 20 | `ai_artifacts` | Gemini transcripts (`gemini-3.5-transcribe`) & structured JSON summaries (`gemini-4-hydrogen`) |
| 21 | `subscriptions` | Active plan subscription per organization |
| 22 | `payments` | Sandbox Toman billing attempts (`referenceCode`, `status`: `pending`/`verified`/`failed`) |
| 23 | `api_keys` | Hashed `/api/v1/*` keys (`keyPrefix`, `keyHash`, `scopes`, `revokedAt`) |
| 24 | `webhook_endpoints` | Registered LMS webhook URLs with hashed signing secret |
| 25 | `webhook_deliveries` | Outbound webhook delivery log (`statusCode`, `attempts`) |
| 26 | `audit_events` | Immutable security & moderation log (`action`, `targetType`, `metadata`, `correlationId`) |
| 27 | `help_feedback` | Public Help Center helpfulness votes |
| 28 | `contact_inquiries` | Public contact/demo inquiries |

---

## 6. Auth, Multi-Tenancy & 25-Capability RBAC

### Authentication Flow
- **Google OAuth only** via Firebase Client SDK (`src/lib/firebase.ts`).
- `AppContext.signIn()` returns `Promise<boolean>` (`true` on success, `false` on popup closure/error) so `AuthAndOnboarding.tsx` stays open and surfaces real errors instead of auto-closing.
- Backend `requireAuth` (`src/middleware/auth.ts`) verifies Bearer ID tokens via `firebase-admin`, upserts the `users` row, and promotes the **very first user** to `isSuperAdmin: true`.
- Guests can join `guestEnabled` sessions without signing in; guests receive a scoped HMAC `x-room-token` from `POST /api/rooms/:sessionId/join`.

### RBAC (`src/shared/capabilities.ts`)
- **25 granular capabilities** across 4 groups (`sessions`, `moderation`, `operations`, `organization`).
- **5 Built-in roles** seeded per org (`org_owner`, `org_admin`, `instructor`, `moderator`, `participant`), plus custom org roles (`roles.isSystem = false`).
- **4 Session templates:** `class`, `webinar`, `meeting`, `hybrid` (host can switch template live).
- **Emergency Tenant Kill-Switch:** Super Admin can toggle `organizations.emergencyDisabled`, immediately blocking API access, room joins, and WS traffic for that tenant.

---

## 7. Security Controls (`src/server/security.ts` & `routes.ts`)

- **Room Tokens (`x-room-token`)**: HMAC-SHA256 signed JSON payload (`exp`: 4 hours), verified via `crypto.timingSafeEqual`.
- **Download Tokens (`/api/downloads/:token`)**: Short-lived HMAC-signed URLs (5–10 min TTL) for private room assets & recordings.
- **Passcode Hashing**: `crypto.scryptSync` + per-session random salt.
- **API Keys**: `crypto.randomBytes` with `sha256` hash stored in `api_keys.keyHash`; secret returned **once** on creation (`secretOnce`).
- **Upload Hardening**: Multer memory upload + magic-byte signature inspection (`matchesMagicBytes`: PDF `%PDF-`, PNG, JPEG, WebP, WebM `0x1A45DFA3`, UTF-8 CSV/XLSX) + path traversal prevention (`resolveSafeStoragePath` ensures resolved path stays strictly inside `STORAGE_ROOT`).
- **Webhook SSRF Guard**: `isPublicHttpUrl` rejects `localhost`, `127.*`, `10.*`, `192.168.*`, `172.16-31.*`, `169.254.*`, `.local`, `.internal`. Outbound payloads signed with HMAC-SHA256 in `X-VornRoom-Signature`.
- **Rate Limits:** In-memory sliding rate limiter on `/api/public/contact`, `/api/public/help-feedback`, and `/api/rooms/:sessionId/join`.

---

## 8. REST API Surface (`src/server/routes.ts`)

- **Public:** `GET /api/public/plans`, `POST /api/public/contact`, `POST /api/public/help-feedback`, `GET /api/public/help-stats`, `GET /api/public/logos/:filename`
- **User & Orgs:** `GET /api/me`, `PATCH /api/me/preferences`, `POST /api/orgs`, `PATCH /api/orgs/:orgId`, `POST /api/orgs/:orgId/logo`
- **RBAC & Members:** `GET/POST /api/orgs/:orgId/roles`, `DELETE /api/orgs/:orgId/roles/:roleId`, `GET/POST /api/orgs/:orgId/members`, `POST /api/orgs/:orgId/members/import-preview`, `POST /api/orgs/:orgId/members/import-commit`, `PATCH/DELETE /api/orgs/:orgId/members/:memberId`
- **Sessions & Invites:** `GET/POST /api/orgs/:orgId/sessions`, `POST /api/orgs/:orgId/sessions/:sessionId/close`, `GET/POST /api/orgs/:orgId/sessions/:sessionId/invites`, `POST .../invites/:inviteId/revoke`
- **Live Room (`x-room-token`):**
  - `GET /api/rooms/:sessionId/info` (public), `POST /api/rooms/:sessionId/join` (`optionalAuth`), `GET /api/rooms/:sessionId/state`
  - `POST /api/rooms/:sessionId/moderate` (`mute_all`, `admit`, `reject`, `toggle_mute`, `toggle_cam`, `toggle_whiteboard`, `lower_hand`, `remove`, `switch_mode`)
  - `POST /api/rooms/:sessionId/files`, `GET /api/rooms/:sessionId/files/:assetId/signed-url`, `GET /api/downloads/:token`
  - `POST /api/rooms/:sessionId/qa`, `PATCH /api/rooms/:sessionId/qa/:qaId`
  - `POST /api/rooms/:sessionId/polls`, `POST .../vote`, `POST .../close`
  - `POST /api/rooms/:sessionId/breakouts`, `.../assign`, `.../broadcast`, `.../help`, `.../close`
  - `POST /api/rooms/:sessionId/recording/start`, `POST .../recording/stop` (multipart WebM upload)
  - `POST /api/rooms/:sessionId/ai/consent`, `POST .../ai/transcribe` (multipart audio), `POST .../ai/analyze`
- **Org Archive, Attendance, Billing & Developers:**
  - `GET /api/orgs/:orgId/recordings`, `GET .../recordings/:recId/download-url`, `DELETE .../recordings/:recId`
  - `GET /api/orgs/:orgId/ai/artifacts`, `DELETE /api/orgs/:orgId/ai/:artifactId`
  - `GET /api/orgs/:orgId/attendance/overview`, `GET .../sessions/:sessionId/attendance`, `POST .../attendance/correct`, `GET .../attendance/export?format=csv|xlsx`
  - `GET /api/orgs/:orgId/billing`, `POST .../billing/checkout-sandbox`, `POST .../billing/verify-sandbox`
  - `GET/POST/DELETE /api/orgs/:orgId/api-keys`, `POST /api/orgs/:orgId/webhooks`, `GET /api/orgs/:orgId/audit`
- **Platform Admin & Public API v1:** `GET /api/admin/overview`, `POST /api/admin/orgs/:orgId/toggle-emergency`, `GET /api/v1/sessions`, `GET /api/v1/sessions/:sessionId/attendance`

---

## 9. WebSocket Protocol (`/ws?token=<roomToken>`) — `src/server/ws.ts`

- **Connection Lifecycle:** Validates HMAC token + active session + non-disabled org + non-kicked participant. Automatically opens an `attendance_segments` row when `status === 'joined'` and closes `leftAt` on socket disconnect.
- **Client → Server Events:**
  - `media:state` → broadcasts `presence:update`
  - `webrtc:signal` → unicast SDP offer/answer & ICE candidates (`webrtc:signal`)
  - `reaction:send` → broadcasts `reaction:received`
  - `hand:toggle` → updates `session_participants.handRaised` & broadcasts `participants:changed`
  - `chat:send` (400ms per-client rate limit) → inserts into `chat_messages` & broadcasts/unicasts `chat:message`
  - `chat:delete` (moderator/host) → marks `deleted = true` & broadcasts `chat:deleted`
  - `wb:op` → verifies draw permission, assigns monotonic `seq`, inserts into `whiteboard_operations`, broadcasts `wb:op`
  - `wb:draft` → ephemeral live stroke preview broadcast (`wb:draft`)
  - `wb:laser` → ephemeral laser pointer coordinates + author display name (`wb:laser`)
  - `wb:page` (host/moderator) → synced page index broadcast (`wb:page`, clamped `0..9`)
- **Server → Client Notifications:** `participants:changed`, `qa:changed`, `polls:changed`, `breakouts:changed`, `assets:changed`, `session:updated`, `recording:changed`, `ai:consent_changed`, `breakout:announcement`, `moderation:mute_all`, `moderation:force_mute`, `moderation:force_cam`, `room:kicked`, `room:closed`.

---

## 10. Interactive Whiteboard Architecture (`src/components/WhiteboardCanvas.tsx`)

- **Tools:** `select` (drag/move existing objects + delete), `pen`, `highlighter`, `eraser` (stroke hit-test delete), `line`, `arrow`, `rect`, `ellipse`, `diamond`, `text` (inline RTL/LTR floating textarea clamped inside bounds `pctX: 2..72`, `pctY: 2..68`), `laser`.
- **Board Features:**
  - Up to **10 synced pages** (`0..9`); hosts/moderators sync page switches via `wb:page`.
  - Background presets: `blank`, `grid`, `lined`, `dots`, plus **image/slide backdrop upload** (`onUploadBackdrop` -> stored as room asset -> signed URL rendered under vector layer).
  - **Violet Dusk Swatches:** `['#2A152E', '#502D55', '#935073', '#C88A5B', '#16A34A', '#DC2626']`.
  - Undo/Redo stacks per session (`undo` emits tombstone/restore ops), Clear Page, and client-side composite **PNG Export** (`handleExportPng`).

---

## 11. Gemini AI Pipeline (`src/server/gemini.ts`)

1. Host/moderator must explicitly toggle `aiConsentEnabled = true` (`POST /api/rooms/:sessionId/ai/consent`), which sets `aiConsentAt` and shows a continuous privacy banner to everyone in the room (`t.privacyConsentNote`).
2. **Transcription (`POST /api/rooms/:sessionId/ai/transcribe`):** Uses model `'gemini-3.5-transcribe'` with inline base64 audio (`max 15MB`) to produce `[MM:SS]` timestamped segments (`artifactType: 'transcript'`).
3. **Structured Analysis (`POST /api/rooms/:sessionId/ai/analyze`):** Uses model `'gemini-4-hydrogen'` with `responseMimeType: 'application/json'` and strict `responseSchema` (`summary`, `keyTopics`, `decisions`, `actionItems`, `keyDefinitions`, `repeatedQuestionThemes`, `unansweredQuestions`, `draftReport`) strictly grounded in transcript + chat + Q&A (`artifactType: 'summary'`).
4. All AI outputs carry an explicit machine-generated disclaimer (`t.aiMachineNotice`) and can be deleted (`DELETE /api/orgs/:orgId/ai/:artifactId`).

---

## 12. Design System (`src/index.css`)

### 12a. Public site — Hallmark editorial layer ("Ivory Ledger")
- **Locked tokens:** every public-site colour, face and rhythm resolves through the `--color-*`, `--font-*`, `--step-*`, `--radius-*`, `--gutter` and `--measure` variables declared in the `@layer base` token block. A public component must never hardcode a hex/oklch value; a missing value is lifted into the token block as a new named variable first.
- **Genre / theme:** editorial. Display type is `Cormorant Garamond` for Latin, while Persian display runs in `Vazirmatn` 700 (Cormorant has no Arabic glyphs). Body is `Vazirmatn` (fa) / `Plus Jakarta Sans` (ltr); tabular meta and numerals use `JetBrains Mono`.
- **Macrostructure is per-route on purpose:** `/` masthead + numbered ledger + full-bleed plate; `/classes` sticky step rail with an essay column; `/webinars` ticket desk (sticky sidebar + hairline catalog rows); `/pricing` rate-card matrix (a real `<table>` at `≥md`, stacked `<dl>` blocks below); `/help` index column + entry list with live helpfulness counts from `GET /api/public/help-stats`; `/about` letter column + fact stack + plain form. Do not collapse these back into one hero → 3-card → CTA template.
- **Hard rules for this layer:** `html`/`body` use `overflow-x: clip` (never `hidden`, which breaks the sticky header); image tracks use `minmax(0, 1fr)`; display headings carry `overflow-wrap: anywhere; min-width: 0`; no two-line clickable text on mobile; section tags/eyebrows max 1–2 per page and sit above the heading in the same column; no invented metrics, testimonials or logo walls — only facts this codebase can back.
- **Primitives:** `.hl-page` (container + gutter) · `.hl-display` `.hl-headline` `.hl-title` `.hl-lead` `.hl-body` `.hl-meta` `.hl-num` (type) · `.hl-rule` `.hl-rule-strong` `.hl-double-rule` `.hl-row` (rules) · `.hl-btn` `.hl-btn-quiet` `.hl-tab` `.hl-field` `.hl-field-search` (controls) · `.hl-plate` (photographs) · `.hl-panel` `.hl-note` `.hl-link`.
- **Checkout sheet (`/webinars`):** opens from the catalog row or a `?event=<sessionId>` deep link; Escape and the close button both clear the sheet, and the deep link is stripped on close so a refresh does not reopen it.

### 12b. In-app screens — Violet Dusk glass (`--fv-*`, `.fv-glass`, `.vd-btn-primary`)
- Still the system for `OrganizerDashboard`, `LiveRoom`, `WhiteboardCanvas`, `PaletteScrollMenu` and the Super Admin console.
- **Core Palette:**
  - Deep Plum: `#502D55`
  - Violet Dusk Rose: `#935073`
  - Warm Dusk Peach: `#F6DBC0`
  - Warm Ivory Canvas (Light): `#F8F4E9`
  - Deep Plum Night Canvas (Dark): `#160A1A`
- **Glassmorphism Utilities:**
  - `.fv-glass`: Multi-layer linear gradient + `backdrop-filter: blur(22px) saturate(165%)` + crisp inner top highlight (`inset 0 1px 0`) + border `--fv-border`.
  - `.fv-glass-blue`: Secondary rose/peach-tinted frosted glass surface (`blur(20px)`).
  - `.vd-btn-primary`: Plum-to-Rose signature gradient button with diagonal sheen sweep (`::after`).
  - `.vd-surface-input`: Frosted adaptive input/select/textarea with Rose focus ring.
  - `.vd-orb-a`, `.vd-orb-b`, `.vd-orb-c`: GPU `translate3d` floating ambient radial dusk orbs (`@media (prefers-reduced-motion: reduce)` disables all animations).
- **UI & Typography Rules:**
  - Avoid `window.alert`, `window.confirm`, `window.prompt` (sandboxed iframe restriction) — use in-app glass modals instead.
  - Use `.tabular-nums` / `.font-mono-tabular` for timers, seat counts, percentages, and Toman prices.
  - Never change `metadata.json` `"name"` (platform constraint).

---

## 13. Security Hardening, MP4 Pipeline, Room E2EE & Railway.com Deployment

### MP4 Recording Pipeline (`src/server/security.ts`, `src/server/routes.ts`)
- LiveRoom prefers MP4 `MediaRecorder` codecs where supported and uploads recordings to `POST /api/rooms/:sessionId/recording/stop`.
- On the server, `transcodeVideoBufferToMp4()` invokes `ffmpeg` via `execFile` (`FFMPEG_PATH` -> `/usr/bin/ffmpeg` -> `ffmpeg-static` -> `ffmpeg`) with `-c:v libx264 -pix_fmt yuv420p -c:a aac -movflags +faststart` (or fast remux if input already carries `ftyp` MP4 headers) so **every archived recording is saved and downloaded as `.mp4` (`video/mp4`)**.

### Client-Side AES-256-GCM Room E2EE (`src/lib/roomCrypto.ts`, `src/components/LiveRoom.tsx`)
- Inside `LiveRoom`, clicking the header lock badge opens the **Session Security & Encryption** modal showing WebRTC DTLS-SRTP media encryption status and a deterministic **6-character SAS verification code**.
- Setting a shared room E2EE passphrase derives an **AES-256-GCM** key (`PBKDF2-SHA256`, 100k iterations, scoped to `sessionId`) that encrypts chat payloads (`e2ee:v1:<iv>:<ciphertext>`) before sending over WebSocket and attaches **WebRTC Insertable Streams / `RTCRtpScriptTransform`** frame cipher transforms where supported by the browser.

### Custom 404 Page (`src/components/NotFoundPage.tsx`, `src/App.tsx`)
- Unknown SPA paths and invalid `/room/` routes render `NotFoundPage` in the Violet Dusk frosted-glass layout; unknown `/api/*` paths return structured JSON `404 { error: 'API endpoint not found' }`.

### Railway.com Production Setup
- **`railway.json` & `nixpacks.toml`**: Provisions Node.js 22 + `ffmpeg`, runs `npm run build`, executes `npx drizzle-kit push --force` on `preDeployCommand`, starts via `npm run start` (`tsx server.ts`), and probes `/api/health`.
- **`src/db/index.ts` & `drizzle.config.ts`**: Automatically reads `DATABASE_URL` (with smart TLS: off for `localhost`/`.railway.internal`, `{ rejectUnauthorized: false }` for external URLs) and remains compatible with `SQL_*` Cloud SQL env vars.
- **Railway Checklist:**
  1. Attach a Railway **PostgreSQL** service (`DATABASE_URL` is injected automatically).
  2. Set `NODE_ENV=production`, `ROOM_TOKEN_SECRET` (32+ chars), `WEBHOOK_SIGNING_SECRET` (32+ chars), `GEMINI_API_KEY`, and `APP_URL=https://<your-app>.up.railway.app`.
  3. Add `<your-app>.up.railway.app` to **Firebase Console → Authentication → Settings → Authorized domains** so Google OAuth sign-in succeeds in production.
  4. Attach a persistent **Railway Volume** mounted at `/app/storage` if uploaded assets and MP4 recordings should persist across redeployments (or swap `./storage` helpers for S3/R2).

---

## 14. Known MVP Limitations & Scale Roadmap

1. **WebRTC SFU Scaling:** Current video/audio uses a peer-to-peer mesh (`RTCPeerConnection` per peer in `LiveRoom.tsx`) with Google public STUN only. For >10 simultaneous active cameras or users behind symmetric NATs/corporate firewalls, replace P2P signaling with an SFU (**LiveKit** or **mediasoup**) and configure a dedicated **coturn** TURN server.
2. **Real Payment Gateway:** Billing and webinar ticketing use sandbox verification in Toman. Integrate **Zarinpal**, **IdPay**, or **PayPing** server-side authority/verify callbacks for live production payments.
3. **Async Job Queue:** Outbound webhooks (`routes.ts`) and Gemini transcription/analysis currently run inline during the HTTP request. Offload retries and heavy audio transcription to a durable queue (**BullMQ / Redis**).

