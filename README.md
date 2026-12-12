# VornRoom

Persian-first (RTL) platform for online classes, webinars and live meetings: React 19 + Vite front end, Express + WebSocket back end, PostgreSQL via Drizzle, Firebase Auth, and peer-to-peer WebRTC rooms.

## Stack

| Layer | Technology |
| --- | --- |
| Front end | React 19, TypeScript, Vite 8, Tailwind CSS v4, `motion`, `lucide-react` |
| Back end | Express 4, `ws`, `tsx`, `compression` |
| Data | PostgreSQL + Drizzle ORM / Drizzle Kit |
| Auth | Firebase Authentication (client) + Firebase Admin (server) |
| Media | WebRTC full mesh (STUN), FFmpeg for recording processing |

## Repository layout

```
src/
  components/     UI screens and shared components
  context/        app-wide providers (auth, platform state)
  lib/            Firebase, WebRTC crypto, performance engine, helpers
  server/         Express routes, WebSocket gateway, security, seed data
  db/             Drizzle schema, client and drizzle-kit config
  shared/         types shared by client and server
  middleware/     server middleware
public/assets/    optimized static images and icons served at /assets
drizzle/          SQL migrations
docs/             architecture/security/performance documentation
```

## Local development

Requirements: Node.js 24.12.0+, npm, and a PostgreSQL database (for DB-backed features).

```bash
npm install            # .npmrc already sets legacy-peer-deps
cp .env.example .env   # then fill in the values you need
npm run dev            # Express + Vite middleware on http://localhost:3000
```

Other scripts:

```bash
npm run build      # production build to dist/
npm run start      # production server (expects dist/ and NODE_ENV=production)
npm run lint       # TypeScript check (tsc --noEmit)
npm run db:push    # push src/db/schema.ts to the database (drizzle-kit)
npm run bootstrap:admin  # create the first super admin (SUPER_ADMIN_* env or --username/--password)
npm run clean      # remove build output
```

## Environment variables

Only the ones you use are required. `DATABASE_URL` is preferred; the `SQL_*` variables are a fallback.

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | yes (or complete `SQL_*`) | PostgreSQL connection string |
| `DATABASE_SSL` | no | `true`/`false`; inferred from the URL when omitted |
| `SQL_HOST`, `SQL_PORT`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD` | fallback | Used when `DATABASE_URL` is absent |
| `PORT` | platform | HTTP port; defaults to `3000` |
| `NODE_ENV` | yes in production | Must be `production` so the server serves `dist/` |
| `STORAGE_DIR` | no | Filesystem root for uploads/recordings; defaults to `./storage` |
| `APP_URL` | yes | Public base URL used in links, CORS-sensitive flows and payment callbacks |
| `ZARINPAL_MERCHANT_ID` | yes in production | 36-character Zarinpal merchant ID; without it paid checkout is disabled |
| `ZARINPAL_SANDBOX` | no | `true` routes gateway calls to Zarinpal's sandbox |
| `PAYMENT_SIMULATION` | no | Set to `false` to disable the local fake checkout outside production |
| `ROOM_TOKEN_SECRET` | yes | Signs room access tokens |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | required for Firebase Admin token verification on Railway | Full Firebase service-account JSON; alternatively set both `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY` |
| `GEMINI_API_KEY` | optional | Google GenAI features |
| `SMS_PROVIDER_API_KEY`, `EMAIL_PROVIDER_API_KEY` | optional | OTP / email delivery |
| `WEBHOOK_SIGNING_SECRET` | optional | Outbound webhook signatures |
| `SUPER_ADMIN_USERNAME`, `SUPER_ADMIN_PASSWORD` | recommended | The server creates this super admin automatically on first boot (username: 3-40 chars `a-z 0-9 . _ -` (reserved names and repeated punctuation are blocked); password: 10+ chars with letters and digits). Also used by `npm run bootstrap:admin` |
| `SUPER_ADMIN_RESET_PASSWORD` | no | Set to `true` for one deploy to overwrite that super admin's password from `SUPER_ADMIN_PASSWORD` (and sign out its sessions). Remove it afterwards |
| `BOOTSTRAP_SETUP_SECRET` | required for production first-admin web setup | Random secret of at least 32 characters; environment-based Superadmin bootstrap does not remove the protected fallback setup route |
| `WEBHOOK_SECRET_KEY` | required to create webhooks | Stable key of at least 32 characters used to encrypt webhook secrets at rest; keep it unchanged while encrypted webhook secrets exist |
| `SUPER_ADMIN_DISPLAY_NAME`, `SUPER_ADMIN_EMAIL` | no | Optional profile fields for the auto-created super admin |
| `TURN_URLS` + (`TURN_USERNAME` + `TURN_CREDENTIAL` or `TURN_SECRET`) | strongly recommended | TURN relay for WebRTC (e.g. `turn:turn.example.com:3478,turns:turn.example.com:5349?transport=tcp`). Use `TURN_SECRET` for coturn HMAC-SHA1 ephemeral REST credentials. Without TURN, strict mobile/corporate NATs may fail to connect |
| `STUN_URLS`, `ICE_SERVERS_JSON` | no | Override the default STUN list, or provide a complete ICE server list as JSON |
| `REDIS_URL` | required for >1 replica | Redis connection string (`redis://` or `rediss://`) for cross-instance WebSocket signaling pub/sub. Keep Railway replicas at `1` when unset |
| `FFMPEG_PATH` | no | Override the FFmpeg binary (defaults to system FFmpeg) |

`firebase-applet-config.json` supplies the public Firebase client configuration. Firebase Admin uses Application Default Credentials when available, or `FIREBASE_SERVICE_ACCOUNT_JSON` (recommended on Railway); this is a private service-account key and must never be committed to the repository.

## Deploying to Railway

The repository ships with `railway.json` and `nixpacks.toml`, so a Railway service only needs environment variables and a database.

1. Create a Railway project and add a **PostgreSQL** service.
2. Add the app service from this repository. Railway builds with Nixpacks: `npm ci` → `npm run build`, then starts `npm run start`.
3. Set the environment variables listed above on the app service:
   - `DATABASE_URL` — reference the Postgres plugin variable, e.g. `${{Postgres.DATABASE_URL}}`.
   - `NODE_ENV=production`
   - `APP_URL` — the public Railway domain (`https://<service>.up.railway.app`).
   - `ZARINPAL_MERCHANT_ID` — your Zarinpal merchant ID. Register these callback URLs in the Zarinpal panel: `${APP_URL}/api/payments/zarinpal/org` for plan upgrades and `${APP_URL}/api/payments/zarinpal/webinar` for webinar tickets.
   - `ROOM_TOKEN_SECRET`; configure `FIREBASE_SERVICE_ACCOUNT_JSON` (Firebase Admin service-account JSON) when using Firebase sign-in/token verification; the public client configuration is read from `firebase-applet-config.json`. Add any optional providers you use.
   - `DATABASE_SSL=true` if your Postgres connection requires TLS.
4. Before each deploy Railway runs `npx drizzle-kit push --config=src/db/drizzle.config.ts` (see `railway.json`). The destructive `--force` option is deliberately disabled; if Drizzle detects a destructive schema change, review the prompt/output and handle that change explicitly instead of dropping data silently.
5. Health checks use `/api/health`, which checks PostgreSQL readiness and returns `503` when the database is unavailable. The lightweight `/api/health/live` endpoint remains available for liveness-only monitoring.
6. Add a **Volume** mounted at `/data` and set `STORAGE_DIR=/data` so uploads and recordings survive redeploys. Without a volume, Railway's filesystem is ephemeral.

Railway terminates TLS at its proxy; the Express server already trusts the proxy and sets HSTS when `NODE_ENV=production`.

### Live PDF presentation and annotations

- Presenters can upload multiple PDFs from the room Files panel (25 MB maximum per file). Drag-and-drop is supported; unsupported file types and oversized files are rejected before upload, and the server validates the file signature too.
- A room-shared PDF can be started as a live presentation. The active document and page are stored on the session and synchronized to everyone in the room over the existing WebSocket connection.
- PDF pages are rendered in each participant's browser with the pinned `pdfjs-dist` version. The annotation layer reuses the room whiteboard tools (pen, highlighter, shapes, text, eraser, undo and clear) and scales against a document-relative canvas so annotations stay aligned across different screen sizes.
- Final annotation operations are persisted in PostgreSQL in `whiteboard_operations`, scoped by `document_asset_id` and `page_index`. A transaction-scoped advisory lock serializes operation sequence assignment when multiple people draw simultaneously. In-progress strokes and laser pointers are temporary live events; finished strokes and text remain after page changes or reconnects.
- Only the host/moderator starts, closes or changes the shared presentation page. Participants with whiteboard permission can annotate; other participants see the shared annotations without editing controls.
- Set `STORAGE_DIR=/data` and attach a persistent Railway Volume at `/data`. PDFs are stored in the file storage volume rather than PostgreSQL; PostgreSQL stores asset metadata, presentation state and annotation operations.

### Deployment notes

- `tsx` is a production dependency because the server runs TypeScript directly (`npm run start`).
- Static `dist/assets/*` responses are cached immutably; `index.html` is always revalidated.
- WebSocket clients use the same origin and port as the HTTP server, so no extra Railway service or port is needed.
- **Railway WebSocket & TURN scaling**: Keep the Railway app service at **1 replica** unless `REDIS_URL` is configured (see `docs/webrtc-architecture.md`), and provision a TURN relay (`TURN_URLS` + `TURN_SECRET`) for reliable NAT traversal across cellular/corporate networks. Note that P2P full mesh is best suited for small rooms (~4–6 active video peers); see `docs/webrtc-architecture.md` for the SFU migration plan.
- FFmpeg is provided by Nixpacks; the bundled `ffmpeg-static` binary is a fallback.

## Documentation

- `docs/webrtc-architecture.md` — WebRTC signaling, deterministic negotiation, TURN provisioning, Railway single/multi-replica WebSocket architecture, and P2P-to-SFU migration plan.
- `docs/handoff.md` — full architecture, API, WebSocket, database and design-system reference.
- `docs/walkthrough.md` — security architecture and hardening summary.
- `docs/performance/` — performance audit and measured results.
- `docs/security/AUDIT.md` — security audit.
- `docs/CHANGES.md` — change log (legacy, encoding may be broken).
