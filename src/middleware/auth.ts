import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { users, userSessions } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import {
  hashSessionToken,
  isSameOriginOrTrustedRequest,
  parseCookieValue,
  SESSION_COOKIE_NAME,
} from '../server/security.ts';
import { syncFirebaseUser } from '../server/seed.ts';
import {
  isPlatformAdminRole,
  PLATFORM_ROLES,
  resolveEffectivePlatformPermissions,
  type PlatformPermission,
} from '../shared/capabilities.ts';

export interface AuthUserContext {
  id: number;
  uuid: string;
  uid: string;
  username: string | null;
  email: string;
  displayName: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  avatarUrl: string | null;
  preferredLocale: string;
  preferredTheme: string;
  isSuperAdmin: boolean;
  platformRole: string;
  platformPermissions: PlatformPermission[];
  status: string;
  mustChangePassword: boolean;
  mfaEnabled: boolean;
  isGuest: boolean;
  guestExpiresAt: Date | null;
  lastLoginAt: Date | null;
  createdAt: Date;
}

export interface DecodedCompatUser {
  uid: string;
  email?: string;
  name?: string;
  picture?: string;
  firebase?: { sign_in_provider?: string };
}

export interface AuthRequest extends Request {
  user?: DecodedCompatUser;
  authUser?: AuthUserContext;
  authSessionId?: string;
  isGuestSession?: boolean;
}

function toAuthUserContext(row: typeof users.$inferSelect): AuthUserContext {
  const effectivePerms = resolveEffectivePlatformPermissions(
    row.platformRole,
    row.platformPermissions,
    row.isSuperAdmin,
  );
  return {
    id: row.id,
    uuid: row.uuid,
    uid: row.uid,
    username: row.username,
    email: row.email,
    displayName: row.displayName,
    firstName: row.firstName,
    lastName: row.lastName,
    phone: row.phone,
    avatarUrl: row.avatarUrl,
    preferredLocale: row.preferredLocale,
    preferredTheme: row.preferredTheme,
    isSuperAdmin: row.isSuperAdmin || row.platformRole === PLATFORM_ROLES.SUPER_ADMIN,
    platformRole: row.isSuperAdmin ? PLATFORM_ROLES.SUPER_ADMIN : row.platformRole,
    platformPermissions: effectivePerms,
    status: row.status,
    mustChangePassword: row.mustChangePassword,
    mfaEnabled: row.mfaEnabled,
    isGuest: row.isGuest,
    guestExpiresAt: row.guestExpiresAt,
    lastLoginAt: row.lastLoginAt,
    createdAt: row.createdAt,
  };
}

async function resolveSessionFromRequest(req: AuthRequest): Promise<{
  ok: boolean;
  errorStatus?: number;
  errorMessage?: string;
}> {
  const authHeader = req.headers.authorization;
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : null;
  const cookieToken = parseCookieValue(req, SESSION_COOKIE_NAME);
  const usingCookie = !bearerToken && Boolean(cookieToken);

  if (usingCookie && !isSameOriginOrTrustedRequest(req)) {
    return { ok: false, errorStatus: 403, errorMessage: 'Cross-origin state-changing request rejected.' };
  }

  const candidateToken = bearerToken || cookieToken;
  if (!candidateToken) {
    return { ok: false, errorStatus: 401, errorMessage: 'Unauthorized: Missing session token' };
  }

  // 1. Check native user_sessions first
  const tokenHash = hashSessionToken(candidateToken);
  const [sessRow] = await db
    .select()
    .from(userSessions)
    .where(eq(userSessions.tokenHash, tokenHash))
    .limit(1);

  if (sessRow) {
    if (sessRow.revokedAt) {
      return { ok: false, errorStatus: 401, errorMessage: 'Session has been revoked.' };
    }
    if (new Date(sessRow.expiresAt).getTime() <= Date.now()) {
      return { ok: false, errorStatus: 401, errorMessage: 'Session has expired.' };
    }

    const [userRow] = await db.select().from(users).where(eq(users.id, sessRow.userId)).limit(1);
    if (!userRow) {
      return { ok: false, errorStatus: 401, errorMessage: 'Account no longer exists.' };
    }
    if (userRow.status !== 'active') {
      return {
        ok: false,
        errorStatus: 403,
        errorMessage: `Account is currently ${userRow.status}.`,
      };
    }
    if (userRow.lockedUntil && new Date(userRow.lockedUntil).getTime() > Date.now()) {
      return {
        ok: false,
        errorStatus: 403,
        errorMessage: 'Account is temporarily locked due to failed login attempts.',
      };
    }
    if (userRow.isGuest && userRow.guestExpiresAt && new Date(userRow.guestExpiresAt).getTime() <= Date.now()) {
      return { ok: false, errorStatus: 401, errorMessage: 'Guest session expired.' };
    }

    // Throttle lastActiveAt update (once every 60s)
    if (Date.now() - new Date(sessRow.lastActiveAt).getTime() > 60_000) {
      void db
        .update(userSessions)
        .set({ lastActiveAt: new Date() })
        .where(eq(userSessions.id, sessRow.id));
    }

    const ctx = toAuthUserContext(userRow);
    req.authUser = ctx;
    req.authSessionId = sessRow.id;
    req.isGuestSession = Boolean(sessRow.isGuest || userRow.isGuest);
    req.user = {
      uid: userRow.uid,
      email: userRow.email,
      name: userRow.displayName,
      picture: userRow.avatarUrl ?? undefined,
      firebase: { sign_in_provider: userRow.isGuest ? 'guest' : 'local' },
    };
    return { ok: true };
  }

  // 2. Fallback: optional Firebase JWT token if provided via Bearer header
  if (bearerToken && bearerToken.split('.').length === 3) {
    try {
      const decoded = await adminAuth.verifyIdToken(bearerToken);
      const synced = await syncFirebaseUser({
        uid: decoded.uid,
        email: decoded.email || `${decoded.uid}@oauth.local`,
        name: decoded.name,
        picture: decoded.picture,
        provider: decoded.firebase?.sign_in_provider || 'google',
      });
      if (synced.status !== 'active') {
        return { ok: false, errorStatus: 403, errorMessage: `Account is ${synced.status}.` };
      }
      const ctx = toAuthUserContext(synced);
      req.authUser = ctx;
      req.isGuestSession = false;
      req.user = {
        uid: decoded.uid,
        email: decoded.email || synced.email,
        name: decoded.name || synced.displayName,
        picture: decoded.picture,
        firebase: decoded.firebase,
      };
      return { ok: true };
    } catch {
      return { ok: false, errorStatus: 401, errorMessage: 'Unauthorized: Invalid token' };
    }
  }

  return { ok: false, errorStatus: 401, errorMessage: 'Unauthorized: Invalid or expired session' };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  let result: Awaited<ReturnType<typeof resolveSessionFromRequest>>;
  try {
    result = await resolveSessionFromRequest(req);
  } catch (err) {
    console.error('Auth check failed:', err);
    res.status(503).json({ error: 'Authentication is temporarily unavailable. Please try again.' });
    return;
  }
  if (!result.ok) {
    res.status(result.errorStatus || 401).json({ error: result.errorMessage || 'Unauthorized' });
    return;
  }
  next();
};

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  await resolveSessionFromRequest(req).catch(() => {});
  next();
};

export const requireNonGuest = (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void => {
  if (!req.authUser || req.isGuestSession || req.authUser.isGuest || req.authUser.platformRole === PLATFORM_ROLES.GUEST) {
    res.status(403).json({ error: 'حساب مهمان اجازه انجام این عملیات را ندارد. لطفاً یک حساب دائمی بسازید.' });
    return;
  }
  next();
};

export const requirePlatformPermission = (permission: PlatformPermission) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    const u = req.authUser;
    if (
      !u ||
      req.isGuestSession ||
      u.isGuest ||
      !isPlatformAdminRole(u.platformRole, u.isSuperAdmin)
    ) {
      res.status(403).json({ error: 'Platform administrator access required.' });
      return;
    }
    if (!u.platformPermissions.includes(permission)) {
      res.status(403).json({ error: `Missing required platform permission: ${permission}` });
      return;
    }
    next();
  };
};

export const requireSuperAdmin = (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void => {
  const u = req.authUser;
  if (!u || req.isGuestSession || u.isGuest || (!u.isSuperAdmin && u.platformRole !== PLATFORM_ROLES.SUPER_ADMIN)) {
    res.status(403).json({ error: 'Super Admin privileges required.' });
    return;
  }
  next();
};

