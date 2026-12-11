/**
 * Minimal Zarinpal v4 client.
 *
 * Amounts are Toman everywhere outside this module; the gateway expects Rial,
 * so the conversion happens in one place here.
 *
 * Docs: https://docs.zarinpal.com/paymentGateway/
 */

const REQUEST_TIMEOUT_MS = 15_000;

export type PaymentMode = 'zarinpal' | 'simulation' | 'unconfigured';

export interface ZarinpalConfig {
  merchantId: string;
  apiBase: string;
  startPayBase: string;
}

export type PaymentResult<T> = { ok: true } & T | { ok: false; error: string; code?: number };

interface GatewayEnvelope {
  data?: unknown;
  errors?: unknown;
}

function envValue(env: NodeJS.ProcessEnv | Record<string, string | undefined>, key: string) {
  const value = env[key];
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/**
 * Which checkout path is active:
 * - `zarinpal`     real gateway (merchant id configured)
 * - `simulation`   local fake flow, development only
 * - `unconfigured` no gateway; paid checkout must be refused
 */
export function getPaymentMode(env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env): PaymentMode {
  if (envValue(env, 'ZARINPAL_MERCHANT_ID')) return 'zarinpal';
  const isProduction = envValue(env, 'NODE_ENV') === 'production';
  const simulationDisabled = envValue(env, 'PAYMENT_SIMULATION') === 'false';
  if (!isProduction && !simulationDisabled) return 'simulation';
  return 'unconfigured';
}

export function getZarinpalConfig(
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): ZarinpalConfig | null {
  const merchantId = envValue(env, 'ZARINPAL_MERCHANT_ID');
  if (!merchantId) return null;
  const sandbox = envValue(env, 'ZARINPAL_SANDBOX') === 'true';
  const host = sandbox ? 'https://sandbox.zarinpal.com' : 'https://payment.zarinpal.com';
  return {
    merchantId,
    apiBase: `${host}/pg/v4`,
    startPayBase: `${host}/pg/StartPay`,
  };
}

export function buildStartPayUrl(config: ZarinpalConfig, authority: string): string {
  return `${config.startPayBase}/${encodeURIComponent(authority)}`;
}

function toRial(amountToman: number): number {
  return Math.round(amountToman * 10);
}

function readCode(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function readMessage(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) return value.trim();
  return undefined;
}

/** Pulls the first error message/code out of either envelope shape. */
function gatewayError(
  body: GatewayEnvelope | null,
): { ok: false; error: string; code?: number } {
  if (!body) return { ok: false, error: 'پاسخ نامعتبر از درگاه پرداخت دریافت شد.' };

  const errors = body.errors;
  if (Array.isArray(errors) && errors.length > 0) {
    const first = errors[0] as { code?: unknown; message?: unknown } | undefined;
    return {
      ok: false,
      error: readMessage(first?.message) ?? 'درخواست درگاه پرداخت رد شد.',
      code: readCode(first?.code),
    };
  }
  if (errors && typeof errors === 'object') {
    const e = errors as { code?: unknown; message?: unknown };
    return {
      ok: false,
      error: readMessage(e.message) ?? 'درخواست درگاه پرداخت رد شد.',
      code: readCode(e.code),
    };
  }

  const data = body.data;
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const d = data as { code?: unknown; message?: unknown };
    const message = readMessage(d.message);
    if (message) return { ok: false, error: message, code: readCode(d.code) };
  }

  return {
    ok: false,
    error: 'درگاه پرداخت پاسخ موفق نداد.',
    code: readCode((data as { code?: unknown } | undefined)?.code),
  };
}

async function postJson(
  url: string,
  payload: Record<string, unknown>,
  fetchImpl: typeof fetch,
): Promise<{ response: Response; body: GatewayEnvelope | null }> {
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  let body: GatewayEnvelope | null = null;
  try {
    body = (await response.json()) as GatewayEnvelope;
  } catch {
    body = null;
  }
  return { response, body };
}

export async function requestPayment(
  config: ZarinpalConfig,
  input: {
    amountToman: number;
    description: string;
    callbackUrl: string;
    mobile?: string;
    email?: string;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<PaymentResult<{ authority: string }>> {
  try {
    const payload: Record<string, unknown> = {
      merchant_id: config.merchantId,
      amount: toRial(input.amountToman),
      callback_url: input.callbackUrl,
      description: input.description,
    };
    const metadata: Record<string, string> = {};
    if (input.mobile) metadata.mobile = input.mobile;
    if (input.email) metadata.email = input.email;
    if (Object.keys(metadata).length > 0) payload.metadata = metadata;

    const { response, body } = await postJson(`${config.apiBase}/payment/request.json`, payload, fetchImpl);
    const data = body && body.data && typeof body.data === 'object' ? (body.data as Record<string, unknown>) : null;
    const code = readCode(data?.code);
    const authority = typeof data?.authority === 'string' ? data.authority : undefined;

    if (!response.ok || code !== 100 || !authority) {
      return gatewayError(body);
    }

    return { ok: true, authority };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'ارتباط با درگاه پرداخت برقرار نشد.' };
  }
}

export async function verifyPayment(
  config: ZarinpalConfig,
  input: { amountToman: number; authority: string },
  fetchImpl: typeof fetch = fetch,
): Promise<PaymentResult<{ refId: string; code: number }>> {
  try {
    const { response, body } = await postJson(
      `${config.apiBase}/payment/verify.json`,
      {
        merchant_id: config.merchantId,
        amount: toRial(input.amountToman),
        authority: input.authority,
      },
      fetchImpl,
    );

    const data = body && body.data && typeof body.data === 'object' ? (body.data as Record<string, unknown>) : null;
    const code = readCode(data?.code);
    const refId = data?.ref_id !== undefined && data?.ref_id !== null ? String(data.ref_id) : undefined;

    // 100 = verified now, 101 = already verified (idempotent replay).
    if (!response.ok || (code !== 100 && code !== 101) || !refId) {
      return gatewayError(body);
    }

    return { ok: true, refId, code };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'ارتباط با درگاه پرداخت برقرار نشد.' };
  }
}
