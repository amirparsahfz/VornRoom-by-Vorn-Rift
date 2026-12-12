import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { NextFunction, Request, Response } from 'express';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { auditEvents, securityEvents, webhookDeliveries, webhookEndpoints } from '../db/schema.ts';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);

const EPHEMERAL_ROOM_SECRET = crypto.randomBytes(32).toString('hex');
const EPHEMERAL_WEBHOOK_SECRET = crypto.randomBytes(32).toString('hex');

function getRoomSecret(): string {
  return process.env['ROOM_TOKEN_SECRET']?.trim() || EPHEMERAL_ROOM_SECRET;
}

function getWebhookMasterSecret(): string {
  return process.env['WEBHOOK_SIGNING_SECRET']?.trim() || EPHEMERAL_WEBHOOK_SECRET;
}

function getWebhookEncryptionKey(): Buffer {
  const configuredKey = process.env['WEBHOOK_SECRET_KEY']?.trim();
  if (!configuredKey || configuredKey.length < 32) {
    throw new Error('WEBHOOK_SECRET_KEY must be configured with at least 32 characters to store webhook secrets securely.');
  }
  return crypto.createHash('sha256').update(configuredKey, 'utf8').digest();
}

export function encryptWebhookSecret(secret: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getWebhookEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function decryptWebhookSecret(stored: string): string {
  // Backward compatibility: transparently read old plaintext values and upgrade
  // them to encrypted storage on the next webhook delivery.
  if (!stored.startsWith('enc:v1:')) return stored;
  const [, , ivText, tagText, encryptedText] = stored.split(':');
  if (!ivText || !tagText || !encryptedText) throw new Error('Invalid encrypted webhook secret format.');
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    getWebhookEncryptionKey(),
    Buffer.from(ivText, 'base64url'),
  );
  decipher.setAuthTag(Buffer.from(tagText, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedText, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}

export interface RoomTokenPayload {
  sessionId: string;
  organizationId: string;
  participantId: string;
  participantKey: string;
  roomSessionId?: string;
  displayName: string;
  role: 'host' | 'moderator' | 'participant' | 'guest';
  capabilities: string[];
  exp: number;
}

export function signRoomToken(payload: Omit<RoomTokenPayload, 'exp'>, ttlSeconds = 14400): string {
  const full: RoomTokenPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(full), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getRoomSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyRoomToken(token: string): RoomTokenPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    const expected = crypto.createHmac('sha256', getRoomSecret()).update(encoded).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as RoomTokenPayload;
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function signDownloadToken(
  resourceType: 'asset' | 'recording',
  resourceId: string,
  organizationId: string,
  ttlSeconds = 300,
  allowDownloadOverride = false,
): string {
  const payload = {
    resourceType,
    resourceId,
    organizationId,
    allowDownloadOverride,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getRoomSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyDownloadToken(token: string): {
  resourceType: 'asset' | 'recording';
  resourceId: string;
  organizationId: string;
  allowDownloadOverride?: boolean;
} | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    const expected = crypto.createHmac('sha256', getRoomSecret()).update(encoded).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function hashSecret(secret: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(secret, salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

export function verifySecret(secret: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(secret, salt, 32);
  const expected = Buffer.from(expectedHex, 'hex');
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

export function hashApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey).digest('hex');
}

const rateBuckets = new Map<string, { count: number; resetAt: number }>();
let lastRateSweep = 0;

/** Drops only buckets whose window already closed, so a flood can never evict a live limit. */
function sweepRateBuckets(now: number): void {
  if (now - lastRateSweep < 30_000 && rateBuckets.size < 5000) return;
  lastRateSweep = now;
  for (const [key, bucket] of rateBuckets) {
    if (bucket.resetAt <= now) rateBuckets.delete(key);
  }
}

export function rateLimit(bucketName: string, maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${bucketName}:${ip}`;
    const now = Date.now();
    sweepRateBuckets(now);
    const existing = rateBuckets.get(key);
    if (!existing || existing.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (existing.count >= maxRequests) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((existing.resetAt - now) / 1000))));
      res.status(429).json({ error: 'Too many requests. Please slow down.' });
      return;
    }
    existing.count += 1;
    next();
  };
}

const storageDir = process.env['STORAGE_DIR']?.trim();
export const STORAGE_ROOT = storageDir
  ? path.resolve(storageDir)
  : path.resolve(process.cwd(), 'storage');

export function ensureStorageDir(subFolder: 'assets' | 'recordings' | 'logos'): string {
  const target = path.resolve(STORAGE_ROOT, subFolder);
  if (!target.startsWith(STORAGE_ROOT + path.sep)) {
    throw new Error('Invalid storage path');
  }
  fs.mkdirSync(target, { recursive: true });
  return target;
}

export function resolveSafeStoragePath(storageKey: string): string {
  const resolved = path.resolve(STORAGE_ROOT, storageKey);
  if (!resolved.startsWith(STORAGE_ROOT + path.sep)) {
    throw new Error('Path traversal blocked');
  }
  return resolved;
}

export function isUuidString(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export function detectAllowedMimeFromBuffer(
  buf: Buffer,
  declaredMime: string,
): { valid: boolean; mime: string } {
  if (buf.length < 4) return { valid: false, mime: declaredMime };
  const hex = buf.subarray(0, 8).toString('hex').toLowerCase();
  if (buf.subarray(0, 4).toString('ascii') === '%PDF') {
    return { valid: true, mime: 'application/pdf' };
  }
  if (hex.startsWith('89504e47')) {
    return { valid: true, mime: 'image/png' };
  }
  if (hex.startsWith('ffd8ff')) {
    return { valid: true, mime: 'image/jpeg' };
  }
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { valid: true, mime: 'image/webp' };
  }
  if (buf.length >= 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    return { valid: true, mime: 'video/mp4' };
  }
  if (hex.startsWith('1a45dfa3')) {
    return { valid: true, mime: 'video/webm' };
  }
  if (declaredMime === 'text/plain' || declaredMime === 'text/csv') {
    return { valid: true, mime: declaredMime };
  }
  return { valid: false, mime: declaredMime };
}

export function resolveFfmpegPath(): string {
  const envPath = process.env['FFMPEG_PATH']?.trim();
  if (envPath && fs.existsSync(envPath)) return envPath;
  if (fs.existsSync('/usr/bin/ffmpeg')) return '/usr/bin/ffmpeg';
  try {
    const staticBin = require('ffmpeg-static') as string | null;
    if (staticBin && fs.existsSync(staticBin)) return staticBin;
  } catch {
    // Fallback to PATH lookup
  }
  return 'ffmpeg';
}

export async function transcodeVideoBufferToMp4(
  inputBuffer: Buffer,
  recordingId: string,
  outputMp4Path: string,
): Promise<{ sizeBytes: number }> {
  const safeRecId = recordingId.replace(/[^a-zA-Z0-9_-]/g, '');
  const detected = detectAllowedMimeFromBuffer(inputBuffer, 'video/webm');
  if (!detected.valid || (detected.mime !== 'video/mp4' && detected.mime !== 'video/webm')) {
    throw new Error('Uploaded stream must be a valid WebM or MP4 video container.');
  }

  const ffmpegBin = resolveFfmpegPath();

  if (detected.mime === 'video/mp4') {
    const tmpIn = path.join(os.tmpdir(), `vorn-rec-${safeRecId}-${Date.now()}.mp4`);
    try {
      fs.writeFileSync(tmpIn, inputBuffer);
      try {
        await execFileAsync(
          ffmpegBin,
          ['-y', '-i', tmpIn, '-c', 'copy', '-movflags', '+faststart', outputMp4Path],
          { timeout: 60_000, maxBuffer: 8 * 1024 * 1024 },
        );
      } catch {
        fs.writeFileSync(outputMp4Path, inputBuffer);
      }
      const stat = fs.statSync(outputMp4Path);
      return { sizeBytes: stat.size };
    } finally {
      if (fs.existsSync(tmpIn)) fs.unlinkSync(tmpIn);
    }
  }

  const tmpWebm = path.join(os.tmpdir(), `vorn-rec-${safeRecId}-${Date.now()}.webm`);
  try {
    fs.writeFileSync(tmpWebm, inputBuffer);
    await execFileAsync(
      ffmpegBin,
      [
        '-y',
        '-i',
        tmpWebm,
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '23',
        '-pix_fmt',
        'yuv420p',
        '-vf',
        'scale=trunc(iw/2)*2:trunc(ih/2)*2',
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-movflags',
        '+faststart',
        outputMp4Path,
      ],
      { timeout: 120_000, maxBuffer: 10 * 1024 * 1024 },
    );
    const stat = fs.statSync(outputMp4Path);
    return { sizeBytes: stat.size };
  } finally {
    if (fs.existsSync(tmpWebm)) fs.unlinkSync(tmpWebm);
  }
}

function isPrivateIpAddress(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  if (normalized.startsWith('::ffff:')) {
    return isPrivateIpAddress(normalized.slice(7));
  }
  const ipType = net.isIP(normalized);
  if (ipType === 4) {
    const parts = normalized.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (ipType === 6) {
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('fe80:') || normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
    return false;
  }
  return true;
}

export async function assertSafeWebhookUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error('Webhook URL must use HTTPS.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Webhook URL must not embed credentials.');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.local') ||
    hostname === '0.0.0.0'
  ) {
    throw new Error('Private or internal webhook destinations are blocked.');
  }
  if (net.isIP(hostname) !== 0) {
    if (isPrivateIpAddress(hostname)) {
      throw new Error('Private IP webhook destinations are blocked.');
    }
    return parsed;
  }
  const resolved = await dns.lookup(hostname, { all: true });
  if (!resolved.length || resolved.some((entry) => isPrivateIpAddress(entry.address))) {
    throw new Error('Webhook hostname resolves to a private or unreachable network.');
  }
  return parsed;
}

export async function recordAuditEvent(params: {
  organizationId?: string | null;
  sessionId?: string | null;
  actorUserId?: number | null;
  actorEmail?: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  metadata?: Record<string, unknown>;
}) {
  try {
    await db.insert(auditEvents).values({
      organizationId: params.organizationId ?? null,
      sessionId: params.sessionId ?? null,
      actorUserId: params.actorUserId ?? null,
      actorEmail: params.actorEmail ?? null,
      action: params.action,
      targetType: params.targetType,
      targetId: params.targetId ?? null,
      metadata: params.metadata ?? {},
      correlationId: crypto.randomUUID(),
    });
  } catch (err) {
    console.error('Audit log insert failed:', err);
  }
}

export async function dispatchWebhookEvent(
  organizationId: string,
  eventType: string,
  payload: Record<string, unknown>,
) {
  try {
    const endpoints = await db
      .select()
      .from(webhookEndpoints)
      .where(and(eq(webhookEndpoints.organizationId, organizationId), eq(webhookEndpoints.active, true)));

    for (const ep of endpoints) {
      if (!ep.events.includes(eventType) && !ep.events.includes('*')) continue;
      const bodyStr = JSON.stringify({
        id: crypto.randomUUID(),
        event: eventType,
        organizationId,
        timestamp: new Date().toISOString(),
        data: payload,
      });
      let webhookSecret = ep.secretHash || getWebhookMasterSecret();
      if (ep.secretHash && !ep.secretHash.startsWith('enc:v1:') && process.env['WEBHOOK_SECRET_KEY']) {
        webhookSecret = ep.secretHash;
        const encryptedSecret = encryptWebhookSecret(ep.secretHash);
        await db.update(webhookEndpoints).set({ secretHash: encryptedSecret }).where(eq(webhookEndpoints.id, ep.id));
      } else if (ep.secretHash?.startsWith('enc:v1:')) {
        webhookSecret = decryptWebhookSecret(ep.secretHash);
      }
      const signature = crypto.createHmac('sha256', webhookSecret).update(bodyStr).digest('hex');

      let statusCode = 200;
      try {
        const safeUrl = await assertSafeWebhookUrl(ep.url);
        const resp = await fetch(safeUrl.toString(), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-VornRoom-Signature': `sha256=${signature}`,
            'X-VornRoom-Event': eventType,
          },
          body: bodyStr,
          redirect: 'error',
          signal: AbortSignal.timeout(4000),
        });
        statusCode = resp.status;
      } catch (err) {
        statusCode = err instanceof Error && err.message.includes('blocked') ? 403 : 502;
      }

      await db.insert(webhookDeliveries).values({
        organizationId,
        webhookId: ep.id,
        eventType,
        payload,
        statusCode,
        attempts: 1,
      });
    }
  } catch (err) {
    console.error('Webhook dispatch failed:', err);
  }
}

export const SESSION_COOKIE_NAME = 'vorn_session';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `scrypt$16384$8$1$${salt}$${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  try {
    if (stored.startsWith('scrypt$')) {
      const parts = stored.split('$');
      if (parts.length !== 6) return false;
      const N = Number(parts[1]);
      const r = Number(parts[2]);
      const p = Number(parts[3]);
      const salt = parts[4];
      const expectedHex = parts[5];
      if (!salt || !expectedHex || !Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p)) {
        return false;
      }
      const derived = crypto.scryptSync(password, salt, 64, { N, r, p });
      const expected = Buffer.from(expectedHex, 'hex');
      return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
    }
    return verifySecret(password, stored);
  } catch {
    return false;
  }
}

export function evaluatePasswordStrength(
  password: string,
  minLength = 8,
  requireStrong = true,
): { valid: boolean; score: number; issues: string[] } {
  const issues: string[] = [];
  if (password.length < minLength) issues.push(`min_length_${minLength}`);
  const hasLower = /[a-z]/.test(password);
  const hasUpper = /[A-Z]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasSymbol = /[^a-zA-Z0-9]/.test(password);

  if (requireStrong) {
    if (!hasLower && !hasUpper) issues.push('needs_letter');
    if (!hasDigit) issues.push('needs_digit');
  }

  let score = 0;
  if (password.length >= minLength) score += 1;
  if (password.length >= 12) score += 1;
  if (hasLower && hasUpper) score += 1;
  if (hasDigit) score += 1;
  if (hasSymbol) score += 1;

  return {
    valid: issues.length === 0,
    score: Math.min(4, score),
    issues,
  };
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function generateSessionToken(): string {
  return crypto.randomBytes(36).toString('base64url');
}

export function parseCookieValue(req: Request, cookieName: string): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  const parts = header.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === cookieName) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

function isHttpsRequest(req: Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return req.secure || proto.includes('https') || process.env['NODE_ENV'] === 'production';
}

export function setSessionCookie(res: Response, req: Request, token: string, expiresAt: Date): void {
  const maxAgeSec = Math.max(60, Math.floor((expiresAt.getTime() - Date.now()) / 1000));
  const https = isHttpsRequest(req);
  const segments = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${maxAgeSec}`,
    `Expires=${expiresAt.toUTCString()}`,
    'HttpOnly',
    https ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (https) {
    segments.push('Secure');
    segments.push('Partitioned');
  }
  res.setHeader('Set-Cookie', segments.join('; '));
}

export function clearSessionCookie(res: Response, req: Request): void {
  const https = isHttpsRequest(req);
  const segments = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    'HttpOnly',
    https ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (https) {
    segments.push('Secure');
    segments.push('Partitioned');
  }
  res.setHeader('Set-Cookie', segments.join('; '));
}

export function isSameOriginOrTrustedRequest(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  if (req.headers.authorization || req.headers['x-requested-with']) return true;
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const originHost = new URL(String(origin)).host.toLowerCase();
    const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase();
    if (!reqHost) return true;
    return originHost === reqHost || originHost.startsWith('localhost:') || originHost.startsWith('127.0.0.1:');
  } catch {
    return false;
  }
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32Decode(str: string): Buffer {
  const clean = str.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20));
}

export function buildTotpUri(secret: string, accountLabel: string, issuer = 'VornRoom'): string {
  const label = encodeURIComponent(`${issuer}:${accountLabel}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

export function verifyTotpCode(secret: string, code: string): boolean {
  const cleanCode = code.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) return false;
  const key = base32Decode(secret);
  const currentStep = Math.floor(Date.now() / 1000 / 30);
  for (let offset = -1; offset <= 1; offset++) {
    const step = currentStep + offset;
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(step));
    const hmac = crypto.createHmac('sha1', key).update(counter).digest();
    const dynOffset = hmac[hmac.length - 1] & 0x0f;
    const binary =
      ((hmac[dynOffset] & 0x7f) << 24) |
      ((hmac[dynOffset + 1] & 0xff) << 16) |
      ((hmac[dynOffset + 2] & 0xff) << 8) |
      (hmac[dynOffset + 3] & 0xff);
    const otp = String(binary % 1_000_000).padStart(6, '0');
    if (crypto.timingSafeEqual(Buffer.from(otp), Buffer.from(cleanCode))) {
      return true;
    }
  }
  return false;
}

export async function recordSecurityEvent(params: {
  userId?: number | null;
  username?: string | null;
  eventType: string;
  severity?: 'info' | 'warning' | 'critical';
  req?: Request;
  details?: Record<string, unknown>;
}) {
  try {
    const ipAddress = params.req ? String(params.req.ip || params.req.socket?.remoteAddress || '') : '';
    const userAgent = params.req ? String(params.req.headers['user-agent'] || '').slice(0, 260) : '';
    await db.insert(securityEvents).values({
      userId: params.userId ?? null,
      username: params.username ?? null,
      eventType: params.eventType,
      severity: params.severity ?? 'info',
      ipAddress,
      userAgent,
      details: params.details ?? {},
    });
  } catch (err) {
    console.error('Security event insert failed:', err);
  }
}

export function sanitizeUser<T extends Record<string, unknown>>(user: T): Omit<T, 'passwordHash' | 'mfaSecret'> {
  const { passwordHash: _pw, mfaSecret: _mfa, ...safe } = user;
  return safe;
}

const apiDurations: number[] = [];
let totalApiRequests = 0;
let totalApiErrors = 0;

export function recordApiRequestMetric(durationMs: number, statusCode: number): void {
  totalApiRequests += 1;
  if (statusCode >= 500) totalApiErrors += 1;
  apiDurations.push(durationMs);
  if (apiDurations.length > 200) apiDurations.shift();
}

export function getApiMetricsSnapshot() {
  const avgLatencyMs =
    apiDurations.length > 0
      ? Math.round((apiDurations.reduce((a, b) => a + b, 0) / apiDurations.length) * 10) / 10
      : 0;
  return {
    totalApiRequests,
    totalApiErrors,
    errorRatePercent: totalApiRequests > 0 ? Math.round((totalApiErrors / totalApiRequests) * 1000) / 10 : 0,
    avgLatencyMs,
  };
}

