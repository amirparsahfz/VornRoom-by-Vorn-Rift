import crypto from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';

export interface BusEnvelope {
  instanceId: string;
  type: 'room_broadcast' | 'target_event' | 'presence_sync' | 'presence_remove';
  sessionId: string;
  event?: string;
  payload?: unknown;
  excludeKey?: string;
  targetKey?: string;
  participantKey?: string;
  mediaState?: {
    isOnline: boolean;
    connectionStatus?: 'connected' | 'reconnecting';
    roomSessionId?: string;
    connGen?: number;
    audioEnabled: boolean;
    videoEnabled: boolean;
    screenSharing: boolean;
    updatedAt: number;
  };
}

export interface SignalingBusStatus {
  mode: 'redis_pubsub' | 'single_instance';
  redisConfigured: boolean;
  connected: boolean;
  instanceId: string;
  warning: string | null;
}

const CHANNEL_NAME = 'vornroom:ws:signaling:v1';

function encodeRespCommand(args: string[]): Buffer {
  const parts: Buffer[] = [Buffer.from(`*${args.length}\r\n`, 'utf8')];
  for (const arg of args) {
    const buf = Buffer.from(arg, 'utf8');
    parts.push(Buffer.from(`$${buf.length}\r\n`, 'utf8'), buf, Buffer.from('\r\n', 'utf8'));
  }
  return Buffer.concat(parts);
}

type RespValue = string | number | null | RespValue[];

function parseRespFrames(buffer: Buffer): { values: RespValue[]; rest: Buffer } {
  const values: RespValue[] = [];
  let offset = 0;

  const readLine = (start: number): { line: string; next: number } | null => {
    const idx = buffer.indexOf('\r\n', start);
    if (idx === -1) return null;
    return { line: buffer.toString('utf8', start, idx), next: idx + 2 };
  };

  const parseAt = (start: number): { value: RespValue; next: number } | null => {
    if (start >= buffer.length) return null;
    const prefix = String.fromCharCode(buffer[start]);
    if (prefix === '+' || prefix === '-') {
      const res = readLine(start + 1);
      if (!res) return null;
      return { value: res.line, next: res.next };
    }
    if (prefix === ':') {
      const res = readLine(start + 1);
      if (!res) return null;
      return { value: Number(res.line), next: res.next };
    }
    if (prefix === '$') {
      const res = readLine(start + 1);
      if (!res) return null;
      const len = Number(res.line);
      if (len === -1) return { value: null, next: res.next };
      const end = res.next + len;
      if (end + 2 > buffer.length) return null;
      const text = buffer.toString('utf8', res.next, end);
      return { value: text, next: end + 2 };
    }
    if (prefix === '*') {
      const res = readLine(start + 1);
      if (!res) return null;
      const count = Number(res.line);
      if (count === -1) return { value: null, next: res.next };
      const arr: RespValue[] = [];
      let cur = res.next;
      for (let i = 0; i < count; i += 1) {
        const item = parseAt(cur);
        if (!item) return null;
        arr.push(item.value);
        cur = item.next;
      }
      return { value: arr, next: cur };
    }
    const fallback = readLine(start);
    if (!fallback) return null;
    return { value: fallback.line, next: fallback.next };
  };

  while (offset < buffer.length) {
    const parsed = parseAt(offset);
    if (!parsed) break;
    values.push(parsed.value);
    offset = parsed.next;
  }

  return { values, rest: buffer.subarray(offset) };
}

class RedisRespSocket {
  private socket: net.Socket | tls.TLSSocket | null = null;
  private rxBuf: Buffer = Buffer.alloc(0);
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private closed = false;
  private attempt = 0;
  public ready = false;

  constructor(
    private readonly urlStr: string,
    private readonly onMessage: (channel: string, message: string) => void,
    private readonly onReadyChange: () => void,
    private readonly subscribeOnConnect: boolean,
  ) {
    this.connect();
  }

  private openSocket(): net.Socket | tls.TLSSocket {
    const u = new URL(this.urlStr);
    const port = Number(u.port) || (u.protocol === 'rediss:' ? 6380 : 6379);
    const host = u.hostname;
    if (u.protocol === 'rediss:') {
      return tls.connect({ host, port, servername: host });
    }
    return net.createConnection({ host, port });
  }

  private connect() {
    if (this.closed) return;
    let u: URL;
    try {
      u = new URL(this.urlStr);
    } catch (err) {
      console.error('[signalingBus] Invalid REDIS_URL:', err);
      return;
    }

    const sock = this.openSocket();
    this.socket = sock;
    this.rxBuf = Buffer.alloc(0);

    sock.on('connect', () => {
      this.attempt = 0;
      const username = u.username ? decodeURIComponent(u.username) : '';
      const password = u.password ? decodeURIComponent(u.password) : '';
      if (password && username && username !== 'default') {
        sock.write(encodeRespCommand(['AUTH', username, password]));
      } else if (password) {
        sock.write(encodeRespCommand(['AUTH', password]));
      }
      if (this.subscribeOnConnect) {
        sock.write(encodeRespCommand(['SUBSCRIBE', CHANNEL_NAME]));
      } else {
        sock.write(encodeRespCommand(['PING']));
      }

      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => {
        if (sock.writable && !this.subscribeOnConnect) {
          sock.write(encodeRespCommand(['PING']));
        }
      }, 25_000);
      this.pingTimer.unref?.();
    });

    sock.on('data', (chunk: Buffer) => {
      this.rxBuf = Buffer.concat([this.rxBuf, chunk]);
      const { values, rest } = parseRespFrames(this.rxBuf);
      this.rxBuf = Buffer.from(rest);
      for (const val of values) {
        if (this.subscribeOnConnect) {
          if (Array.isArray(val) && val[0] === 'subscribe') {
            if (!this.ready) {
              this.ready = true;
              this.onReadyChange();
            }
          } else if (Array.isArray(val) && val.length >= 3 && val[0] === 'message') {
            const channel = String(val[1] ?? '');
            const msg = String(val[2] ?? '');
            this.onMessage(channel, msg);
          }
        } else if (val === 'PONG') {
          if (!this.ready) {
            this.ready = true;
            this.onReadyChange();
          }
        }
      }
    });

    const handleDown = () => {
      if (this.pingTimer) {
        clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      if (this.ready) {
        this.ready = false;
        this.onReadyChange();
      }
      if (this.closed || this.reconnectTimer) return;
      this.attempt += 1;
      const delay = Math.min(10_000, 500 * 2 ** Math.min(5, this.attempt - 1));
      this.reconnectTimer = setTimeout(() => {
        this.reconnectTimer = null;
        this.connect();
      }, delay);
      this.reconnectTimer.unref?.();
    };

    sock.on('error', (err) => {
      console.warn('[signalingBus] Redis socket error:', err.message);
      handleDown();
    });
    sock.on('close', handleDown);
  }

  public publish(channel: string, payload: string): boolean {
    if (!this.socket || !this.ready || !this.socket.writable) return false;
    this.socket.write(encodeRespCommand(['PUBLISH', channel, payload]));
    return true;
  }

  public close() {
    this.closed = true;
    this.ready = false;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.socket?.destroy();
    this.socket = null;
  }
}

export class SignalingBus {
  public readonly instanceId = crypto.randomUUID();
  private pubSock: RedisRespSocket | null = null;
  private subSock: RedisRespSocket | null = null;
  private redisUrl: string | null = null;
  private handler: ((env: BusEnvelope) => void) | null = null;

  constructor(redisUrlOverride?: string) {
    const raw = (redisUrlOverride ?? process.env['REDIS_URL'] ?? '').trim();
    if (raw) {
      this.configureRedis(raw);
    }
  }

  public configureRedis(redisUrl: string) {
    this.close();
    this.redisUrl = redisUrl;
    this.pubSock = new RedisRespSocket(
      redisUrl,
      () => {},
      () => {},
      false,
    );
    this.subSock = new RedisRespSocket(
      redisUrl,
      (channel, raw) => {
        if (channel !== CHANNEL_NAME || !this.handler) return;
        try {
          const parsed = JSON.parse(raw) as BusEnvelope;
          if (!parsed || parsed.instanceId === this.instanceId) return;
          this.handler(parsed);
        } catch {
          // ignore malformed bus payload
        }
      },
      () => {},
      true,
    );
  }

  public onRemoteEnvelope(fn: (env: BusEnvelope) => void) {
    this.handler = fn;
  }

  public publish(envelope: Omit<BusEnvelope, 'instanceId'>): boolean {
    if (!this.pubSock) return false;
    const full: BusEnvelope = {
      ...envelope,
      instanceId: this.instanceId,
    };
    return this.pubSock.publish(CHANNEL_NAME, JSON.stringify(full));
  }

  public getStatus(): SignalingBusStatus {
    if (!this.redisUrl) {
      return {
        mode: 'single_instance',
        redisConfigured: false,
        connected: true,
        instanceId: this.instanceId,
        warning:
          'REDIS_URL is not configured. WebSocket signaling is running in single-instance memory mode; Railway must run a single replica (1 instance).',
      };
    }
    const connected = Boolean(this.pubSock?.ready && this.subSock?.ready);
    return {
      mode: 'redis_pubsub',
      redisConfigured: true,
      connected,
      instanceId: this.instanceId,
      warning: connected ? null : 'Redis Pub/Sub signaling bus is reconnecting.',
    };
  }

  public close() {
    this.pubSock?.close();
    this.subSock?.close();
    this.pubSock = null;
    this.subSock = null;
  }
}

export const signalingBus = new SignalingBus();
