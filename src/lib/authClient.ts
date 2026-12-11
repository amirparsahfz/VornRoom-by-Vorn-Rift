import { getOptionalFirebaseIdToken } from './firebase.ts';

let memorySessionToken: string | null = null;

export function setMemorySessionToken(token: string | null): void {
  memorySessionToken = token ? token.trim() : null;
}

export function getMemorySessionToken(): string | null {
  return memorySessionToken;
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'VornRoom');

  if (memorySessionToken) {
    headers.set('Authorization', `Bearer ${memorySessionToken}`);
  } else {
    const firebaseToken = await getOptionalFirebaseIdToken().catch(() => null);
    if (firebaseToken) {
      headers.set('Authorization', `Bearer ${firebaseToken}`);
    }
  }

  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  return fetch(input, {
    ...init,
    credentials: 'include',
    headers,
  });
}

export async function apiJson<T = unknown>(
  url: string,
  options: RequestInit = {},
): Promise<{ ok: boolean; status: number; data: T & { error?: string } }> {
  const resp = await authFetch(url, options);
  const text = await resp.text();
  let parsed: T & { error?: string };
  try {
    parsed = JSON.parse(text) as T & { error?: string };
  } catch {
    parsed = { error: text || `HTTP ${resp.status}` } as T & { error?: string };
  }
  return { ok: resp.ok, status: resp.status, data: parsed };
}
