import crypto from 'node:crypto';

export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface IceDiagnosticsSummary {
  hasTurn: boolean;
  mode: 'ice_servers_json' | 'turn_rest' | 'turn_static' | 'stun_only';
  stunCount: number;
  turnCount: number;
  supportsUdpRelay: boolean;
  supportsTcpRelay: boolean;
  supportsTlsRelay: boolean;
  credentialExpiresAt: string | null;
  warnings: string[];
}

export interface IceConfigurationPayload {
  iceServers: IceServerConfig[];
  diagnostics: IceDiagnosticsSummary;
}

const DEFAULT_STUN_URLS = [
  'stun:stun.l.google.com:19302',
  'stun:stun1.l.google.com:19302',
];

function splitList(value: string | undefined): string[] {
  return (value || '')
    .split(/[,\s]+/)
    .map((v) => v.trim())
    .filter(Boolean);
}

function isValidIceUrl(url: string): boolean {
  return /^(stuns?|turns?):[^\s]+$/i.test(url);
}

function classifyIceUrls(urls: string[]): {
  stunCount: number;
  turnCount: number;
  udpRelay: boolean;
  tcpRelay: boolean;
  tlsRelay: boolean;
} {
  let stunCount = 0;
  let turnCount = 0;
  let udpRelay = false;
  let tcpRelay = false;
  let tlsRelay = false;

  for (const raw of urls) {
    const lower = raw.toLowerCase();
    if (lower.startsWith('stun:') || lower.startsWith('stuns:')) {
      stunCount += 1;
    } else if (lower.startsWith('turn:') || lower.startsWith('turns:')) {
      turnCount += 1;
      if (lower.startsWith('turns:')) {
        tlsRelay = true;
        if (!lower.includes('transport=udp')) tcpRelay = true;
      } else if (lower.includes('transport=tcp')) {
        tcpRelay = true;
      } else {
        udpRelay = true;
      }
    }
  }

  return { stunCount, turnCount, udpRelay, tcpRelay, tlsRelay };
}

function summarizeIceServers(
  servers: IceServerConfig[],
  mode: IceDiagnosticsSummary['mode'],
  credentialExpiresAt: string | null,
  extraWarnings: string[] = [],
): IceDiagnosticsSummary {
  const allUrls: string[] = [];
  for (const srv of servers) {
    if (Array.isArray(srv.urls)) allUrls.push(...srv.urls);
    else if (typeof srv.urls === 'string') allUrls.push(srv.urls);
  }
  const classified = classifyIceUrls(allUrls);
  const hasTurn = classified.turnCount > 0;
  const warnings = [...extraWarnings];

  if (!hasTurn) {
    warnings.push('TURN relay is not configured. Some networks may not establish media connections.');
  } else if (!classified.tcpRelay && !classified.tlsRelay) {
    warnings.push('TURN is configured for UDP only; restrictive corporate/mobile firewalls may also need TCP or TURNS (443).');
  }

  return {
    hasTurn,
    mode,
    stunCount: classified.stunCount,
    turnCount: classified.turnCount,
    supportsUdpRelay: classified.udpRelay,
    supportsTcpRelay: classified.tcpRelay,
    supportsTlsRelay: classified.tlsRelay,
    credentialExpiresAt,
    warnings,
  };
}

/**
 * Generates ICE (STUN/TURN) server configuration + safe diagnostics for a room participant.
 *
 * Security:
 * - Never exposes TURN_SECRET or static credentials in diagnostics or logs.
 * - Option A (TURN REST): TURN_URLS + TURN_SECRET (coturn `use-auth-secret` HMAC-SHA1).
 * - Option B (Static TURN): TURN_URLS + TURN_USERNAME + TURN_CREDENTIAL.
 * - Option C (Full JSON): ICE_SERVERS_JSON.
 */
export function getIceConfiguration(participantKey: string): IceConfigurationPayload {
  const warnings: string[] = [];

  const rawJson = process.env['ICE_SERVERS_JSON']?.trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson) as unknown;
      if (Array.isArray(parsed) && parsed.length > 0) {
        const sanitized: IceServerConfig[] = [];
        for (const item of parsed) {
          if (!item || typeof item !== 'object') continue;
          const obj = item as Record<string, unknown>;
          const rawUrls = Array.isArray(obj['urls'])
            ? obj['urls'].map((u) => String(u).trim()).filter(isValidIceUrl)
            : typeof obj['urls'] === 'string' && isValidIceUrl(obj['urls'].trim())
              ? [obj['urls'].trim()]
              : [];
          if (rawUrls.length === 0) continue;
          const entry: IceServerConfig = { urls: rawUrls };
          if (typeof obj['username'] === 'string' && obj['username']) {
            entry.username = obj['username'];
          }
          if (typeof obj['credential'] === 'string' && obj['credential']) {
            entry.credential = obj['credential'];
          }
          const hasTurnUrl = rawUrls.some((u) => /^turns?:/i.test(u));
          if (hasTurnUrl && (!entry.username || !entry.credential)) {
            warnings.push('One or more TURN entries in ICE_SERVERS_JSON are missing username or credential.');
          }
          sanitized.push(entry);
        }

        if (sanitized.length > 0) {
          return {
            iceServers: sanitized,
            diagnostics: summarizeIceServers(sanitized, 'ice_servers_json', null, warnings),
          };
        }
        warnings.push('ICE_SERVERS_JSON did not contain any valid STUN/TURN URLs.');
      } else {
        warnings.push('ICE_SERVERS_JSON must be a non-empty JSON array.');
      }
    } catch {
      console.error('[ice] ICE_SERVERS_JSON is not valid JSON; falling back to STUN/TURN variables.');
      warnings.push('ICE_SERVERS_JSON could not be parsed; falling back to STUN/TURN environment variables.');
    }
  }

  const rawStunUrls = splitList(process.env['STUN_URLS']);
  const validStunUrls = rawStunUrls.filter(isValidIceUrl);
  if (rawStunUrls.length > 0 && validStunUrls.length < rawStunUrls.length) {
    warnings.push('One or more STUN_URLS entries had an invalid URI scheme and were ignored.');
  }

  const servers: IceServerConfig[] = [
    { urls: validStunUrls.length > 0 ? validStunUrls : DEFAULT_STUN_URLS },
  ];

  const rawTurnUrls = splitList(process.env['TURN_URLS'] || process.env['TURN_SERVER_URLS']);
  const validTurnUrls = rawTurnUrls.filter((u) => /^turns?:[^\s]+$/i.test(u));

  if (rawTurnUrls.length > 0 && validTurnUrls.length === 0) {
    warnings.push('TURN_URLS contains no valid turn: or turns: URIs.');
  } else if (validTurnUrls.length < rawTurnUrls.length) {
    warnings.push('Some TURN_URLS entries had invalid schemes and were skipped.');
  }

  let mode: IceDiagnosticsSummary['mode'] = 'stun_only';
  let credentialExpiresAt: string | null = null;

  if (validTurnUrls.length > 0) {
    const secret = process.env['TURN_SECRET']?.trim();
    const staticUser = (process.env['TURN_USERNAME'] || process.env['TURN_SERVER_USERNAME'])?.trim();
    const staticCred = (process.env['TURN_CREDENTIAL'] || process.env['TURN_SERVER_CREDENTIAL'])?.trim();

    if (secret) {
      // coturn `use-auth-secret` REST mechanism: HMAC-SHA1(secret, "<unix-expiry>:<user-id>")
      const parsedTtl = Number(process.env['TURN_TTL_SECONDS']);
      const ttlSeconds = Number.isFinite(parsedTtl)
        ? Math.max(60, Math.min(86_400, Math.trunc(parsedTtl)))
        : 12 * 3600;
      const expiry = Math.floor(Date.now() / 1000) + ttlSeconds;
      const safeKey = participantKey.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 64) || 'peer';
      const username = `${expiry}:${safeKey}`;
      const credential = crypto.createHmac('sha1', secret).update(username).digest('base64');
      servers.push({ urls: validTurnUrls, username, credential });
      mode = 'turn_rest';
      credentialExpiresAt = new Date(expiry * 1000).toISOString();
    } else if (staticUser && staticCred) {
      servers.push({ urls: validTurnUrls, username: staticUser, credential: staticCred });
      mode = 'turn_static';
    } else {
      console.warn('[ice] TURN_URLS is set without TURN_SECRET or TURN_USERNAME/TURN_CREDENTIAL; TURN relay disabled.');
      warnings.push('TURN_URLS is set, but authentication credentials (TURN_SECRET or TURN_USERNAME + TURN_CREDENTIAL) are missing.');
    }
  }

  return {
    iceServers: servers,
    diagnostics: summarizeIceServers(servers, mode, credentialExpiresAt, warnings),
  };
}

export function getIceServers(participantKey: string): IceServerConfig[] {
  return getIceConfiguration(participantKey).iceServers;
}

export function getServerTurnDiagnostics(): IceDiagnosticsSummary {
  return getIceConfiguration('server_probe').diagnostics;
}
