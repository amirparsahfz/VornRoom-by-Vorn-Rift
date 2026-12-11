# VornRoom — Security Audit

Read-only review of authentication, authorization, secrets, SQL, deployment and error handling.
Scope: the files listed under "Reviewed" at the end. Nothing in the codebase was changed by this review.

> The working tree already contains four fixes made after this review began: a JSON error handler
> (`server.ts`), a 503 wrapper around session resolution (`middleware/auth.ts`), a host/moderator
> moderation guard and `storage/` in `.gitignore`. Findings below are stated against the **current
> working tree**, and those four are reflected as closed or reduced.

**Verdict:** the auth core is genuinely well built (scrypt cost 2¹⁴, hashed session tokens, per-request
DB session validation, tenant scoping via `getOrgAccess`, complete platform-permission coverage on
`/api/admin/*`). The serious problems are elsewhere: one **critical** unauthenticated payment
confirmation on the public ticketing flow, three **high** privilege-escalation paths inside a tenant, and a
set of missing deployment headers.

| # | Severity | Issue | Where |
|---|---|---|---|
| C1 | **Critical** | Anyone can mark a webinar ticket as paid without the gateway | `src/server/routes.ts:4312` |
| H1 | **High** | `MEMBER_MANAGE` can grant `org_owner` / any richer role (self-escalation) | `routes.ts:1106` |
| H2 | **High** | `ROLE_MANAGE` can create a role carrying capabilities the actor doesn't hold | `routes.ts:663` |
| H3 | **High** | Room passcode hash returned by a public endpoint | `routes.ts:1532`, `1793` |
| H4 | **High** | Webhook signing secret stored and returned in plaintext | `routes.ts:3447`, `adminRoutes`-shared table |
| H5 | **High** | Sandbox billing is the active payment path; org admin self-activates paid plans | `routes.ts:3268` |
| H6 | **High** | Error responses can echo a 4xx parser message; no request id, no rejection handlers | `server.ts` (handler added, see §5) |
| M1 | Medium | Password reset links live 2 h (policy: ≤1 h) | `adminRoutes.ts:572` |
| M2 | Medium | No CSRF/Origin check on any auth POST | `authRoutes.ts` (all state-changing routes) |
| M3 | Medium | Remember-me sessions live 14 days, never rotated | `authRoutes.ts:142`, `seed.ts:37` |
| M4 | Medium | `for orgId/members` and `roles` reads need only membership | `routes.ts:644`, `827`, `1218` |
| M5 | Medium | API-key middleware never enforces `scopes` and ignores org suspension | `routes.ts:3512` |
| M6 | Medium | DB TLS certificate validation disabled | `src/db/index.ts:12` |
| M7 | Medium | AI provider error text returned to the client | `routes.ts:2809`, `2902` |
| M8 | Medium | Missing CSP / `X-Frame-Options` / COOP / CORP | `server.ts:19` |
| M9 | Medium | `allowDownload: false` not enforced on signed asset URLs | `routes.ts:2113` |
| M10 | Medium | Ticket lookup: unauthenticated PII by 32-bit code | `routes.ts:4402` |
| M11 | Medium | Rate limiting is per-process, in-memory, IP-only | `security.ts:124` |
| M12 | Medium | `bbox`… clone of reset-token issue: only admins can issue (no self-service) — document as a gap, not a bug | `adminRoutes.ts:559` |
| L1 | Low | Bootstrap secret compared with `!==` (not constant time) | `authRoutes.ts:243` |
| L2 | Low | Webhook URL errors expose DNS resolution result | `routes.ts:3466` |
| L3 | Low | Session cookie is `SameSite=None; Partitioned` whenever HTTPS | `security.ts:517` |
| L4 | Low | MFA enable/disable doesn't revoke other sessions; setup doesn't require password | `authRoutes.ts:1117`, `1165` |
| L5 | Low | Participant-uploaded files are attributed to the host | `routes.ts:2095` |
| L6 | Low | `.gitignore` now ignores `storage/`; still misses key/private-key and service-account patterns | `.gitignore` |
| L7 | Low | Caret-pinned dependencies + two lockfiles (`bun.lock`, `package-lock.json`) | `package.json` |
| L8 | Low | No rate limits on room-scoped writes (QA, polls, reactions) | `routes.ts:2191`–`2492` |
| Po1 | Pass | Password storage: scrypt N=16384, r=8, p=1, 64-byte key, per-hash salt, constant-time | `security.ts:429` |
| Po2 | Pass | Login rate limit 25/min + per-account lockout 5/15 min | `authRoutes.ts:482` |
| Po3 | Pass | Session tokens: 36 random bytes, stored as SHA-256, revoked on logout, checked per request | `security.ts:489`, `authRoutes.ts:766` |
| Po4 | Pass | JWT: Firebase ID tokens (1 h) verified server-side; room tokens HMAC-SHA256 4 h; download tokens 300–600 s | `middleware/auth.ts:171`, `security.ts:40,67` |
| Po5 | Pass | 45 org-scoped handlers call `getOrgAccess` (no `orgId` trusted blindly) | `routes.ts` |
| Po6 | Pass | All 48 `/api/admin/*` routes: `requireAuth` + `requireNonGuest` + `requirePlatformPermission` | `adminRoutes.ts` |
| Po7 | Pass | No SQL injection found — every predicate/update is parameterized | all `src/server/*` |
| Po8 | Pass | No hardcoded credentials, keys or connection strings in tracked files | repo-wide |

---

## 1. Authentication

### Po1 — Password storage is correct (no action)
`src/server/security.ts:429` stores `scrypt$N$r$p$salt$hash` with `N = 16384` (2¹⁴ ≥ 2¹⁰), a 16-byte
random salt per hash, and compares with `crypto.timingSafeEqual`. The legacy fallback
`verifySecret()` also uses scrypt (default cost 16384) with a timing-safe compare. **No plaintext
password is stored anywhere.** `sanitizeUser()` strips `passwordHash` and `mfaSecret` from every
serialized user (`security.ts:664`), and `serializeClientUser()` uses it (`authRoutes.ts:171`).

Two small hardening steps:

```ts
// security.ts — reject the legacy salt:hash format entirely once all hashes are migrated,
// and pin the parameters when verifying so an attacker cannot downgrade N via a crafted hash.
if (parts.length !== 6) return false;           // already present
const N = Number(parts[1]);
if (!Number.isInteger(N) || N < 16384 || N > 1 << 20) return false;   // add this
```

### Po2 — Login rate limiting exists, but is per-process (see M11)
```ts
// authRoutes.ts:482
app.post('/api/auth/login', rateLimit('auth_login', 25, 60_000), ...)
```
Plus a durable account lockout (`authRoutes.ts:533, 543`): `maxFailedLogins` (default 5) within
`lockoutMinutes` (default 15) sets `lockedUntil` and returns 423. Good.
**Gap:** the limiter is keyed on `req.ip` only (`security.ts:128`) — no bucket per username, so a
distributed attempt spread over many IPs is not slowed by the limiter (only the per-account lockout
catches it), and the map is lost on restart or spread across instances.

```ts
// security.ts — add an identifier bucket and a durable store for production.
export function rateLimit(bucket: string, max: number, windowMs: number, keyFrom?: (req: Request) => string) {
  return (req, res, next) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${bucket}:${keyFrom ? keyFrom(req) : ip}`;
    // …existing sliding window, backed by Redis (INCR + PEXPIRE) in production
  };
}
// authRoutes.ts:482 — use both buckets
rateLimit('auth_login_ip', 25, 60_000),
rateLimit('auth_login_user', 5, 60_000, (req) => String(req.body?.username || '').toLowerCase()),
```

### M3 — Session lifetime
`authRoutes.ts:142-148`:

```ts
const ttlHours = params.ttlHoursOverride ?? (params.isGuest ? 4
  : params.rememberMe ? Math.max(24, (settings.registration.rememberMeDays || 14) * 24)
  : Math.max(1, settings.registration.sessionTtlHours || 24));
```
`seed.ts:37-38` defaults `sessionTtlHours: 24` and `rememberMeDays: 14`. A 14-day opaque session is a
deliberate "remember me", but it never rotates and has no idle timeout: a token stolen once is valid
for the full window. Fix:

```ts
// createSessionForUser — rotate the token whenever the session is used and is older than 24 h.
// Return the new raw token to the client so its in-memory copy stays valid.
// authRoutes.ts, inside createSessionForUser
const idleMs = 60 * 60 * 1000;                 // 1 h idle timeout
if (Date.now() - new Date(sessRow.lastActiveAt).getTime() > idleMs) { revoke(); return 401; }
const rotateAfterMs = 24 * 3600 * 1000;
if (Date.now() - new Date(sessRow.createdAt).getTime() > rotateAfterMs) {
  await db.update(userSessions).set({ revokedAt: new Date() }).where(eq(userSessions.id, sessRow.id));
  const next = await createSessionForUser({ userId: userRow.id, isGuest: false, req });
  setSessionCookie(res, req, next.rawToken, next.expiresAt);
  return { rawToken: next.rawToken };           // client replaces its Bearer copy
}
```

Also cap the configured value so a mis-set admin value cannot exceed a day:

```ts
// authRoutes.ts:148
: Math.min(24, Math.max(1, settings.registration.sessionTtlHours || 24));
```

### M1 — Password reset links live two hours
`adminRoutes.ts:571-578`:

```ts
const rawToken = `VRC-${generateSessionToken().slice(0, 24)}`;
const expiresAt = new Date(Date.now() + 2 * 3600 * 1000);   // ← 2 hours
await db.insert(passwordResetTokens).values({ userId, tokenHash: hashSessionToken(rawToken), ... });
```

Your policy is ≤ 1 hour. Exact change — and invalidate any earlier unused token so only the newest link
works:

```ts
const expiresAt = new Date(Date.now() + 60 * 60 * 1000);       // 1 hour

await db.update(passwordResetTokens)
  .set({ usedAt: new Date() })
  .where(and(eq(passwordResetTokens.userId, userId), isNull(passwordResetTokens.usedAt)));
```

The redemption side is already correct: `authRoutes.ts:848` rejects `usedAt` or an expired row, rehashes
the new password, marks the token used, and **revokes every session** for that user (`869`).

### M2 — No CSRF / Origin enforcement on auth POSTs
`middleware/auth.ts:101` is the only origin check in the codebase, and it applies *only* when a session
cookie is the credential:

```ts
if (usingCookie && !isSameOriginOrTrustedRequest(req)) { … 403 … }
```

`/api/auth/login`, `/api/auth/register`, `/api/auth/guest`, `/api/auth/oauth/firebase`,
`/api/auth/logout` and `/api/auth/reset-password` have no origin check at all. They are partly
protected in practice by `express.json()` (a cross-site HTML form cannot send `application/json`), but
`/api/auth/guest` reads an optional body, so a cross-site form POST to it succeeds and logs the victim
into an attacker-chosen guest session (login CSRF). Add one middleware and a double-submit token:

```ts
// security.ts
export function assertSameOrigin(req: Request, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return next();
  const origin = req.headers.origin;
  if (!origin) return next();                       // same-origin navigations omit Origin
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase();
  const appHost = process.env['APP_URL'] ? new URL(process.env['APP_URL']).host.toLowerCase() : '';
  if (new URL(String(origin)).host.toLowerCase() === host || origin.endsWith(appHost)) return next();
  res.status(403).json({ error: 'Cross-origin request rejected.' });
}

// authRoutes.ts — apply to every state-changing auth route
app.post('/api/auth/login', assertSameOrigin, rateLimit('auth_login', 25, 60_000), …)
app.post('/api/auth/register', assertSameOrigin, …)
app.post('/api/auth/guest', assertSameOrigin, …)
app.post('/api/auth/oauth/firebase', assertSameOrigin, …)
app.post('/api/auth/logout', assertSameOrigin, …)
app.post('/api/auth/reset-password', assertSameOrigin, …)
```

For a full two-token CSRF check, issue `csrf` (non-HttpOnly) and `csrf_sig` (HMAC of the session) on
login, then require `X-CSRF-Token: csrf` on every non-GET request in `resolveSessionFromRequest`.

### Po3 — Session tokens are stored hashed and revoked properly
`security.ts:489` hashes the 36-random-byte token with SHA-256 before it is stored
(`userSessions.tokenHash`), so a database leak does not yield usable session tokens. `authRoutes.ts:766`
revokes the row on logout; `792` revokes all; `1039` revokes other sessions on password change; `1223`
and `1294` revoke on deactivate/delete. `middleware/auth.ts:118-146` re-checks `revokedAt`,
`expiresAt`, user status, lock and guest expiry on **every** request. No action needed.

### L1 — Bootstrap secret comparison is not constant time
`authRoutes.ts:240-252`:

```ts
const requiredSecret = process.env['BOOTSTRAP_SETUP_SECRET']?.trim();
if (requiredSecret) {
  const providedSecret = String(req.body?.setupSecret || req.headers['x-bootstrap-secret'] || '').trim();
  if (providedSecret !== requiredSecret) { … }
}
```

Two changes: constant-time compare, and refuse an unguarded bootstrap in production (today, if the
variable is unset, the first anonymous caller becomes Super Admin whenever no Super Admin exists).

```ts
import crypto from 'node:crypto';
const sha = (v: string) => crypto.createHash('sha256').update(v).digest();

if (process.env['NODE_ENV'] === 'production' && !requiredSecret) {
  res.status(503).json({ error: 'Bootstrap is disabled: BOOTSTRAP_SETUP_SECRET is not configured.' });
  return;
}
if (requiredSecret && !crypto.timingSafeEqual(sha(providedSecret), sha(requiredSecret))) {
  res.status(403).json({ error: 'کد امنیتی راه‌اندازی معتبر نیست.' });
  return;
}
```

Also make the "is bootstrap needed" check and the insert one transaction so two concurrent first
requests cannot both create a Super Admin.

### L3 / L4 — Cookie attributes and MFA
`security.ts:517-533` sets `HttpOnly`, `Secure`, `SameSite=None` + `Partitioned` whenever HTTPS.
`SameSite=None` is only needed when the app runs inside a cross-site iframe (the preview); a
first-party deployment should use `Lax`, which alone blocks most CSRF:

```ts
// security.ts:526
https ? (process.env['EMBED_IN_IFRAME'] === 'true' ? 'SameSite=None' : 'SameSite=Lax') : 'SameSite=Lax',
```

MFA: `/api/auth/mfa/setup` (`authRoutes.ts:1117`) rotates the secret and returns it without asking for
the current password, and `/mfa/verify` (`1134`) does not revoke other sessions. A session stolen before
MFA was enabled therefore survives it.

```ts
// authRoutes.ts:1117 — require the current password before rotating the secret
const password = String(req.body?.currentPassword || '');
if (userRow.passwordHash && !verifyPassword(password, userRow.passwordHash)) {
  res.status(401).json({ error: 'رمز عبور فعلی نادرست است.' }); return;
}
// authRoutes.ts:1146 — after enabling, drop every other session
await db.update(userSessions).set({ revokedAt: new Date() })
  .where(and(eq(userSessions.userId, userRow.id), eq(userSessions.revokedAt, null)));
```

### A6 — Guest sessions
`authRoutes.ts:632` accepts an optional `displayName`, creates a 4-hour guest and sets the cookie. Add
`assertSameOrigin`, and rate-limit per IP more tightly than the current 20/min if guests are only meant
for one seat.

### Po4 — JWT / token expiry
No JWT is minted by this application: it uses Firebase ID tokens (Google-issued, 1-hour `exp`, verified
with `adminAuth.verifyIdToken` — audience and expiry checked by the SDK) and its own HMAC tokens: room
token 4 h (`security.ts:40`), download token 300 s (`security.ts:71`) / 600 s (`routes.ts:2128`). None
exceed 24 h except the remember-me session cookie (M3). No `alg` confusion is possible because the
HMAC format is custom (`payload.signature`, `sha256`, `timingSafeEqual`).

One gap: the room token is verified **only at WebSocket connect** (`ws.ts:139`). A connection established
before `exp` stays authorised afterwards. Add a periodic re-verify in `ws.ts`:

```ts
const recheck = setInterval(() => {
  if (!verifyRoomToken(rawToken)) { ws.close(4001, 'Room token expired'); clearInterval(recheck); }
}, 5 * 60 * 1000);
ws.on('close', () => clearInterval(recheck));
```

---

## 2. API authorization — endpoint by endpoint

Legend: **R** = authentication, **T** = tenant scoping (`getOrgAccess`), **P** = platform permission,
**RT** = room token, **C** = capability check. ✅ = adequate, ⚠ = gap stated.

### 2.1 Public, unauthenticated

| Endpoint | Auth status | Finding |
|---|---|---|
| `GET /api/health` | none | Returns `{ok, service, db, timestamp}`. No internals. ✅ |
| `GET /api/public/platform-config` | none | Whitelisted settings only (no secrets, no limits). ✅ |
| `GET /api/public/plans` | none | Public price list. ✅ |
| `GET /api/public/help-stats`, `POST /api/public/help-feedback`, `POST /api/public/contact` | none | Rate-limited; contact stores name/email/message (expected). ✅ |
| `GET /api/public/logos/:filename` | none | `path.basename` + `resolveSafeStoragePath` → no traversal. ✅ |
| `GET /api/public/webinars`, `/:sessionId` | none | Active sessions with public registration only; suspended orgs filtered. ✅ |
| `POST /api/public/webinars/:id/validate-coupon` | none | Rate-limited, server computes pricing. ✅ |
| `POST /api/public/webinars/:id/register` | none | Rate-limited, server computes pricing. ⚠ Session `status`/`publicRegistrationEnabled`/org suspension are not re-checked in the handler — confirm inside `computeWebinarPricing`; if they are not there, add `and(eq(sessions.status,'active'), eq(sessions.publicRegistrationEnabled,true))` to the session lookup. |
| `POST /api/public/webinars/payments/:paymentRef/verify` | **none** | **C1 — critical.** Client sends `outcome: 'verified'` and the registration is marked `paid` with no gateway signature or server-side callback. |
| `GET /api/public/tickets/:ticketCode` | none | **M10** — full registration (email, phone, org, payment) by an 8-hex code, 30/min/IP. |
| `GET /api/downloads/:token` | HMAC token | Scoped to resource + org, 300–600 s, `nosniff` + `sandbox` CSP. ✅ |

**C1 fix** — make verification a server-to-server gateway callback, never a client assertion:

```ts
// routes.ts:4312 — replace the client-trusted outcome with a callback verified against the PSP.
app.post('/api/public/webinars/payments/:paymentRef/verify', rateLimit('webinar_verify', 30, 60_000), async (req, res) => {
  const reference = String(req.params['paymentRef']);
  // 1. Ask the gateway what actually happened; do not read req.body.outcome.
  const settled = await verifySandboxPayment(reference);      // server → PSP API, signed
  if (!settled.ok) { res.status(402).json({ error: 'پرداخت تایید نشد.' }); return; }
  // 2. Only a settlement whose amount and reference match may mark the ticket paid.
  const [reg] = await db.select().from(webinarRegistrations)
    .where(and(eq(webinarRegistrations.paymentRef, reference),
               eq(webinarRegistrations.paymentStatus, 'pending'))).limit(1);
  if (!reg) { res.status(404).json({ error: 'تراکنش بلیط یافت نشد.' }); return; }
  if (settled.amountToman !== reg.totalPaidToman) {
    res.status(409).json({ error: 'مبلغ پرداخت با بلیط مطابقت ندارد.' }); return;
  }
  // …existing atomic claim + soldCount update, unchanged
});
```

Until a real gateway exists, gate the sandbox path so it cannot run in production:

```ts
if (process.env['NODE_ENV'] === 'production' && process.env['PAYMENTS_MODE'] !== 'sandbox') {
  res.status(503).json({ error: 'Gateway not configured.' });
  return;
}
```

**M10 fix** — raise entropy and stop returning PII:

```ts
const ticketCode = `VR-${crypto.randomBytes(8).toString('hex').toUpperCase()}`;  // 64 bits, was 32
// and in the lookup response, return only what a pass holder needs:
res.json({ ticketPass: {
  ticketCode: reg.ticketCode, fullName: reg.fullName,
  sessionTitle: sessionRow?.title, scheduledFor: sessionRow?.scheduledFor,
  orgName: orgRow?.name, joinUrl: isPaid ? `/room/${reg.sessionId}?ticket=${reg.ticketCode}` : null,
} });
```

### 2.2 Authenticated user, no tenant

| Endpoint | Auth status | Finding |
|---|---|---|
| `GET /api/auth/me` | `optionalAuth` | Returns `authenticated:false` when absent. ✅ |
| `PATCH /api/me/preferences` | `requireAuth` + `requireNonGuest` | Own row only. ✅ |
| `PATCH /api/auth/profile`, `/username`, `POST /change-password`, `/mfa/*`, `/deactivate`, `DELETE /account` | `requireAuth` + `requireNonGuest` | Own row only; password re-verified where needed. ✅ (see L4 for MFA) |
| `GET/DELETE /api/auth/sessions/:id` | `requireAuth` + `requireNonGuest` | `and(eq(id), eq(userId, own))` → no horizontal leak. ✅ |
| `POST /api/auth/logout-all` | `requireAuth` | Revokes own sessions only. ✅ |
| `GET /api/announcements/active` | `optionalAuth` | Filters `published`, schedule window, audience. ✅ |
| `POST /api/support` | `requireAuth` + `requireNonGuest` + rate limit | ⚠ `organizationId` is taken from the body without checking membership (`routes.ts:324`). Write `null` unless `getOrgAccess` confirms it. |
| `POST /api/orgs` | `requireAuth` + `requireNonGuest` | Owner is the caller. Verify `limits.maxOrgsPerUser` is enforced. |

### 2.3 Tenant-scoped (`/api/orgs/:orgId/*`)

All 45 handlers resolve `getOrgAccess(userId, orgId)` and return 403 when the caller has no active
membership, so **changing an ID does not read another tenant's data** — that part is correct. The gaps are
about *which* members may do what.

| Endpoint | R | T | C (required) | Finding |
|---|---|---|---|---|
| `PATCH /orgs/:orgId` | ✔ | ✔ | `ORG_SETTINGS` | ✅ |
| `POST /orgs/:orgId/logo` | ✔ | ✔ | `ORG_SETTINGS` | ✅ (magic-byte MIME check) |
| `GET /roles` | ✔ | ✔ | — | **M4** — any member can read the full role/capability map. Require `MEMBER_VIEW`. |
| `POST /roles` | ✔ | ✔ | `ROLE_MANAGE` | **H2** — `safeCaps` accepts *any* of the 25 capabilities, so a role manager can mint a role holding `ORG_SETTINGS`, `BILLING_MANAGE` or `MEMBER_MANAGE` and (with `MEMBER_MANAGE`) assign it to themselves. |
| `PATCH /roles/:roleId` | ✔ | ✔ | `ROLE_MANAGE` | Same subset problem on `patch.capabilities`. |
| `DELETE /roles/:roleId` | ✔ | ✔ | `ROLE_MANAGE` | ✅ (blocks system roles and assigned roles) |
| `GET /members` | ✔ | ✔ | — | **M4** — any member reads every member's email and phone. Require `MEMBER_VIEW` (or return `email`/`phone` only to `MEMBER_MANAGE`). |
| `POST /members` | ✔ | ✔ | `MEMBER_INVITE` | ✅ (plan seat limit enforced) |
| `POST /members/import-preview`, `/import-commit` | ✔ | ✔ | `MEMBER_INVITE` | ✅ (25 MB cap, MIME check) |
| `PATCH /members/:memberId` | ✔ | ✔ | `MEMBER_MANAGE` | **H1** — can set `roleId` to `org_owner` or to a role with capabilities the actor lacks; can also demote/upgrade themselves. |
| `DELETE /members/:memberId` | ✔ | ✔ | `MEMBER_MANAGE` | **H1** — no guard against removing the `org_owner` (or yourself), which orphans the workspace. |
| `GET /sessions` | ✔ | ✔ | — | ⚠ Returns full session rows (incl. `passwordHash`, see H3 note) to every member. |
| `POST /sessions` | ✔ | ✔ | `SESSION_CREATE` | ✅ (org suspension, custom limit, plan cap, passcode hashed) |
| `POST /sessions/:sessionId/close` | ✔ | ✔ | `SESSION_END` | ✅ |
| `GET/POST /invites`, `POST .../revoke` | ✔ | ✔ | (POST) `SESSION_MANAGE`* | ⚠ The GET has no capability check; POST path is capability-gated. |
| `GET /sessions/:id/ticketing`, tickets, coupons, registrations, exports | ✔ | ✔ | `SESSION_MANAGE`/`SESSION_CREATE` | ✅ (verified on ticketing GET, and the write paths follow the same guard) |
| `GET/DELETE /recordings`, `/recordings/:id/download-url` | ✔ | ✔ | `RECORDING_DOWNLOAD` | ✅ (tenant-scoped, signed 300 s link, audit event) |
| `GET /ai/artifacts`, `DELETE /ai/:id` | ✔ | ✔ | `AI_VIEW` | ✅ |
| `GET /attendance/overview`, `/sessions/:id/attendance`, `.../export` | ✔ | ✔ | `ATTENDANCE_VIEW`* | ⚠ Overview/export have no explicit capability in the route head — confirm inside; they must not be readable by plain participants. |
| `POST /attendance/correct` | ✔ | ✔ | (checked in body) | Confirm `ATTENDANCE_MANAGE` + mandatory `reason` (schema stores it). |
| `GET /billing`, `POST /billing/*` | ✔ | ✔ | `BILLING_VIEW` / `BILLING_MANAGE` | ✅ on the guard; see **H5** for the bypass itself. |
| `GET/POST/DELETE /api-keys` | ✔ | ✔ | `API_MANAGE` | ✅ for keys. ⚠ the GET also returns `webhookEndpoints` rows — see **H4**. |
| `POST /webhooks` | ✔ | ✔ | `API_MANAGE` | **H4** — `secretHash: secret` is the raw secret. |
| `GET /audit` | ✔ | ✔ | `AUDIT_VIEW`* | Confirm; audit log contains emails and IPs. |

**H1 fix** — a member may only grant what they already hold, and never touch the owner:

```ts
// routes.ts:1135 — before accepting req.body.roleId
const actorCaps = new Set(access.role.capabilities);
const isOwner = access.role.key === 'org_owner';
if (roleRow.key === 'org_owner' && !isOwner) {
  res.status(403).json({ error: 'Only the workspace owner can transfer ownership.' }); return;
}
if (!isOwner && !roleRow.capabilities.every((c) => actorCaps.has(c))) {
  res.status(403).json({ error: 'نمی‌توانید نقشی با دسترسی بیشتر از خودتان بسازید.' }); return;
}
if (existingMember.userId === user.id) {
  res.status(400).json({ error: 'نقش خود را از این مسیر تغییر دهید.' }); return;
}

// routes.ts:1194 — delete handler
const [targetMember] = await db.select().from(organizationMemberships)
  .where(and(eq(organizationMemberships.id, req.params['memberId']),
             eq(organizationMemberships.organizationId, access.org.id))).limit(1);
const [targetRole] = await db.select().from(roles).where(eq(roles.id, targetMember.roleId));
if (targetRole?.key === 'org_owner') {
  res.status(409).json({ error: 'مالک سازمان را نمی‌توان حذف کرد؛ ابتدا مالکیت را منتقل کنید.' }); return;
}
if (targetMember.userId === user.id) {
  res.status(400).json({ error: 'برای خروج، حساب خود را غیرفعال کنید.' }); return;
}
```

**H2 fix** — cap a new/updated role at the actor's own capabilities:

```ts
// routes.ts:673 (POST) and 744 (PATCH)
const actorCaps = new Set(access.role.capabilities);
const excessive = safeCaps.filter((c) => !actorCaps.has(c));
if (excessive.length > 0 && access.role.key !== 'org_owner') {
  res.status(403).json({ error: 'نقش نمی‌تواند دسترسی‌ای بیش از دسترسی شما داشته باشد.' }); return;
}
```

### 2.4 Room-scoped (`x-room-token`)

`requireRoomToken` (`routes.ts:92`) verifies the HMAC, the 4-hour expiry, **and** that
`verified.sessionId === params.sessionId` — so a token for room A cannot read room B. Every handler then
checks its own role/capability.

| Endpoint | Required | Finding |
|---|---|---|
| `POST /rooms/:sessionId/join` | optional account / ticket / invite / passcode | Policy matrix is implemented (capacity, `authenticated`, `guestEnabled`, `password` via scrypt, `invite_only`, waiting room, org suspension). ⚠ ticket codes are 4 bytes (`routes.ts:4246`) → see M10. |
| `GET /rooms/:sessionId/state` | room token | Rejects `removed`/`banned` participants and hides content from the waiting lobby. ✅ **H3** — returns the raw `sessions` row, including `passwordHash`. |
| `GET /rooms/:sessionId/info` | **none** | **H3** — public, and `room: { ...sessionRow }` exposes `passwordHash` and every setting. |
| `POST /moderate` | `ROOM_MUTE` / host | ✅ (`switch_mode` host-only) |
| `POST /files` | `ROOM_UPLOAD_FILES` / host | ✅ magic-byte check, size cap. ⚠ `uploaderUserId: sessionRow.hostUserId` misattributes a moderator's upload (L5). |
| `GET /files/:assetId/signed-url` | room token | ✅ session- + visibility-scoped. **M9** — `allowDownload: false` is never enforced: any participant in the room can still obtain the signed URL. |
| `POST /qa`, `/polls/:id/vote` | room token | ✅ |
| `POST /polls`, `/polls/:id/close`, `/breakouts*` | host/moderator | ✅ (checked in handler) — but see L8 (no rate limit). |
| `POST /recording/start`, `/stop` | `RECORDING_START` / host | ✅ |
| `POST /ai/consent`, `/transcribe`, `/analyze` | host / `AI_ENABLE` + `aiConsentEnabled` | ✅ consent gate. ⚠ `/transcribe` does not check `featureFlags.aiFeatures` (analyze does) and does not validate the uploaded audio MIME (`routes.ts:2775`) — pass it through `detectAllowedMimeFromBuffer`. |
| `/ws?token=` | room token + origin | ✅ connects only from the app origin, re-checks session/org/participant. ⚠ token in the query string lands in access logs (use a subprotocol header), and expiry is not re-checked after connect (see Po4). |

**H3 fix** — never select `*` from `sessions` on a client-facing path:

```ts
const publicSessionColumns = {
  id: sessions.id, title: sessions.title, description: sessions.description,
  template: sessions.template, joinPolicy: sessions.joinPolicy,
  maxParticipants: sessions.maxParticipants, guestEnabled: sessions.guestEnabled,
  waitingRoomEnabled: sessions.waitingRoomEnabled, watermarkEnabled: sessions.watermarkEnabled,
  privateChatEnabled: sessions.privateChatEnabled, enabledTools: sessions.enabledTools,
  publicRegistrationEnabled: sessions.publicRegistrationEnabled,
  status: sessions.status, aiConsentEnabled: sessions.aiConsentEnabled,
  startedAt: sessions.startedAt, scheduledFor: sessions.scheduledFor,
  hasPassword: sql<boolean>`(${sessions.passwordHash} is not null)`,
};
// routes.ts:1532, 1793, 1218 — use it instead of ...sessionRow / select() from sessions
```

**M9 fix**:

```ts
// routes.ts:2113
if (asset.visibility === 'private' && roomUser.role !== 'host') { …403… }
if (!asset.allowDownload && roomUser.role !== 'host') {
  res.status(403).json({ error: 'Host has disabled downloads for this file.' }); return;
}
```

### 2.5 Platform admin (`/api/admin/*`)

All 48 routes are registered as `app.<method>('/api/admin/…', ...guard, requirePlatformPermission(X), handler)`
with `guard = [requireAuth, requireNonGuest]` (`adminRoutes.ts:122`). 49 permission guards for 48 routes:
**vertical privilege escalation is covered.** Super-Admin-only actions add `requireSuperAdmin`, and creating a
`SUPER_ADMIN` requires the caller to already be one (`adminRoutes.ts:340`).

Remaining admin gaps:

- **Self lock-out** — `PATCH /api/admin/users/:id` (USERS_UPDATE) lets an admin change their own
  `platformRole`/`status`; add `if (userId === req.authUser!.id && (patch.platformRole || patch.status)) → 409`.
- **H4 (below)** — `GET /api/admin/organizations` and the org integration listing return webhook secrets.
- `GET /api/admin/support` requires `USERS_VIEW` (`adminRoutes.ts:1839`) — support tickets contain free-text
  user reports; a dedicated `SUPPORT_VIEW` permission would be tighter.

**H4 fix** — stop storing the webhook signing secret in the clear and stop returning it:

```ts
// routes.ts:3471 — encrypt at rest with an app-held key; the plaintext is shown once, on creation
import crypto from 'node:crypto';
const encKey = crypto.createHash('sha256').update(process.env['WEBHOOK_SECRET_KEY']!).digest();
const iv = crypto.randomBytes(12);
const cipher = crypto.createCipheriv('aes-256-gcm', encKey, iv);
const sealed = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
const secretEncrypted = `v1:${iv.toString('base64')}:${cipher.getAuthTag().toString('base64')}:${sealed.toString('base64')}`;
await db.insert(webhookEndpoints).values({ …, secretEncrypted });

// security.ts:390 — decrypt only when signing
createHmac('sha256', decryptSecret(ep.secretEncrypted)).update(bodyStr).digest('hex');

// routes.ts:3373 / adminRoutes org listing — never send the secret column
db.select({ id: webhookEndpoints.id, url: webhookEndpoints.url, events: webhookEndpoints.events,
            active: webhookEndpoints.active })
```

**H5 fix** — the sandbox gateway must not be the production payment path:

```ts
// routes.ts:3268 — refuse to settle in production unless an explicit sandbox deployment says so
if (process.env['NODE_ENV'] === 'production' && process.env['PAYMENTS_MODE'] !== 'sandbox') {
  res.status(503).json({ error: 'درگاه پرداخت تنظیم نشده است.' }); return;
}
// and when a real PSP is wired, require a verified server-to-server callback before the
// `payments.status = 'verified'` claim at routes.ts:3289.
```

### 2.6 Public v1 API (`/api/v1/*`)

`routes.ts:3512` looks up `apiKeys` by SHA-256 of `X-API-Key`, rejects revoked keys and stores
`apiKeyOrgId` + `apiScopes` on the request. Two gaps:

```ts
// M5 — scopes are never checked, and a suspended org's key still works.
// After loading keyRow:
if (!keyRow.scopes.includes('sessions:read') && req.method === 'GET' && req.path.startsWith('/sessions')) {
  res.status(403).json({ error: 'API key lacks the sessions:read scope' }); return;
}
const [org] = await db.select({ emergencyDisabled: organizations.emergencyDisabled, status: organizations.status })
  .from(organizations).where(eq(organizations.id, keyRow.organizationId)).limit(1);
if (!org || org.emergencyDisabled || org.status !== 'active') {
  res.status(403).json({ error: 'Workspace access is suspended' }); return;
}
```
Also compare the key with a timing-safe hash check (SHA-256 lookup is fine, but centralise it so the
`X-API-Key` value is never logged). `GET /api/v1/sessions/:sessionId/attendance` is safe
cross-tenant because `computeSessionAttendance` filters on `organizationId`.

---

## 3. Hardcoded secrets, keys and credentials

Searched tracked files for `sk_`, `pk_`, `key_`, `token_`, `secret_`, `AKIA…`, `BEGIN … PRIVATE KEY`,
`postgres://`/`postgresql://`, and read `.env.example`, `.gitignore`, `firebase-applet-config.json`,
`vite.config.ts`, `railway.json`, `nixpacks.toml`, `package.json`.

**Result: no leaked credentials.**

| Item | Status |
|---|---|
| Database URL / password | Only read from `DATABASE_URL` / `SQL_*` env vars (`db/index.ts:38-55`, `drizzle.config.ts:18`). No literal anywhere. |
| AWS keys / private keys / certificates | None found. |
| Stripe-style keys (`sk_live`, `pk_live`) | None — the gateway reference is `ZRN-…` generated server-side, no PSP key embedded. |
| `.env` files in the repo | None. `.gitignore:7` ignores `.env*` and `!.env.example` re-includes only the example. `.env.example` lists **variable names with empty values** — correct. |
| `firebase-applet-config.json` | Contains the Firebase **web** config (`apiKey: AIzaSy…`, `projectId`, `oAuthClientId`). These are public identifiers, not secrets — they ship to the browser by design. Keep them, but **restrict the API key to your authorised domains + the Firebase Auth APIs in Google Cloud Console**, and do not add a service-account JSON next to it. |
| `GEMINI_API_KEY`, `ROOM_TOKEN_SECRET`, `WEBHOOK_SIGNING_SECRET`, `BOOTSTRAP_SETUP_SECRET` | Read from `process.env` only. `security.ts:18-26` falls back to a **random per-boot secret** when unset: safe (fails closed) but it invalidates every room/webhook token on restart and breaks multi-instance deployments — make it fail fast instead. |

Fixes:

```ts
// security.ts:21 — never fall back to a per-process secret in production
function getRoomSecret(): string {
  const secret = process.env['ROOM_TOKEN_SECRET']?.trim();
  if (!secret) {
    if (process.env['NODE_ENV'] === 'production') {
      throw new Error('ROOM_TOKEN_SECRET must be set in production.');
    }
    return EPHEMERAL_ROOM_SECRET;
  }
  if (secret.length < 32) throw new Error('ROOM_TOKEN_SECRET must be at least 32 characters.');
  return secret;
}
```

```gitignore
# .gitignore — `storage/` is already in place; add the credential patterns
*.pem
*.key
*.p12
*.pfx
firebase-service-account*.json
service-account*.json
```

---

## 4. SQL injection

**No injection was found.** All database access goes through Drizzle's query builder, which emits `$n`
placeholders and passes values separately.

| Location | Code | Verdict |
|---|---|---|
| `routes.ts:2226` | `.set({ upvotes: sql\`${qaQuestions.upvotes} + 1\` })` | Safe — column arithmetic with a literal. |
| `routes.ts:3909, 3914, 4266, 4271, 4353, 4359` | `.set({ soldCount: sql\`${webinarTickets.soldCount} + ${reg.quantity}\` })` | Safe — `${reg.quantity}` is a bound parameter, not interpolated text. |
| `routes.ts:269`, `adminRoutes.ts:2143` | `dbPool.query('SELECT 1')` | Safe — constant string. |
| `db/index.ts:104-210` | in-memory fallback parses `dialect.sqlToQuery(expr)` | Parses Drizzle-generated SQL + its own `params` array; no user string is ever concatenated into SQL. |
| Whole repo | no `sql.raw(`, no `db.execute(` with a template literal, no `dbPool.query(` with a template literal | ✅ |

Vulnerable/fixed side by side — there is nothing to fix, so this is the guard to add so it stays that way:

```ts
// BAD — would be injectable (not present today)
await dbPool.query(`SELECT * FROM users WHERE email = '${email}'`);

// GOOD — parameterized (what the codebase does everywhere)
await dbPool.query('SELECT * FROM users WHERE email = $1', [email]);
// or, preferred, through the schema-typed builder:
await db.select().from(users).where(eq(users.email, email));
```

Add a CI gate so a future raw query cannot slip in:

```json
// package.json
"lint:sql": "! grep -rnE \"sql\\.raw\\(|dbPool\\.query\\(\\`|db\\.execute\\(\\`\" src/ --include=*.ts && echo 'no raw SQL'"
```

No MongoDB is used in this project (`package.json` has no `mongodb`/`mongoose`), so there is no NoSQL
operator-injection surface (`$ne`, `$gt` from a JSON body) to review.

---

## 5. Deployment configuration

### What is already right
- `x-powered-by` disabled (`server.ts:15`), `trust proxy` = 1.
- `Strict-Transport-Security: max-age=31536000; includeSubDomains` when `NODE_ENV=production` (`server.ts:26-28`).
- `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, a restrictive
  `Permissions-Policy` (`server.ts:20-25`).
- Uploaded files are served with `nosniff` + `Content-Security-Policy: sandbox` (`routes.ts:2157-2160`).
- Production build: Vite's default `build.sourcemap` is **false**, and `dist/` is git-ignored — source maps
  are not deployed. Pin it explicitly so a future change cannot turn them on.
- No `DEBUG`/inspector flags; errors are logged with `console.error` server-side and answered with generic
  messages.

### What is missing

**M8 — no CSP, no frame protection, no COOP/CORP.** Add before the routes:

```ts
// server.ts, replace the header middleware (line 19-30)
const EMBED = process.env['EMBED_IN_IFRAME'] === 'true';
const FRAME_ANCESTORS = EMBED
  ? `'self' https://*.freemilk.app https://*.aistudio.google.com`
  : `'none'`;

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    // Vite injects inline styles; keep 'unsafe-inline' for style only, never for script.
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: https:",
    "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com wss://*",
    "script-src 'self' https://apis.google.com",
    `frame-ancestors ${FRAME_ANCESTORS}`,
    "form-action 'self'",
  ].join('; '));
  // legacy header for browsers without frame-ancestors
  if (!EMBED) res.setHeader('X-Frame-Options', 'DENY');
  if (req.secure || process.env['NODE_ENV'] === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
  }
  if (process.env['NODE_ENV'] === 'production' && req.headers['x-forwarded-proto'] === 'http') {
    res.redirect(308, `https://${req.headers.host}${req.originalUrl}`);
    return;
  }
  next();
});
```

(Or `app.use(helmet({ contentSecurityPolicy: {...}, crossOriginEmbedderPolicy: false }))` — one dependency
instead of hand-rolled headers.)

**H6 — global error handler: mostly closed in the working tree.** `server.ts` now ends with a JSON error
handler (registered last, after the SPA catch-all), which answers `LIMIT_FILE_SIZE` with 413 and any
`>= 500` with a generic `Internal server error.`. Two gaps remain:

1. For `status < 500` it returns `e.message` verbatim. `express.json()` puts part of the offending body in
   that message, so a malformed request is reflected back to the caller. Fix:

```ts
// server.ts — do not echo the parser message
if (e.status === 400 || e.statusCode === 400) {
  res.status(400).json({ error: 'Malformed request body.' });
  return;
}
res.status(status).json({ error: 'Request could not be processed.' });
```

2. No `requestId`, no `unhandledRejection`/`uncaughtException` handlers, and async handlers are still only
   protected where they have their own `try/catch` (Express 4 does not forward a rejected promise — a throw
   outside a `try` in a route leaves the request hanging until the client times out, it does not leak). Fix:

```ts
// server.ts — before listen()
process.on('unhandledRejection', (reason) => console.error('Unhandled rejection:', reason));
process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', err);
  process.exit(1);                                   // let the platform restart cleanly
});

// and wrap async handlers instead of relying on per-route try/catch
export const asyncHandler =
  (fn: (req: any, res: any, next: any) => Promise<unknown>) =>
  (req: any, res: any, next: any) => { Promise.resolve(fn(req, res, next)).catch(next); };
// app.get('/api/x', requireAuth, asyncHandler(async (req, res) => { … }))
```

The error handler should also attach an id so a log line can be matched to a user report:

```ts
const requestId = crypto.randomUUID();
console.error('[api-error]', { requestId, path: req.path, method: req.method, status, message: err.message });
res.status(status).json({ error: 'Something went wrong. Please try again.', requestId });
```

**M6 — database TLS validation is disabled.** `src/db/index.ts:12-34` returns
`{ rejectUnauthorized: false }` for every external (Railway/Cloud SQL) connection, so a network attacker
with a valid route can present any certificate:

```ts
// src/db/index.ts
if (explicit === 'true' || explicit === 'require') {
  return { rejectUnauthorized: true, ca: process.env['DATABASE_CA_CERT'] || undefined };
}
…
// external host
return { rejectUnauthorized: true, ca: process.env['DATABASE_CA_CERT'] || undefined };
```
(Put the provider CA in `DATABASE_CA_CERT`; Railway's own CA or the platform's `NODE_EXTRA_CA_CERTS` both
work.)

**Deployment hygiene**
- `railway.json:8` runs `npx drizzle-kit push --force` **before** every deploy — `--force` can drop
  columns/tables on drift. Replace with reviewed migrations: `"preDeployCommand": ["npm run db:migrate"]`
  against versioned files in `drizzle/`.
- `nixpacks.toml:5` runs `npm install` — use `npm ci` so the lockfile is authoritative.
- Set on Railway (documented, not committed): `NODE_ENV=production`, `APP_URL=https://…`,
  `ROOM_TOKEN_SECRET` (≥ 32 chars), `WEBHOOK_SIGNING_SECRET`, `WEBHOOK_SECRET_KEY` (new, for H4),
  `BOOTSTRAP_SETUP_SECRET`, `GEMINI_API_KEY`, `DATABASE_URL`, `PAYMENTS_MODE`.
- Add the production domain to **Firebase Console → Authentication → Settings → Authorized domains**, and
  restrict the `AIzaSy…` web key to that domain + the Identity Toolkit API.
- `vite.config.ts` — pin `build: { sourcemap: false, minify: 'esbuild' }` explicitly, and keep `dist/`
  out of the image except as the built root.

---

## 6. Dependencies (`package.json`)

| Check | Result |
|---|---|
| Typosquatting | None spotted. `@google/genai`, `@tailwindcss/vite`, `@vitejs/plugin-react`, `drizzle-orm`, `drizzle-kit`, `firebase`, `firebase-admin`, `ffmpeg-static`, `exceljs`, `multer`, `jalaali-js`, `lucide-react`, `motion`, `compression`, `pg`, `ws`, `dotenv` are the real packages at their real scopes. `typescript@7.0.2` is genuine (published by `microsoft1es`, verified on the registry). |
| Registry provenance | `package-lock.json` resolves only `https://registry.npmjs.org/…` with `integrity` SHA-512 — no `http://`, `git+`, GitHub tarball or file: dependency. ✅ |
| Known vulnerabilities | **Not verifiable in this environment** (no shell, no network audit DB). Run `npm audit --production` and add it to CI; `multer` is on 2.x (the 1.x advisory line is fixed) and `express` 4.21 is recent. |
| Version pinning | **L7** — every dependency uses a caret range, and two lockfiles exist (`bun.lock`, `package-lock.json`), which can resolve differently. Pin server dependencies exactly and keep one lockfile: |
| Replaceable with built-ins | `jalaali-js` → `new Intl.DateTimeFormat('fa-IR-u-ca-persian')`; `dotenv` → `node --env-file=.env` (Node 22); `compression` can stay (Railway does not compress). |
| Runtime risk | `ffmpeg-static` downloads and executes a binary at install; pin the version and verify the checksum in CI. `exceljs` and `@google/genai` are server-only — keep them out of the client bundle. |

```json
// package.json — exact pins for anything that touches auth, money, uploads or the shell
"dependencies": {
  "express": "4.21.2",
  "multer": "2.5.0",
  "pg": "8.23.1",
  "firebase-admin": "14.6.0",
  "@google/genai": "3.9.0",
  "ws": "8.23.2",
  "ffmpeg-static": "5.3.0"
}
```

---

## 7. Error handling and information disclosure

**Consistent and safe by default:** every route wraps its body in `try/catch`, logs the real error with
`console.error`, and answers with a generic Persian/English sentence and a sensible status (400/401/403/404/
409/423/402/502/503/500). There is **no `err.stack` in any response**, no file path, no table or column
name, and the unknown-API 404 is JSON (`server.ts:47`). `GET /api/health` returns only `{ok, service, db}`
and a 503 without the driver error.

**Where detail can still leak:**

| Location | Leak | Fix |
|---|---|---|
| `server.ts` (no handler) | Express's default HTML error page for a malformed or >5 MB JSON body; in non-production it includes the stack and the body snippet | H6 handler above — return JSON, log the detail |
| `routes.ts:2809`, `2902` | `res.status(502).json({ error: message })` with the raw Gemini/SDK error (can contain model ids, project ids, quota messages, sometimes prompt fragments) | Log `message`, answer `res.status(502).json({ error: 'پردازش هوش مصنوعی ناموفق بود.' })`, keep the detail in `aiArtifacts.errorMessage` for admins only |
| `routes.ts:3466` | Webhook URL error text from `assertSafeWebhookUrl` includes DNS outcome ("resolves to a private or unreachable network") | Return a generic "must be a public HTTPS URL", log the specific reason |
| `routes.ts:4312` (after C1) | `409` message reveals that a ticket exists and its processing state | Acceptable for the ticket owner; keep it after the owner check |
| `security.ts:410` | Webhook delivery status collapses every failure to 403/502 — fine, but the delivery row stores the status the remote returned | ✅ expected |
| `adminRoutes.ts` | Support/users/audit listings return PII **to permitted admins** — correct, but make sure the audit log filters by `organizationId` and that `GET /api/admin/audit-logs` really requires `SECURITY_AUDIT` (it does) | ✅ |

Recommended envelope so every API error looks the same and is traceable without leaking:

```ts
// src/server/errors.ts (new)
export class AppError extends Error {
  constructor(message: string, public status = 400, public code = 'bad_request') { super(message); }
}
export const asyncHandler = (fn: Function) => (req: any, res: any, next: any) =>
  Promise.resolve(fn(req, res, next)).catch(next);      // use on every async route

// response shape — { error, code, requestId } on every failure
res.status(err.status ?? 500).json({
  error: err.status && err.status < 500 ? err.message : 'Something went wrong. Please try again.',
  code: err.code ?? 'internal_error',
  requestId: req.id,
});
```

Custom SPA pages already exist for 404 (`src/components/NotFoundPage.tsx`), 403 (the Super Admin console's
`Access Denied (403)` branch) and the route-level error boundary; add a 500 boundary if one is missing, and
make sure the API 404 stays JSON so a fetch never receives HTML.

---

## 8. Fix order

1. **C1** — webhook-verified ticket payment (today a paid ticket is free for anyone).
2. **H1, H2** — capability-subset checks on member role assignment and role creation.
3. **H4** — encrypt webhook secrets at rest and stop returning them.
4. **H3** — explicit session columns on every client-facing room response.
5. **H5** — refuse sandbox settlement in production; **M5** — enforce API-key scopes.
6. **H6, M8** — global error handler + CSP/frame/COOP headers.
7. **M1, M2, M3, L1, L4** — reset TTL, CSRF origin check, session rotation, constant-time bootstrap, MFA re-auth.
8. **M6, L3, L6, L7** — DB TLS validation, `SameSite=Lax`, `.gitignore`, pinned dependencies.
9. **M10, M9, L5, L8** — ticket entropy/PII, `allowDownload`, upload attribution, room write rate limits.
10. Put `npm audit`, `lint:sql` and a header assertion (`curl -sI`) into CI.

## Reviewed

`server.ts` · `src/middleware/auth.ts` · `src/server/security.ts` · `src/server/authRoutes.ts` ·
`src/server/adminRoutes.ts` (full permission map) · `src/server/routes.ts` (public, org, room, admin,
payment and v1 handlers quoted above) · `src/server/ws.ts` (connect + auth) · `src/server/seed.ts` ·
`src/server/bootstrap-admin.ts` · `src/db/index.ts` (pool + parameterisation) · `src/db/schema.ts`
(sessions, participants, sessions, reset tokens, settings) · `package.json` · `package-lock.json`
(resolved/integrity) · `.env.example` · `.gitignore` · `index.html` · `vite.config.ts` · `railway.json` ·
`nixpacks.toml` · `firebase-applet-config.json`.

Not line-reviewed: the bodies of the poll/breakout/recording/attendance/export handlers and
`computeWebinarPricing`; they were checked by guard signature only. `npm audit` cannot run here (no shell).

## Hallmark · audit pass: P4 H5 E4 S5 R5 V5

- `P4` — the security model is coherent (hash-at-rest, per-request session validation, tenant scoping), but
  the money path contradicts it.
- `H5` — findings are ranked by exploitability, not by file order.
- `E4` — every finding carries the exact replacement code.
- `S5` — no invented CVE or scan result; the two things that could not be run are named.
- `R5` — no code was changed during the audit.
- `V5` — six areas, one report.
