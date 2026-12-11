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

Requirements: Node.js 24.12+, npm, and PostgreSQL. Use a real PostgreSQL database for local development and production; the in-memory fallback is development-only and is not suitable for validating persistence or realtime behavior.

```bash
npm ci                 # install the exact package-lock.json dependency tree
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
| `DATABASE_URL` | yes (or `SQL_*`) | PostgreSQL connection string |
| `DATABASE_SSL` | no | `true`/`false`; inferred from the database host when omitted. Remote hosts use verified TLS by default; localhost and Railway private-network hosts do not |
| `SQL_HOST`, `SQL_PORT`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD`, `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD` | fallback | Used when `DATABASE_URL` is absent |
| `PORT` | platform | HTTP port; defaults to `3000` |
| `NODE_ENV` | yes in production | Must be `production` so the server serves `dist/` |
| `STORAGE_DIR` | no | Filesystem root for uploads/recordings; defaults to `./storage` |
| `APP_URL` | yes | Public base URL used in links, CORS-sensitive flows and payment callbacks |
| `ZARINPAL_MERCHANT_ID` | yes in production | 36-character Zarinpal merchant ID; without it paid checkout is disabled |
| `ZARINPAL_SANDBOX` | no | `true` routes gateway calls to Zarinpal's sandbox |
| `PAYMENT_SIMULATION` | no | Set to `false` to disable the local fake checkout outside production |
| `ROOM_TOKEN_SECRET` | yes | Signs room access tokens |
| `FIREBASE_API_KEY` | yes | Firebase client API key |
| `GEMINI_API_KEY` | optional | Google GenAI features |
| `SMS_PROVIDER_API_KEY`, `EMAIL_PROVIDER_API_KEY` | optional | OTP / email delivery |
| `WEBHOOK_SIGNING_SECRET` | optional | Fallback key for outbound webhook signatures |
| `WEBHOOK_SECRET_KEY` | required to create webhooks | Stable secret of at least 32 characters used to encrypt webhook signing secrets at rest; keep it unchanged or existing encrypted webhooks cannot be delivered |
| `BOOTSTRAP_SETUP_SECRET` | manual first boot only | Required to protect the one-time web setup flow when not using environment-based bootstrap |
| `SUPER_ADMIN_USERNAME`, `SUPER_ADMIN_PASSWORD` | first boot | Railway creates the initial Superadmin from these values during pre-deploy. Password must be at least 10 characters and contain letters and numbers. |
| `SUPER_ADMIN_DISPLAY_NAME`, `SUPER_ADMIN_EMAIL` | no | Optional profile fields for the initial Superadmin account |
| `TURN_SERVER_URLS`, `TURN_SERVER_USERNAME`, `TURN_SERVER_CREDENTIAL` | recommended for public classes | Optional TURN relay configuration; comma-separated `turn:`/`turns:` URLs and the TURN provider credentials |
| `FFMPEG_PATH` | no | Override the FFmpeg binary (defaults to system FFmpeg) |

`firebase-applet-config.json` in the repository root supplies the Firebase app configuration read by the client and Firebase Admin.

## Deploying to Railway

The repository ships with `railway.json` and `nixpacks.toml`, so a Railway service only needs environment variables and a database.

1. Create a Railway project and add a **PostgreSQL** service.
2. Add the app service from this repository. Railway builds with Nixpacks: `npm ci` → `npm run build`, then starts `npm run start`.
3. Set the environment variables listed above on the app service:
   - `DATABASE_URL` — reference the Postgres plugin variable, e.g. `${{Postgres.DATABASE_URL}}`.
   - `NODE_ENV=production`
   - `APP_URL` — the public Railway domain (`https://<service>.up.railway.app`).
   - `ZARINPAL_MERCHANT_ID` — your Zarinpal merchant ID. Register these callback URLs in the Zarinpal panel: `${APP_URL}/api/payments/zarinpal/org` for plan upgrades and `${APP_URL}/api/payments/zarinpal/webinar` for webinar tickets.
   - `SUPER_ADMIN_USERNAME` and `SUPER_ADMIN_PASSWORD` — choose the username and password you want for your first Superadmin. These are read by the automatic `bootstrap:admin` step. Set them before the first successful deploy. `SUPER_ADMIN_DISPLAY_NAME` and `SUPER_ADMIN_EMAIL` are optional.
   - `DATABASE_SSL` is inferred by default: Railway private Postgres hosts use an unencrypted private connection, while public database hosts use verified TLS. Override it only when your provider requires a specific setting.
   - For reliable media connectivity across restrictive firewalls/NATs, configure a TURN provider with `TURN_SERVER_URLS`, `TURN_SERVER_USERNAME`, and `TURN_SERVER_CREDENTIAL`. Without TURN, the app uses STUN only and some users may not connect directly.
   - For webhooks, set a stable random `WEBHOOK_SECRET_KEY` with at least 32 characters. Do not rotate it without re-encrypting stored webhook secrets; existing older plaintext secrets are upgraded during webhook delivery after the key is configured.
4. Before each deploy Railway runs `npm run db:push` and `npm run bootstrap:admin` (see `railway.json`). Schema changes are applied without Drizzle's destructive `--force` option; review/backup the database before shipping schema changes that remove or change existing columns.
5. The bootstrap script creates the Superadmin only if the first-time setup has not already been completed. After creation, the bootstrap is permanently locked; changing Railway variables later does not rotate the account password. Change credentials through the app's account/security flow.
6. Health checks use the liveness endpoint `/api/health/live` (no database dependency). `/api/health` remains a readiness probe that returns `503` when the database is unreachable.
7. Add a **Volume** mounted at `/data` and set `STORAGE_DIR=/data` so uploads and recordings survive redeploys. Without a volume, Railway's filesystem is ephemeral.

Railway terminates TLS at its proxy; the Express server already trusts the proxy and sets HSTS when `NODE_ENV=production`.

### Deployment notes

- Node.js `24.12.0` or newer is required by the current Firebase dependency tree; `.nvmrc`, `.node-version`, `package.json`, and `nixpacks.toml` are aligned to Node 24.
- `tsx` is a production dependency because the server runs TypeScript directly (`npm run start`).
- Static `dist/assets/*` responses are cached immutably; `index.html` is always revalidated.
- WebSocket clients use the same origin and port as the HTTP server, so no extra Railway service or port is needed.
- FFmpeg is provided by Nixpacks; the bundled `ffmpeg-static` binary is a fallback.

## Documentation

- `docs/handoff.md` — full architecture, API, WebSocket, database and design-system reference.
- `docs/walkthrough.md` — security architecture and hardening summary.
- `docs/performance/` — performance audit and measured results.
- `docs/security/AUDIT.md` — security audit.
- `docs/CHANGES.md` — change log (legacy, encoding may be broken).
