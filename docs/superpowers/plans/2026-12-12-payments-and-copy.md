# Payments and Copy Cleanup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove test/sandbox wording and marketing currency mentions, and replace simulated checkout with real Zarinpal request/verify for organization plans and public webinar tickets.

**Architecture:** A small Zarinpal client module handles request/verify. A mode resolver returns `zarinpal` (merchant ID present), `simulation` (development only), or `unconfigured` (production without a merchant ID). Routes create a pending record, send the buyer to Zarinpal, and settle only after a server-side verify callback. Existing DB columns store the gateway authority, so no schema migration.

**Tech Stack:** TypeScript, Express, Drizzle ORM/PostgreSQL, React 19, Vite, Node `fetch`/`AbortSignal.timeout`, Node built-in test runner through `tsx`.

**Spec:** `docs/design/payments-and-copy.md`

## Global Constraints

- No DB schema changes. Use `payments.referenceCode`, `payments.metadata`, and `webinarRegistrations.paymentRef` for gateway data.
- Do not change architecture, routes unrelated to payments, visual design, RTL, Frosted Violet theme, or the existing free flows.
- Keep `formatToman()` unchanged: prices next to plans/tickets still show `تومان`.
- All Zarinpal amounts are sent in Rial: `amountToman * 10`.
- Fixed callback paths: `/api/payments/zarinpal/org` and `/api/payments/zarinpal/webinar`.
- Production with no `ZARINPAL_MERCHANT_ID` must never fake a successful payment.
- Do not add npm packages. Node >= 22 is the floor.
- Do not commit. The previous cleanup is staged and awaiting user review; stage this work on top of it.
- Persian copy must use the exact strings in the spec.

## Review Focus

- Missing merchant ID in production: paid actions return a clear 503 and no fake success state exists.
- Buyer cancels or fails at the gateway: no subscription is created, no seat is sold, and the UI can retry.
- Duplicate/replayed callback: exactly one subscription or one seat increment.
- Amount mismatch or an unknown authority: callback refuses to settle, even when `Status=OK`.
- Zarinpal network timeout: the original request returns a clear error and leaves the local record pending or failed, never paid.

---

### Task 1: Zarinpal client and mode resolver

**Files:**
- Create: `src/server/zarinpal.ts`
- Create: `scripts/zarinpal.test.ts`
- Modify: `package.json` (add `test:payments` script)

**Interfaces:**
- Produces:
  - `type PaymentMode = 'zarinpal' | 'simulation' | 'unconfigured'`
  - `getPaymentMode(env?: NodeJS.ProcessEnv): PaymentMode`
  - `interface ZarinpalConfig { merchantId: string; apiBase: string; startPayBase: string }`
  - `getZarinpalConfig(env?: NodeJS.ProcessEnv): ZarinpalConfig | null`
  - `buildStartPayUrl(config: ZarinpalConfig, authority: string): string`
  - `requestPayment(config: ZarinpalConfig, input: { amountToman: number; description: string; callbackUrl: string; mobile?: string; email?: string }, fetchImpl?: typeof fetch): Promise<{ ok: true; authority: string } | { ok: false; error: string; code?: number }>`
  - `verifyPayment(config: ZarinpalConfig, input: { amountToman: number; authority: string }, fetchImpl?: typeof fetch): Promise<{ ok: true; refId: string; code: number } | { ok: false; error: string; code?: number }>`

- [ ] **Step 1: Write the failing tests**

Create `scripts/zarinpal.test.ts` with tests that capture the request body and return fake gateway responses:

```ts
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStartPayUrl,
  getPaymentMode,
  requestPayment,
  verifyPayment,
  type ZarinpalConfig,
} from '../src/server/zarinpal.ts';

const config: ZarinpalConfig = {
  merchantId: 'm'.repeat(36),
  apiBase: 'https://api.test/pg/v4',
  startPayBase: 'https://pay.test/pg/StartPay',
};

function jsonResponse(body: unknown, status = 200): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
}

test('request converts Toman to Rial and returns authority', async () => {
  let sent: any;
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    sent = JSON.parse(String(init.body));
    return jsonResponse({ data: { code: 100, authority: 'A00000000000000000000000000000000001' }, errors: [] });
  }) as typeof fetch;

  const result = await requestPayment(
    config,
    { amountToman: 490000, description: 'Pro plan', callbackUrl: 'https://app.test/cb' },
    fetchImpl,
  );

  assert.equal(result.ok, true);
  assert.equal(sent.amount, 4900000);
  assert.equal(sent.merchant_id, config.merchantId);
  assert.equal(sent.callback_url, 'https://app.test/cb');
  if (result.ok) assert.equal(result.authority, 'A00000000000000000000000000000000001');
});

test('request returns the gateway error message', async () => {
  const fetchImpl = (async () =>
    jsonResponse({ data: [], errors: { code: -9, message: 'validation failed' } })) as typeof fetch;

  const result = await requestPayment(
    config,
    { amountToman: 1000, description: 'x', callbackUrl: 'https://app.test/cb' },
    fetchImpl,
  );

  assert.deepEqual(result, { ok: false, error: 'validation failed', code: -9 });
});

test('verify accepts code 100 and 101', async () => {
  for (const code of [100, 101]) {
    const fetchImpl = (async () =>
      jsonResponse({ data: { code, ref_id: 12345 }, errors: [] })) as typeof fetch;
    const result = await verifyPayment(config, { amountToman: 1000, authority: 'A1' }, fetchImpl);
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.refId, '12345');
      assert.equal(result.code, code);
    }
  }
});

test('verify rejects a failed code', async () => {
  const fetchImpl = (async () =>
    jsonResponse({ data: [], errors: { code: -51, message: 'failed' } })) as typeof fetch;
  const result = await verifyPayment(config, { amountToman: 1000, authority: 'A1' }, fetchImpl);
  assert.deepEqual(result, { ok: false, error: 'failed', code: -51 });
});

test('network failure becomes a typed error', async () => {
  const fetchImpl = (async () => {
    throw new Error('socket hang up');
  }) as typeof fetch;
  const result = await requestPayment(
    config,
    { amountToman: 1000, description: 'x', callbackUrl: 'https://app.test/cb' },
    fetchImpl,
  );
  assert.equal(result.ok, false);
});

test('mode resolver never fakes production', () => {
  assert.equal(getPaymentMode({ ZARINPAL_MERCHANT_ID: 'm'.repeat(36) } as NodeJS.ProcessEnv), 'zarinpal');
  assert.equal(getPaymentMode({ NODE_ENV: 'production' } as NodeJS.ProcessEnv), 'unconfigured');
  assert.equal(getPaymentMode({ NODE_ENV: 'development' } as NodeJS.ProcessEnv), 'simulation');
  assert.equal(
    getPaymentMode({ NODE_ENV: 'development', PAYMENT_SIMULATION: 'false' } as NodeJS.ProcessEnv),
    'unconfigured',
  );
});

test('start pay URL uses the configured base', () => {
  assert.equal(buildStartPayUrl(config, 'A1'), 'https://pay.test/pg/StartPay/A1');
});
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `npx tsx --test scripts/zarinpal.test.ts`
Expected: FAIL because `src/server/zarinpal.ts` does not exist.

- [ ] **Step 3: Implement `src/server/zarinpal.ts`**

Implement the exported signatures above. Required behavior:
- `getPaymentMode`: merchant ID wins; otherwise `simulation` only when `NODE_ENV !== 'production'` and `PAYMENT_SIMULATION !== 'false'`; otherwise `unconfigured`.
- `getZarinpalConfig`: return `null` without a merchant ID. Use `sandbox.zarinpal.com/pg/v4` and `/pg/StartPay` when `ZARINPAL_SANDBOX === 'true'`, otherwise `payment.zarinpal.com`.
- `requestPayment`: `POST ${apiBase}/payment/request.json`; JSON body `merchant_id`, `amount` in Rial, `callback_url`, `description`, and `metadata` only when mobile/email exist. Use `AbortSignal.timeout(15000)`.
- `verifyPayment`: `POST ${apiBase}/payment/verify.json`; JSON body `merchant_id`, `amount` in Rial, `authority`. Accept `data.code` 100 or 101; `refId = String(data.ref_id)`.
- Both functions catch thrown errors and return `{ ok: false, error: message }`. Read errors from `errors.message` or `data.message`; never include the merchant ID in an error.
- Define `PaymentGatewayError` only if needed; do not add dependencies.

- [ ] **Step 4: Add the test script**

In `package.json` scripts add:

```json
"test:payments": "tsx --test scripts/zarinpal.test.ts"
```

- [ ] **Step 5: Run the tests and confirm they pass**

Run: `npm run test:payments`
Expected: all tests pass.

- [ ] **Step 6: Type-check**

Run: `npx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 7: Stage the files**

Run: `git add src/server/zarinpal.ts scripts/zarinpal.test.ts package.json`
Do not commit.

---

### Task 2: Expose payment mode and clean marketing copy

**Files:**
- Modify: `src/context/AppContext.tsx`
- Modify: `src/server/routes.ts` (platform config response)
- Modify: `src/server/authRoutes.ts` (bootstrap status response)
- Modify: `src/shared/i18n.ts`
- Modify: `src/components/PublicPages.tsx`
- Modify: `src/components/PublicLayout.tsx`
- Modify: `src/components/OrganizerDashboard.tsx` (copy only)

**Interfaces:**
- Consumes: `getPaymentMode()` from Task 1.
- Produces: `platformConfig.paymentMode: 'zarinpal' | 'simulation' | 'unconfigured'` available through `useApp()`.

- [ ] **Step 1: Capture the failing copy checks**

Run:

```powershell
rg -n "سردرد|Toman · Jalali · RTL|بلیط‌فروشی به تومان|قیمت‌ها به تومان|priced in Toman|Ticketing in Toman|sandbox mode here" src
```

Expected: matches in `PublicPages.tsx` and `PublicLayout.tsx`.

- [ ] **Step 2: Add `paymentMode` to the public config**

In `src/context/AppContext.tsx`, add `paymentMode: 'zarinpal' | 'simulation' | 'unconfigured';` to `PublicPlatformConfig`.

In `src/server/routes.ts` and `src/server/authRoutes.ts`, import `getPaymentMode` from `./zarinpal.ts` and add `paymentMode: getPaymentMode()` next to `featureFlags` in both public config payloads.

- [ ] **Step 3: Replace the copy**

Apply the exact strings from `docs/design/payments-and-copy.md`:

- Hero: `کلاس و وبینار زنده، بدون دردسر` / `Live classes and webinars, without the hassle`.
- Remove the entire `Toman · Jalali · RTL` paragraph.
- Hero lead: `... همه‌چی تو یه صفحه‌ست.` / `... one page.`
- Webinars meta: `بلیط‌فروشی آنلاین` / `Online ticketing`.
- Webinars lead: remove `به تومان،` / `Toman-priced`.
- Webinars notes: `قیمت شفافه و هزینه‌ی مخفی نداره.` / `Clear pricing with no hidden fees.`
- Pricing heading: `قیمت شفاف؛ بدون ستاره، بدون پاورقی` / `Clear pricing, with nothing in the small print`.
- Feature card: `وبینار و بلیط` / `Webinars and ticketing`; detail `بلیط، کد تخفیف...`; title `Free and paid entitlements`.
- Footer: `... و فروش بلیط.` / `... and ticketing.`
- Organizer labels: `Billing`, and remove `(تومان)` / `Toman` from descriptive ticketing labels only.

In `src/shared/i18n.ts`, rename `sandboxNotice` to `paymentNotice` and use:
- fa: `پرداخت از طریق درگاه امن انجام می‌شود؛ پلن پس از تأیید پرداخت فعال می‌شود.`
- en: `Secure gateway checkout — your plan activates after payment is verified.`

Update the two usages (`PublicPages.tsx` pricing page and `OrganizerDashboard.tsx` billing tab).

Replace the webinar note about the test gateway with:
- fa: `پرداخت امن از طریق درگاه بانکی انجام می‌شود.`
- en: `Checkout runs through a secure bank gateway.`

- [ ] **Step 4: Verify the copy is gone**

Run the same `rg` command from Step 1.
Expected: no matches.

Run:

```powershell
rg -n "بدون دردسر|قیمت شفاف|بلیط‌فروشی آنلاین" src
```

Expected: matches in `PublicPages.tsx`.

- [ ] **Step 5: Type-check and build**

Run: `npx tsc --noEmit`
Expected: exit 0.

Run: `npx vite build`
Expected: build succeeds.

- [ ] **Step 6: Stage the files**

Run: `git add src/context/AppContext.tsx src/server/routes.ts src/server/authRoutes.ts src/shared/i18n.ts src/components/PublicPages.tsx src/components/PublicLayout.tsx src/components/OrganizerDashboard.tsx`
Do not commit.

---

### Task 3: Real organization billing checkout and callback

**Files:**
- Modify: `src/server/routes.ts`
- Modify: `src/components/OrganizerDashboard.tsx`
- Modify: `.env.example`
- Modify: `README.md`

**Interfaces:**
- Consumes: `getPaymentMode`, `getZarinpalConfig`, `requestPayment`, `verifyPayment`, `buildStartPayUrl` from Task 1.
- Produces:
  - `POST /api/orgs/:orgId/billing/checkout` → `{ redirectUrl: string }` or `{ simulation: true, payment }`, or 503 `{ error }`.
  - `GET /api/payments/zarinpal/org` → redirect to `/dashboard?billing=success` or `/dashboard?billing=failed`.

- [ ] **Step 1: Add the checkout route**

In `src/server/routes.ts`, add `POST /api/orgs/:orgId/billing/checkout` next to the existing sandbox routes. Reuse the existing auth check, plan lookup, coupon validation, discount math, invoice number, and audit fields. Branch on `getPaymentMode()`:

- `unconfigured`: return 503 `{ error: 'درگاه پرداخت هنوز تنظیم نشده است.' }`.
- `simulation`: keep the current fake behavior and return `{ simulation: true, payment }`.
- `zarinpal`: call `requestPayment` with `amountToman`, a description containing the plan name, and `callbackUrl = ${appBase}/api/payments/zarinpal/org`, where `appBase = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '')`.
  - On gateway error, return 502 `{ error }` and do not insert a payment.
  - On success, insert the payment with `provider: 'zarinpal'`, `status: 'pending'`, `referenceCode: authority`, and the existing coupon fields. Return `{ redirectUrl: buildStartPayUrl(config, authority) }`.
  - Do not increment coupon usage here.

- [ ] **Step 2: Add the organization callback route**

Add `GET /api/payments/zarinpal/org` before the SPA fallback. Behavior:

- If mode is not `zarinpal`, respond 404.
- Read `Authority`/`authority` and `Status`/`status` from the query.
- Find the payment by `referenceCode` and `provider = 'zarinpal'`. Unknown authority → redirect `/dashboard?billing=failed`.
- `Status !== 'OK'` → update a pending payment to `cancelled`; redirect failed.
- Call `verifyPayment` with the stored `amountToman`. Failure → update pending to `failed`; redirect failed.
- Atomically claim with `update ... set status = 'verified', metadata = { ...refId } where id = ? and status = 'pending' returning`.
- If no row was claimed, re-read: `verified` → success redirect; anything else → failed redirect.
- On a successful claim, create the subscription with the existing code path, link `payments.subscriptionId`, increment the platform coupon and insert `platformCouponRedemptions` (move this out of the checkout route), and write an audit event `billing.zarinpal_verified` with the authority and amount.
- Redirect to `/dashboard?billing=success`.
- Keep `/checkout-sandbox` and `/verify-sandbox` usable only when mode is `simulation`; otherwise return 404.

- [ ] **Step 3: Update the organizer billing UI**

In `src/components/OrganizerDashboard.tsx`:

- Replace `startSandboxUpgrade` with `startUpgrade(planId)` that posts to `/billing/checkout`.
  - `redirectUrl` → `window.location.assign(redirectUrl)`.
  - `simulation` → reload billing data and show the development notice.
  - 503/502 → show the server error via `setErrorMsg`.
- Show a billing notice on mount by reading `window.location.search`:
  - `billing=success` → `پرداخت با موفقیت ثبت شد.` / `Payment completed.`
  - `billing=failed` → `پرداخت انجام نشد.` / `Payment was not completed.`
  - Set `tab` to `'billing'`, then `window.history.replaceState({}, '', '/dashboard')`.
- Only render the two verify buttons when `platformConfig?.paymentMode === 'simulation'`.
- Remove the amber `paymentNotice` banner from the billing tab.
- Rename the payments section to `تاریخچه پرداخت‌ها` / `Payment history`.
- Change the upgrade button text to `ارتقا` / `Upgrade`.

- [ ] **Step 4: Document the environment**

In `.env.example` add:

```
ZARINPAL_MERCHANT_ID=
ZARINPAL_SANDBOX=false
PAYMENT_SIMULATION=
```

In the `README.md` env table add the three variables and a short note: production requires `ZARINPAL_MERCHANT_ID` and `APP_URL`; the callback path for plans is `${APP_URL}/api/payments/zarinpal/org`.

- [ ] **Step 5: Verify**

Run: `npx tsc --noEmit`
Expected: exit 0.

Run: `npx vite build`
Expected: build succeeds.

Run: `rg -n "checkout-sandbox|verify-sandbox|ارتقا \(آزمایشی\)|پرداخت‌های آزمایشی|Sandbox Payment" src/components`
Expected: no matches.

Callback behavior checks (local database or in-memory mock):

- Call `/api/payments/zarinpal/org?Authority=<unknown>&Status=OK`: expect a redirect to `/dashboard?billing=failed` and no subscription.
- Call with `Status=NOK`: expect `cancelled` and no subscription.
- Replay a successful callback twice: expect one subscription, one coupon redemption, and one `billing.zarinpal_verified` audit event.

- [ ] **Step 6: Stage the files**

Run: `git add src/server/routes.ts src/components/OrganizerDashboard.tsx .env.example README.md`
Do not commit.

---

### Task 4: Real webinar ticket checkout and callback

**Files:**
- Modify: `src/server/routes.ts`
- Modify: `src/components/PublicPages.tsx`
- Modify: `README.md`

**Interfaces:**
- Consumes: the Task 1 gateway client and Task 2 `platformConfig.paymentMode`.
- Produces:
  - Paid registration response: `{ gateway: { provider: 'zarinpal', redirectUrl: string } }`.
  - `GET /api/payments/zarinpal/webinar` → redirect to `/webinars?ticket=<code>` or `/webinars?payment=failed`.

- [ ] **Step 1: Branch the registration route**

In `POST /api/public/webinars/:sessionId/register`:

- Keep free registration unchanged.
- Before inserting a paid registration, check `getPaymentMode()`:
  - `unconfigured` → 503 `{ error: 'درگاه پرداخت هنوز تنظیم نشده است.' }`.
- Insert the paid registration with a local `paymentRef` (`PEND-<random>`) and `paymentStatus: 'pending'`.
- `simulation`: return the existing `{ gateway: { provider: 'zarinpal_sandbox', paymentRef, amountToman }, simulation: true }`.
- `zarinpal`: call `requestPayment` with the total, description, and `callbackUrl = ${appBase}/api/payments/zarinpal/webinar`.
  - Failure → set the registration `paymentStatus = 'failed'`; return 502 `{ error }`.
  - Success → update `paymentRef` to the authority; return `{ gateway: { provider: 'zarinpal', redirectUrl: buildStartPayUrl(config, authority) } }`.

- [ ] **Step 2: Add the webinar callback**

Add `GET /api/payments/zarinpal/webinar` before the SPA fallback:

- If mode is not `zarinpal`, respond 404.
- Read `Authority`/`authority` and `Status`/`status`.
- Find the registration by `paymentRef`; unknown → redirect `/webinars?payment=failed`.
- If already `paid` or `free`, redirect `/webinars?ticket=<ticketCode>` (idempotent).
- `Status !== 'OK'` → set pending to `failed`; redirect `/webinars?payment=failed`.
- Call `verifyPayment` with `totalPaidToman`. Failure → set pending to `failed`; redirect failed.
- Atomically update `paymentStatus = 'paid'`, `paidAt = now` where `status` is still the read status.
- Increment `soldCount`, increment the coupon, write the audit event and `ticket.paid` webhook (reuse the existing blocks).
- Redirect to `/webinars?ticket=<ticketCode>`.

- [ ] **Step 3: Update the public checkout UI**

In `src/components/PublicPages.tsx`:

- After registration, if `d.gateway?.redirectUrl`, call `window.location.assign(d.gateway.redirectUrl)` and return.
- Keep the gateway step only when `d.simulation` is true.
- Refactor ticket lookup into `lookupTicket(code: string)` so both the form and the URL effect use it.
- Add an effect on `route` for `/webinars`:
  - `ticket=<code>` → set the input, call `lookupTicket(code)`, and show the ticket.
  - `payment=failed` → show `پرداخت انجام نشد. دوباره تلاش کن.` / `Payment failed. Try again.`
- In simulation mode, label the gateway `درگاه آزمایشی (فقط توسعه)` / `Test gateway (development only)`.
- When `platformConfig?.paymentMode === 'unconfigured'`, disable the paid submit button and show `پرداخت پولی هنوز فعال نشده است.` / `Paid checkout is not available yet.`
- Remove the old "درگاه آزمایشی زرین‌پال" wording.

- [ ] **Step 4: Document the webinar callback**

In `README.md`, add: the webinar callback is `${APP_URL}/api/payments/zarinpal/webinar`, and the Zarinpal panel must allow the production domain.

- [ ] **Step 5: Verify**

Run: `npx tsc --noEmit`
Expected: exit 0.

Run: `npx vite build`
Expected: build succeeds.

Run: `rg -n "zarinpal_sandbox|درگاه آزمایشی زرین‌پال|Simulate success|Simulate failure" src/components`
Expected: only development-only labels (no user-facing production wording).

Callback behavior checks (local database or in-memory mock):

- Call `/api/payments/zarinpal/webinar?Authority=<unknown>&Status=OK`: expect `/webinars?payment=failed` and no seat increment.
- Call with `Status=NOK`: expect `failed` and no seat increment.
- Replay a successful callback twice: expect one `paid` registration and one sold-seat increment.

- [ ] **Step 6: Stage the files**

Run: `git add src/server/routes.ts src/components/PublicPages.tsx README.md`
Do not commit.

---

### Task 5: End-to-end verification and docs

**Files:**
- Modify: `docs/design/payments-and-copy.md` (status → implemented, verification results)
- Modify: `README.md` if any command or env detail changed

- [ ] **Step 1: Run the automated checks**

Run: `npm run test:payments`
Expected: all tests pass.

Run: `npx tsc --noEmit`
Expected: exit 0.

Run: `npx vite build`
Expected: build succeeds and `dist/src` does not exist.

- [ ] **Step 2: Verify copy constraints**

Run:

```powershell
rg -n "سردرد|Toman · Jalali · RTL|بلیط‌فروشی به تومان|قیمت‌ها به تومان|priced in Toman|Ticketing in Toman|sandbox mode here|ارتقا \(آزمایشی\)|پرداخت‌های آزمایشی" src
```

Expected: no matches.

Run:

```powershell
rg -n "formatToman\(|تومان" src/shared/i18n.ts
```

Expected: `formatToman` still emits `تومان` for price labels.

- [ ] **Step 3: Production smoke with no merchant ID**

Start the server with `NODE_ENV=production`, a free port, and no `ZARINPAL_MERCHANT_ID`.

Verify:

- `GET /api/public/platform-config` returns `paymentMode: 'unconfigured'`.
- `GET /api/health/live` returns 200.
- `GET /` returns the SPA with gzip and `Cache-Control: no-cache`.
- A paid checkout attempt returns 503 with the clear Persian error; no `verified` payment is created.
- A free ticket registration still works if seed data exists.

Stop the server and free the port.

- [ ] **Step 4: Development simulation smoke**

Start with `NODE_ENV=development`, no merchant ID. Verify `GET /api/public/platform-config` returns `paymentMode: 'simulation'`, and the simulated checkout path still works.

- [ ] **Step 5: Zarinpal sandbox smoke (optional, network available)**

Start with `ZARINPAL_SANDBOX=true` and a 36-character test merchant ID. Verify the request endpoint returns an authority and the redirect URL starts with `https://sandbox.zarinpal.com/pg/StartPay/`. A real card payment is left to the user.

- [ ] **Step 6: Update the design doc and stage**

Set the design doc status to `implemented`, record the verification results, and run:

`git add docs/design/payments-and-copy.md docs/superpowers/plans/2026-12-12-payments-and-copy.md README.md`

Do not commit.
