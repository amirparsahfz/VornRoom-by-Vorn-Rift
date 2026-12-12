# Design: production copy cleanup + real Zarinpal payments

Status: implemented 2026-12-12 (pending user review)
Scope: user-visible marketing copy, organization billing, public webinar ticketing.
Out of scope: DB schema changes, refunds, tax engine, new payment providers.

## 1. Copy changes

### 1.1 Hero and header

| File | Before | After |
| --- | --- | --- |
| `PublicPages.tsx` hero | `کلاس و وبینار زنده، بدون سردرد` | `کلاس و وبینار زنده، بدون دردسر` |
| `PublicPages.tsx` hero (EN) | `Live classes and webinars, without the tool noise` | `Live classes and webinars, without the hassle` |
| `PublicPages.tsx` home header | `Toman · Jalali · RTL` | removed |
| `PublicPages.tsx` hero lead | `... همه‌چی تو یه صفحه‌ست و قیمتش هم به تومانه.` | `... همه‌چی تو یه صفحه‌ست.` |
| `PublicPages.tsx` hero lead (EN) | `... one page, priced in Toman.` | `... one page.` |

### 1.2 Remove currency from marketing copy, keep the price unit

`formatToman()` stays unchanged, so amounts next to plans and tickets still read `۴۹۰,۰۰۰ تومان`.

| File / line | Before | After |
| --- | --- | --- |
| `PublicPages.tsx` webinars meta | `بلیط‌فروشی به تومان` / `Ticketing in Toman` | `بلیط‌فروشی آنلاین` / `Online ticketing` |
| `PublicPages.tsx` webinars lead | `بلیط رایگان یا پولی، به تومان، با کد تخفیف...` | `بلیط رایگان یا پولی، با کد تخفیف...` |
| `PublicPages.tsx` webinars notes | `قیمت‌ها به تومانه و هزینه‌ی مخفی نداره.` | `قیمت شفافه و هزینه‌ی مخفی نداره.` |
| `PublicPages.tsx` pricing heading | `قیمت‌ها به تومان؛ بدون ستاره، بدون پاورقی` | `قیمت شفاف؛ بدون ستاره، بدون پاورقی` |
| `PublicPages.tsx` home feature cards | `وبینار و بلیط، به تومان` / `Webinars and Toman tickets` | `وبینار و بلیط` / `Webinars and ticketing` |
| `PublicPages.tsx` home feature detail | `بلیط به تومان، کد تخفیف...` | `بلیط، کد تخفیف...` |
| `PublicPages.tsx` feature title | `Free and paid entitlements in Toman` | `Free and paid entitlements` |
| `PublicLayout.tsx` footer | `... و فروش بلیط به تومان.` | `... و فروش بلیط.` |
| `OrganizerDashboard.tsx` billing tab label | `Billing (Toman)` | `Billing` |
| `OrganizerDashboard.tsx` ticketing labels | `فروش بلیط وبینار (به تومان)` / `Toman ticket tiers...` / `انواع بلیط (تومان)` | remove the `(تومان)` / `Toman` from the descriptive label only |

Admin-only Super Admin labels such as `قیمت ماهانه (تومان)` stay: they are data-entry labels, not marketing copy.

## 2. Payments: replace simulation with Zarinpal

### 2.1 Current state

- Organization upgrades: `POST /api/orgs/:orgId/billing/checkout-sandbox` creates a fake pending invoice, and `verify-sandbox` activates the plan after a fake "verify" click.
- Webinar tickets: `POST /api/public/webinars/:sessionId/register` returns `provider: 'zarinpal_sandbox'`, and the UI shows two "simulate" buttons.
- No real gateway client exists. The only Zarinpal reference is the string `zarinpal_sandbox`.

### 2.2 Gateway modes

A single resolver decides the mode:

1. **`zarinpal`** — `ZARINPAL_MERCHANT_ID` is set. Real request/verify calls.
2. **`simulation`** — only when `NODE_ENV !== 'production'` and `PAYMENT_SIMULATION !== 'false'`. Keeps the existing fake flow for local development, clearly labeled only in the dev UI.
3. **`unconfigured`** — production without a merchant ID. Paid checkout returns HTTP 503 with a clear message; the UI disables paid buttons instead of faking success.

This means production never shows a fake gateway, even if the merchant ID is missing.

### 2.3 New module `src/server/zarinpal.ts`

- Reads config from env, never logs the merchant ID.
- `requestPayment({ amountToman, description, callbackUrl, mobile?, email? })`
  - `POST https://payment.zarinpal.com/pg/v4/payment/request.json`
  - amount is sent in **Rial** (`amountToman * 10`) because Zarinpal v4 expects Rial.
  - returns `{ authority }` or a typed error.
- `verifyPayment({ amountToman, authority })`
  - `POST https://payment.zarinpal.com/pg/v4/payment/verify.json`
  - same Rial amount.
  - success on code `100` or `101` (already verified), returns `refId`.
- `ZARINPAL_SANDBOX=true` switches both URLs to `sandbox.zarinpal.com` for gateway tests.
- 15-second timeout with `AbortSignal.timeout`.
- Handles both `{ data, errors }` response shapes.

### 2.4 Organization billing

- `POST /api/orgs/:orgId/billing/checkout` (auth + `BILLING_MANAGE`):
  - same plan/coupon validation as today.
  - creates a `payments` row with `provider: 'zarinpal'`, `status: 'pending'`.
  - calls `requestPayment` with `callback_url = ${APP_URL}/api/payments/zarinpal/org`.
  - stores the authority in `payments.referenceCode` (existing unique column; no schema change).
  - returns `{ redirectUrl }`.
- `GET /api/payments/zarinpal/org` (public callback):
  - reads `Authority` and `Status` (case-insensitive).
  - `Status !== 'OK'` → mark `cancelled`, redirect to `/dashboard?billing=failed`.
  - calls `verifyPayment`; verifies the stored amount.
  - atomically claims the row (`status = 'pending'`), creates the subscription, marks the coupon used, writes the audit event, stores `refId` in `payments.metadata`.
  - idempotent: an already-paid authority redirects to success.
  - redirects to `/dashboard?billing=success`.
- `OrganizerDashboard`:
  - `startUpgrade` posts to the new endpoint and calls `window.location.assign(redirectUrl)`.
  - remove sandbox notice, "ارتقا (آزمایشی)", "پرداخت‌های آزمایشی", and the two verify buttons.
  - show a success/failure notice from the `billing` query param on load.

### 2.5 Public webinar tickets

- `POST /api/public/webinars/:sessionId/register`:
  - free ticket: unchanged.
  - paid ticket: insert the registration, call `requestPayment` with `callback_url = ${APP_URL}/api/payments/zarinpal/webinar`, store the authority in `webinarRegistrations.paymentRef`, return `{ gateway: { provider: 'zarinpal', redirectUrl } }`.
  - if the gateway request fails: mark the registration `failed` and return 502.
- `GET /api/payments/zarinpal/webinar` (public callback):
  - same Authority/Status handling and server-side verify.
  - on success: atomically mark `paid`, increment `soldCount`, increment the coupon, write audit + webhook, redirect to `/webinars?ticket=<ticketCode>`.
  - on failure: redirect to `/webinars?payment=failed`.
- `PublicPages`:
  - paid registration redirects the browser to Zarinpal.
  - on `/webinars?ticket=CODE`, auto-fill and look up the ticket, then show the pass.
  - on `payment=failed`, show a clear retry message.
  - in `simulation` mode only, keep the existing simulate buttons.

### 2.6 Environment and Railway

New variables:

| Variable | Required | Purpose |
| --- | --- | --- |
| `ZARINPAL_MERCHANT_ID` | production | 36-character gateway ID from the Zarinpal panel |
| `ZARINPAL_SANDBOX` | no (default `false`) | use Zarinpal's own sandbox |
| `PAYMENT_SIMULATION` | no (dev only) | set `false` to disable the local fake flow |

`APP_URL` becomes required in production because it builds the callback URL. The Zarinpal panel must have the production domain/IP registered; callbacks are `${APP_URL}/api/payments/zarinpal/org` and `${APP_URL}/api/payments/zarinpal/webinar`.

### 2.7 Data and compatibility

- No schema migration: `payments.referenceCode` and `webinarRegistrations.paymentRef` already hold unique strings.
- Existing historical payments keep their `sandbox` provider value and remain readable.
- Free plans and free tickets behave exactly as today.
- Refunds, partial refunds, and installment payments remain out of scope.

## 3. Verification plan

1. `npx tsc --noEmit`.
2. `npx vite build`; confirm bundle sizes and no `dist/src`.
3. Copy grep: no `سردرد`, no marketing `به تومان`/`Toman` outside price formatting and admin data-entry labels, no `آزمایشی`/`sandbox` in public or organizer UI.
4. Payment unit check with a local mock HTTP server: request success, request error, verify 100, verify 101, verify failure, timeout.
5. Production smoke with no merchant ID: paid checkout returns 503, UI has no fake buttons, free ticket still works, `/api/health/live` 200.
6. Sandbox gateway smoke (`ZARINPAL_SANDBOX=true` + test merchant ID): request returns an authority and the redirect URL is well-formed. A real card payment is left for the user because it requires a browser and a card.
7. Verify callback idempotency by replaying the same authority twice: only one subscription / one seat increment.

## 4. Open item before implementation

The user must provide (or add later in Railway) a Zarinpal merchant ID. Without it, code and UI can be completed and tested, but production paid checkout stays intentionally disabled.

## 5. Implementation notes and verification (2026-12-12)

- Implemented in: `src/server/zarinpal.ts`, `src/server/routes.ts`, `src/context/AppContext.tsx`, `src/server/authRoutes.ts`, `src/components/PublicPages.tsx`, `src/components/OrganizerDashboard.tsx`, `src/components/PublicLayout.tsx`, `src/shared/i18n.ts`, `.env.example`, `README.md`.
- Paid org upgrade and paid webinar ticket both go through real Zarinpal request/verify; the simulation branch stays available only outside production (`getPaymentMode() === 'simulation'`).
- Sandbox routes (`checkout-sandbox` / `verify-sandbox`) and the public simulated ticket verify endpoint return 404 outside simulation mode, so production cannot fake a settlement.
- Coupons are consumed on successful settlement (org callback, paid-ticket callback) rather than at invoice creation.

Verification performed:

- `npm run test:payments`: 7/7 pass (Rial conversion, request error, verify 100/101, verify failure, network error, mode resolver, start-pay URL).
- `npx tsc --noEmit`: exit 0. `npx vite build`: success, no `dist/src`.
- Copy grep: no `?????`, `Toman � Jalali � RTL`, marketing `?? ?????`/`Toman`, or sandbox wording left; price labels still render `?????` via `formatToman`.
- Production smoke (no merchant ID, port 4190): `/api/health/live` 200, `/` 200, platform config `paymentMode: 'unconfigured'`, both payment callbacks 404.
- Production smoke (dummy 36-char merchant ID, port 4191): platform config `paymentMode: 'zarinpal'`; unknown authority redirects to `/dashboard?billing=failed` and `/webinars?payment=failed`.
- Development smoke (port 4192): platform config `paymentMode: 'simulation'`.
- Zarinpal sandbox network smoke: `requestPayment` against `https://sandbox.zarinpal.com/pg/v4` returned a real authority (`S000...`), confirming the URL, payload and response parser.

Remaining for production: set `ZARINPAL_MERCHANT_ID` and `APP_URL` in Railway, register the two callback URLs in the Zarinpal panel, and complete one real card payment to confirm end-to-end settlement.

