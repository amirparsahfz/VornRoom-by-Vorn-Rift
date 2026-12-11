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

Requirements: Node.js 22+, npm, and a PostgreSQL database (for DB-backed features).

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
| `DATABASE_URL` | yes (or `SQL_*`) | PostgreSQL connection string |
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
| `FIREBASE_API_KEY` | yes | Firebase client API key |
| `GEMINI_API_KEY` | optional | Google GenAI features |
| `SMS_PROVIDER_API_KEY`, `EMAIL_PROVIDER_API_KEY` | optional | OTP / email delivery |
| `WEBHOOK_SIGNING_SECRET` | optional | Outbound webhook signatures |
| `BOOTSTRAP_SETUP_SECRET` | first boot | Protects the initial admin setup |
| `SUPER_ADMIN_USERNAME`, `SUPER_ADMIN_PASSWORD` | recommended | The server creates this super admin automatically on first boot (username: 3+ chars `a-z 0-9 . _ -`; password: 10+ chars with letters and digits). Also used by `npm run bootstrap:admin` |
| `SUPER_ADMIN_RESET_PASSWORD` | no | Set to `true` for one deploy to overwrite that super admin's password from `SUPER_ADMIN_PASSWORD` (and sign out its sessions). Remove it afterwards |
| `SUPER_ADMIN_DISPLAY_NAME`, `SUPER_ADMIN_EMAIL` | no | Optional profile fields for the auto-created super admin |
| `TURN_URLS` + (`TURN_USERNAME` + `TURN_CREDENTIAL` or `TURN_SECRET`) | strongly recommended | TURN relay for WebRTC (e.g. `turn:turn.example.com:3478,turns:turn.example.com:5349`). Without TURN, people behind mobile/corporate NATs cannot see or hear each other |
| `STUN_URLS`, `ICE_SERVERS_JSON` | no | Override the default STUN list, or provide a complete ICE server list as JSON |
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
   - `ROOM_TOKEN_SECRET`, `FIREBASE_API_KEY` and any optional providers you use.
   - `DATABASE_SSL=true` if your Postgres connection requires TLS.
4. Before each deploy Railway runs `npx drizzle-kit push --force --config=src/db/drizzle.config.ts` (see `railway.json`), which applies `src/db/schema.ts` to the database.
5. Health checks use the liveness endpoint `/api/health/live` (no database dependency). `/api/health` remains a readiness probe that returns `503` when the database is unreachable.
6. Add a **Volume** mounted at `/data` and set `STORAGE_DIR=/data` so uploads and recordings survive redeploys. Without a volume, Railway's filesystem is ephemeral.

Railway terminates TLS at its proxy; the Express server already trusts the proxy and sets HSTS when `NODE_ENV=production`.

### Deployment notes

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
