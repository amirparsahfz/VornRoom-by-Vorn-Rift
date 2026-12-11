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
  return { ok: status >= 200 && status < 300, status, json: async () => body } as unknown as Response;
}

test('request converts Toman to Rial and returns authority', async () => {
  let sent: Record<string, unknown> = {};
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
