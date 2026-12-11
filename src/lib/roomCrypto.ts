const E2EE_PREFIX = 'e2ee:v1:';

export interface DerivedRoomSecurity {
  aesKey: CryptoKey;
  rawKeyBytes: Uint8Array;
  sasCode: string;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buffer = new ArrayBuffer(binary.length);
  const out = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function isEncryptedPayload(body: string): boolean {
  return body.startsWith(E2EE_PREFIX);
}

export async function deriveRoomSecurityKey(
  sessionId: string,
  passphrase: string,
): Promise<DerivedRoomSecurity> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase.trim()),
    { name: 'PBKDF2' },
    false,
    ['deriveBits', 'deriveKey'],
  );

  const salt = enc.encode(`vornroom-e2ee-v1:${sessionId}`);
  const keyBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: 100_000,
      hash: 'SHA-256',
    },
    baseKey,
    256,
  );

  const rawKeyBytes = new Uint8Array(keyBits);
  const aesKey = await crypto.subtle.importKey(
    'raw',
    rawKeyBytes,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );

  const fingerprintBuf = await crypto.subtle.digest('SHA-256', rawKeyBytes);
  const fpBytes = new Uint8Array(fingerprintBuf);
  const sasCode = Array.from(fpBytes.slice(0, 3))
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join('-');

  return { aesKey, rawKeyBytes, sasCode };
}

export async function computeSessionTransportCode(sessionId: string): Promise<string> {
  const enc = new TextEncoder();
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(`vornroom-dtls:${sessionId}`));
  const bytes = new Uint8Array(digest);
  return Array.from(bytes.slice(0, 3))
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join('-');
}

export async function encryptRoomText(aesKey: CryptoKey, plaintext: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, encoded);
  return `${E2EE_PREFIX}${toBase64(iv)}:${toBase64(new Uint8Array(cipherBuf))}`;
}

export async function decryptRoomText(
  aesKey: CryptoKey | null,
  body: string,
  locale: 'fa' | 'en',
): Promise<{ text: string; encrypted: boolean; locked: boolean }> {
  if (!isEncryptedPayload(body)) {
    return { text: body, encrypted: false, locked: false };
  }
  if (!aesKey) {
    return {
      text:
        locale === 'fa'
          ? '🔒 پیام رمزنگاری‌شده — برای مشاهده کلید رمز جلسه را وارد کنید.'
          : '🔒 Encrypted message — enter room E2EE key to decrypt.',
      encrypted: true,
      locked: true,
    };
  }
  try {
    const rest = body.slice(E2EE_PREFIX.length);
    const [ivB64, ctB64] = rest.split(':');
    if (!ivB64 || !ctB64) throw new Error('Malformed ciphertext');
    const iv = fromBase64(ivB64);
    const ct = fromBase64(ctB64);
    const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aesKey, ct);
    return {
      text: new TextDecoder().decode(plainBuf),
      encrypted: true,
      locked: false,
    };
  } catch {
    return {
      text:
        locale === 'fa'
          ? '🔒 کلید رمزنگاری با این پیام مطابقت ندارد.'
          : '🔒 Unable to decrypt with current room key.',
      encrypted: true,
      locked: true,
    };
  }
}

export function supportsEncodedMediaTransforms(): boolean {
  if (typeof RTCRtpSender === 'undefined') return false;
  return 'createEncodedStreams' in RTCRtpSender.prototype;
}

export function attachEncodedSenderTransform(
  sender: RTCRtpSender,
  aesKey: CryptoKey,
): void {
  const s = sender as RTCRtpSender & {
    createEncodedStreams?: () => {
      readable: ReadableStream<{ data: ArrayBuffer }>;
      writable: WritableStream<{ data: ArrayBuffer }>;
    };
  };
  if (typeof s.createEncodedStreams !== 'function') return;
  try {
    const { readable, writable } = s.createEncodedStreams();
    const transform = new TransformStream({
      async transform(frame: { data: ArrayBuffer }, controller) {
        try {
          const iv = crypto.getRandomValues(new Uint8Array(12));
          const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, frame.data);
          const out = new Uint8Array(12 + cipher.byteLength);
          out.set(iv, 0);
          out.set(new Uint8Array(cipher), 12);
          frame.data = out.buffer;
          controller.enqueue(frame);
        } catch {
          controller.enqueue(frame);
        }
      },
    });
    void readable.pipeThrough(transform).pipeTo(writable).catch(() => {});
  } catch {
    // Fallback cleanly to standard DTLS-SRTP if stream already locked
  }
}

export function attachEncodedReceiverTransform(
  receiver: RTCRtpReceiver,
  aesKey: CryptoKey,
): void {
  const r = receiver as RTCRtpReceiver & {
    createEncodedStreams?: () => {
      readable: ReadableStream<{ data: ArrayBuffer }>;
      writable: WritableStream<{ data: ArrayBuffer }>;
    };
  };
  if (typeof r.createEncodedStreams !== 'function') return;
  try {
    const { readable, writable } = r.createEncodedStreams();
    const transform = new TransformStream({
      async transform(frame: { data: ArrayBuffer }, controller) {
        try {
          const bytes = new Uint8Array(frame.data);
          if (bytes.byteLength <= 16) {
            controller.enqueue(frame);
            return;
          }
          const iv = bytes.slice(0, 12);
          const ct = bytes.slice(12);
          const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aesKey, ct);
          frame.data = plain;
          controller.enqueue(frame);
        } catch {
          // Drop undecipherable frames when E2EE key mismatches
        }
      },
    });
    void readable.pipeThrough(transform).pipeTo(writable).catch(() => {});
  } catch {
    // Fallback cleanly to standard DTLS-SRTP
  }
}
