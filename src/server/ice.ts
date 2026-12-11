import crypto from 'node:crypto';

export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

function splitList(value: string | undefined): string[] {
  return (value || '')
    .split(/[,\s]+/)
    .map((v) => v.trim())
    .filter(Boolean);
}

/**
 * ICE servers handed to room participants.
 *
 * STUN alone only works when both sides sit behind friendly NATs. Mobile carriers, corporate
 * networks and many home routers need a TURN relay, otherwise audio/video silently never
 * arrives. Configure one of (Railway variables):
 *   - ICE_SERVERS_JSON   full RTCIceServer[] as JSON (wins over everything else)
 *   - TURN_URLS          comma-separated turn:/turns: URLs
 *       + TURN_USERNAME / TURN_CREDENTIAL         static credentials, or
 *       + TURN_SECRET                             coturn `static-auth-secret` (short-lived credentials)
 *   - STUN_URLS          optional override for the STUN list
 */
export function getIceServers(participantKey: string): IceServerConfig[] {
  const rawJson = process.env['ICE_SERVERS_JSON']?.trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson) as IceServerConfig[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {
      console.error('[ice] ICE_SERVERS_JSON is not valid JSON; falling back to STUN/TURN variables.');
    }
  }

  const stunUrls = splitList(process.env['STUN_URLS']);
  const servers: IceServerConfig[] = [
    { urls: stunUrls.length ? stunUrls : ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  ];

  const turnUrls = splitList(process.env['TURN_URLS'] || process.env['TURN_SERVER_URLS']);
  if (turnUrls.length > 0) {
    const secret = process.env['TURN_SECRET']?.trim();
    const staticUser = (process.env['TURN_USERNAME'] || process.env['TURN_SERVER_USERNAME'])?.trim();
    const staticCred = (process.env['TURN_CREDENTIAL'] || process.env['TURN_SERVER_CREDENTIAL'])?.trim();
    if (secret) {
      // coturn "use-auth-secret" REST credentials: valid for 12 hours, bound to the participant.
      const expiry = Math.floor(Date.now() / 1000) + 12 * 3600;
      const username = `${expiry}:${participantKey.slice(0, 64)}`;
      const credential = crypto.createHmac('sha1', secret).update(username).digest('base64');
      servers.push({ urls: turnUrls, username, credential });
    } else if (staticUser && staticCred) {
      servers.push({ urls: turnUrls, username: staticUser, credential: staticCred });
    } else {
      console.warn('[ice] TURN_URLS is set but TURN_SECRET or TURN_USERNAME/TURN_CREDENTIAL is missing; TURN disabled.');
    }
  }
  return servers;
}
