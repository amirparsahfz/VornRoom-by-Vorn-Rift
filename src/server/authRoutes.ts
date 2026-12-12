import crypto from 'node:crypto';
import type { Express, Request } from 'express';
import { and, desc, eq, isNull, ne, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  organizationMemberships,
  organizations,
  passwordResetTokens,
  plans,
  platformSettings,
  roles,
  subscriptions,
  users,
  userSessions,
} from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import {
  optionalAuth,
  requireAuth,
  requireNonGuest,
  type AuthRequest,
} from '../middleware/auth.ts';
import {
  ALL_PLATFORM_PERMISSIONS,
  PLATFORM_ROLES,
  resolveEffectivePlatformPermissions,
} from '../shared/capabilities.ts';
import {
  buildTotpUri,
  clearSessionCookie,
  evaluatePasswordStrength,
  generateSessionToken,
  generateTotpSecret,
  hashPassword,
  hashSessionToken,
  parseCookieValue,
  rateLimit,
  recordAuditEvent,
  recordSecurityEvent,
  sanitizeUser,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  verifyPassword,
  verifyTotpCode,
} from './security.ts';
import { ensureBaselinePlans, ensurePlatformSettings, syncFirebaseUser } from './seed.ts';
import { getPaymentMode } from './zarinpal.ts';

function normalizeUsername(raw: unknown): string {
  return String(raw || '').trim().toLowerCase();
}

function validateUsernameFormat(username: string, minLen: number): string | null {
  if (username.length < minLen || username.length > 40) {
    return `نام کاربری باید بین ${minLen} تا ۴۰ کاراکتر باشد.`;
  }
  if (!/^[a-z0-9][a-z0-9._-]*[a-z0-9]$/.test(username) && !(minLen <= 2 && /^[a-z0-9]+$/.test(username))) {
    return 'نام کاربری فقط می‌تونه حرف انگلیسی، عدد، نقطه، خط تیره و زیرخط داشته باشه.';
  }
  if (/[._-]{2}/.test(username)) {
    return 'نام کاربری نباید دو علامت پشت سر هم داشته باشه.';
  }
  const reserved = new Set(['admin', 'root', 'system', 'guest', 'support', 'api', 'null', 'undefined']);
  if (reserved.has(username)) {
    return 'این نام کاربری رزرو شده؛ یکی دیگه انتخاب کن.';
  }
  return null;
}

function validateAvatarUrl(raw: unknown): string | null {
  const val = String(raw || '').trim();
  if (!val) return null;
  if (val.startsWith('/api/public/') || val.startsWith('/assets/')) return val.slice(0, 500);
  try {
    const parsed = new URL(val);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().slice(0, 500);
    }
  } catch {
    return null;
  }
  return null;
}

async function loadUserOrganizations(userId: number) {
  await ensureBaselinePlans();
  const memberships = await db
    .select({
      org: organizations,
      role: roles,
    })
    .from(organizationMemberships)
    .innerJoin(organizations, eq(organizationMemberships.organizationId, organizations.id))
    .innerJoin(roles, eq(organizationMemberships.roleId, roles.id))
    .where(and(eq(organizationMemberships.userId, userId), eq(organizationMemberships.status, 'active')));

  const freeRows = await db.select().from(plans).where(eq(plans.slug, 'free')).limit(1);
  const freePlan = freeRows[0];

  return Promise.all(
    memberships
      .filter((m) => m.org.status !== 'archived')
      .map(async (m) => {
        const subs = await db
          .select({ sub: subscriptions, plan: plans })
          .from(subscriptions)
          .innerJoin(plans, eq(subscriptions.planId, plans.id))
          .where(eq(subscriptions.organizationId, m.org.id))
          .orderBy(desc(subscriptions.createdAt))
          .limit(1);
        const plan = subs[0]?.plan || freePlan;
        return {
          id: m.org.id,
          name: m.org.name,
          slug: m.org.slug,
          description: m.org.description,
          workspaceType: m.org.workspaceType,
          logoUrl: m.org.logoUrl,
          currencyDisplay: m.org.currencyDisplay,
          status: m.org.status,
          emergencyDisabled: m.org.emergencyDisabled,
          customLimits: m.org.customLimits,
          roleKey: m.role.key,
          roleNameFa: m.role.nameFa,
          roleNameEn: m.role.nameEn,
          capabilities: m.role.capabilities,
          planSlug: plan?.slug || 'free',
          planNameFa: plan?.nameFa || 'رایگان',
          planNameEn: plan?.nameEn || 'Free',
        };
      }),
  );
}

async function createSessionForUser(params: {
  userId: number;
  isGuest: boolean;
  rememberMe?: boolean;
  ttlHoursOverride?: number;
  req: Request;
}) {
  const settings = await ensurePlatformSettings();
  const ttlHours =
    params.ttlHoursOverride ??
    (params.isGuest
      ? 4
      : params.rememberMe
        ? Math.max(24, (settings.registration.rememberMeDays || 14) * 24)
        : Math.max(1, settings.registration.sessionTtlHours || 24));

  const rawToken = generateSessionToken();
  const expiresAt = new Date(Date.now() + ttlHours * 3600 * 1000);
  const userAgent = String(params.req.headers['user-agent'] || '').slice(0, 260);
  const ipAddress = String(params.req.ip || params.req.socket?.remoteAddress || '');

  const [session] = await db
    .insert(userSessions)
    .values({
      userId: params.userId,
      tokenHash: hashSessionToken(rawToken),
      userAgent,
      ipAddress,
      rememberMe: Boolean(params.rememberMe),
      isGuest: params.isGuest,
      expiresAt,
    })
    .returning();

  return { rawToken, expiresAt, session };
}

export function serializeClientUser(row: typeof users.$inferSelect) {
  const safe = sanitizeUser(row as unknown as Record<string, unknown>);
  const { adminNotes: _adminNotes, ...clientSafe } = safe;
  return {
    ...clientSafe,
    platformRole: row.isSuperAdmin ? PLATFORM_ROLES.SUPER_ADMIN : row.platformRole,
    platformPermissions: resolveEffectivePlatformPermissions(
      row.platformRole,
      row.platformPermissions,
      row.isSuperAdmin,
    ),
  };
}

export async function isBootstrapNeeded(): Promise<boolean> {
  const settings = await ensurePlatformSettings();
  if (settings.bootstrapCompleted) return false;
  const superAdmins = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        or(eq(users.isSuperAdmin, true), eq(users.platformRole, PLATFORM_ROLES.SUPER_ADMIN)),
        ne(users.status, 'deleted'),
      ),
    )
    .limit(1);
  const hasSuperAdmin = superAdmins.length > 0;
  if (hasSuperAdmin) {
    await db
      .update(platformSettings)
      .set({ bootstrapCompleted: true, updatedAt: new Date() })
      .where(eq(platformSettings.id, 1));
    return false;
  }
  return true;
}

export function registerAuthRoutes(app: Express) {
  app.get('/api/auth/bootstrap-status', async (_req, res) => {
    try {
      const settings = await ensurePlatformSettings();
      const needsBootstrap = await isBootstrapNeeded();
      res.json({
        needsBootstrap,
        platformConfig: {
          identity: settings.identity,
          registration: {
            allowRegistration: settings.registration.allowRegistration && settings.featureFlags.registration,
            allowGuestMode: settings.registration.allowGuestMode && settings.featureFlags.guestMode,
            allowOptionalGoogleOAuth: settings.registration.allowOptionalGoogleOAuth,
            minUsernameLength: settings.registration.minUsernameLength,
            minPasswordLength: settings.registration.minPasswordLength,
            requireStrongPassword: settings.registration.requireStrongPassword,
          },
          featureFlags: settings.featureFlags,
          paymentMode: getPaymentMode(),
        },
      });
    } catch (error) {
      console.error('Bootstrap status error:', error);
      res.status(500).json({ error: 'Unable to check platform initialization status.' });
    }
  });

  app.post('/api/auth/bootstrap-super-admin', rateLimit('bootstrap_admin', 10, 60_000), async (req, res) => {
    try {
      const needed = await isBootstrapNeeded();
      if (!needed) {
        await recordSecurityEvent({
          eventType: 'bootstrap_rejected_already_completed',
          severity: 'warning',
          req,
        });
        res.status(403).json({ error: 'راه‌اندازی اولیه مدیر ارشد قبلاً انجام و قفل شده است.' });
        return;
      }

      const requiredSecret = process.env['BOOTSTRAP_SETUP_SECRET']?.trim();
      if (process.env['NODE_ENV'] === 'production' && (!requiredSecret || requiredSecret.length < 32)) {
        res.status(503).json({ error: 'Initial admin setup is disabled until a 32+ character BOOTSTRAP_SETUP_SECRET is configured.' });
        return;
      }
      if (requiredSecret) {
        const providedSecret = String(req.body?.setupSecret || req.headers['x-bootstrap-secret'] || '').trim();
        const providedDigest = crypto.createHash('sha256').update(providedSecret, 'utf8').digest();
        const requiredDigest = crypto.createHash('sha256').update(requiredSecret, 'utf8').digest();
        if (!crypto.timingSafeEqual(providedDigest, requiredDigest)) {
          await recordSecurityEvent({
            eventType: 'bootstrap_rejected_invalid_secret',
            severity: 'critical',
            req,
          });
          res.status(403).json({ error: 'کد امنیتی راه‌اندازی معتبر نیست.' });
          return;
        }
      }

      const settings = await ensurePlatformSettings();
      const username = normalizeUsername(req.body?.username);
      const password = String(req.body?.password || '');
      const confirmPassword = String(req.body?.confirmPassword || '');
      const displayName = String(req.body?.displayName || 'مدیر ارشد پلتفرم').trim().slice(0, 120);
      const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 160);

      const usernameErr = validateUsernameFormat(username, Math.max(3, settings.registration.minUsernameLength));
      if (usernameErr) {
        res.status(400).json({ error: usernameErr });
        return;
      }

      if (password !== confirmPassword) {
        res.status(400).json({ error: 'رمز و تکرارش با هم نمی‌خونن.' });
        return;
      }

      const strength = evaluatePasswordStrength(
        password,
        Math.max(10, settings.registration.minPasswordLength),
        true,
      );
      if (!strength.valid) {
        res.status(400).json({
          error: 'رمز عبور مدیر ارشد باید حداقل ۱۰ کاراکتر و شامل حروف و عدد باشد.',
          issues: strength.issues,
        });
        return;
      }

      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ error: 'ایمیل رو درست وارد نکردی؛ یه نگاه دیگه بنداز.' });
        return;
      }

      const existingByUsername = await db.select().from(users).where(eq(users.username, username)).limit(1);
      if (existingByUsername.length > 0) {
        res.status(409).json({ error: 'این نام کاربری قبلاً گرفته شده؛ یکی دیگه امتحان کن.' });
        return;
      }

      const passwordHash = hashPassword(password);
      const uid = `local_sa_${crypto.randomUUID()}`;

      const [created] = await db
        .insert(users)
        .values({
          uid,
          username,
          email: email || '',
          displayName,
          passwordHash,
          isSuperAdmin: true,
          platformRole: PLATFORM_ROLES.SUPER_ADMIN,
          platformPermissions: [...ALL_PLATFORM_PERMISSIONS],
          status: 'active',
          preferredLocale: settings.identity.defaultLocale || 'fa',
          preferredTheme: settings.identity.defaultTheme || 'system',
          lastLoginAt: new Date(),
        })
        .returning();

      await db
        .update(platformSettings)
        .set({ bootstrapCompleted: true, updatedByUserId: created.id, updatedAt: new Date() })
        .where(eq(platformSettings.id, 1));

      const { rawToken, expiresAt } = await createSessionForUser({
        userId: created.id,
        isGuest: false,
        rememberMe: false,
        req,
      });

      setSessionCookie(res, req, rawToken, expiresAt);

      await recordAuditEvent({
        actorUserId: created.id,
        actorEmail: created.email || created.username || created.uid,
        action: 'platform.super_admin_bootstrapped',
        targetType: 'user',
        targetId: String(created.id),
        metadata: { username: created.username },
      });

      await recordSecurityEvent({
        userId: created.id,
        username: created.username,
        eventType: 'super_admin_bootstrapped',
        severity: 'info',
        req,
      });

      res.status(201).json({
        user: serializeClientUser(created),
        sessionToken: rawToken,
        organizations: [],
      });
    } catch (error) {
      console.error('Bootstrap super admin error:', error);
      res.status(500).json({ error: 'خطا در ایجاد حساب مدیر ارشد اولیه.' });
    }
  });

  app.post('/api/auth/register', rateLimit('auth_register', 15, 60_000), async (req, res) => {
    try {
      const settings = await ensurePlatformSettings();
      if (!settings.featureFlags.registration || !settings.registration.allowRegistration) {
        res.status(403).json({ error: 'ثبت‌نام عمومی فعلاً بسته‌ست. با مدیر پلتفرم تماس بگیر.' });
        return;
      }

      const username = normalizeUsername(req.body?.username);
      const password = String(req.body?.password || '');
      const confirmPassword = String(req.body?.confirmPassword || '');
      const firstName = req.body?.firstName ? String(req.body.firstName).trim().slice(0, 80) : null;
      const lastName = req.body?.lastName ? String(req.body.lastName).trim().slice(0, 80) : null;
      const rawDisplayName = String(req.body?.displayName || '').trim();
      const displayName = (
        rawDisplayName ||
        [firstName, lastName].filter(Boolean).join(' ') ||
        username
      ).slice(0, 120);
      const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 160);
      const phone = req.body?.phone ? String(req.body.phone).trim().slice(0, 32) : null;
      const avatarUrl = validateAvatarUrl(req.body?.avatarUrl);

      const usernameErr = validateUsernameFormat(username, settings.registration.minUsernameLength);
      if (usernameErr) {
        res.status(400).json({ error: usernameErr });
        return;
      }

      if (password !== confirmPassword) {
        res.status(400).json({ error: 'رمز و تکرارش با هم نمی‌خونن.' });
        return;
      }

      const strength = evaluatePasswordStrength(
        password,
        settings.registration.minPasswordLength,
        settings.registration.requireStrongPassword,
      );
      if (!strength.valid) {
        res.status(400).json({
          error: `رمز عبور باید حداقل ${settings.registration.minPasswordLength} کاراکتر و شامل حروف و عدد باشد.`,
          issues: strength.issues,
        });
        return;
      }

      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ error: 'ایمیل رو درست وارد نکردی؛ یه نگاه دیگه بنداز.' });
        return;
      }

      const existingUsers = await db.select().from(users);
      if (existingUsers.some((u) => (u.username || '').toLowerCase() === username)) {
        res.status(409).json({ error: 'این نام کاربری قبلاً گرفته شده؛ یکی دیگه امتحان کن.' });
        return;
      }
      if (email && existingUsers.some((u) => (u.email || '').toLowerCase() === email && u.status !== 'deleted')) {
        res.status(409).json({ error: 'با این ایمیل قبلاً حساب ساخته شده. شاید باید وارد بشی؟' });
        return;
      }

      const passwordHash = hashPassword(password);
      const uid = `local_${crypto.randomUUID()}`;

      const [created] = await db
        .insert(users)
        .values({
          uid,
          username,
          email: email || '',
          displayName,
          firstName,
          lastName,
          phone,
          avatarUrl,
          passwordHash,
          isSuperAdmin: false,
          platformRole: PLATFORM_ROLES.PARTICIPANT,
          platformPermissions: [],
          status: 'active',
          preferredLocale: settings.identity.defaultLocale || 'fa',
          preferredTheme: settings.identity.defaultTheme || 'system',
          lastLoginAt: new Date(),
        })
        .returning();

      if (email) {
        await db
          .update(organizationMemberships)
          .set({ userId: created.id, status: 'active' })
          .where(and(eq(organizationMemberships.invitedEmail, email), eq(organizationMemberships.status, 'invited')));
      }

      const { rawToken, expiresAt } = await createSessionForUser({
        userId: created.id,
        isGuest: false,
        rememberMe: Boolean(req.body?.rememberMe),
        req,
      });

      setSessionCookie(res, req, rawToken, expiresAt);

      await recordSecurityEvent({
        userId: created.id,
        username: created.username,
        eventType: 'user_registered',
        severity: 'info',
        req,
      });

      const orgs = await loadUserOrganizations(created.id);
      res.status(201).json({
        user: serializeClientUser(created),
        sessionToken: rawToken,
        organizations: orgs,
      });
    } catch (error) {
      console.error('Register error:', error);
      res.status(500).json({ error: 'ثبت‌نام انجام نشد. دوباره امتحان کن.' });
    }
  });

  app.post('/api/auth/login', rateLimit('auth_login', 25, 60_000), async (req, res) => {
    try {
      const settings = await ensurePlatformSettings();
      const identifier = normalizeUsername(req.body?.username || req.body?.identifier);
      const password = String(req.body?.password || '');
      const mfaCode = String(req.body?.mfaCode || '').trim();
      const rememberMe = Boolean(req.body?.rememberMe);

      if (!identifier || !password) {
        res.status(400).json({ error: 'نام کاربری و رمز رو بنویس.' });
        return;
      }

      const allUsers = await db.select().from(users);
      const target = allUsers.find(
        (u) =>
          !u.isGuest &&
          u.status !== 'deleted' &&
          ((u.username && u.username.toLowerCase() === identifier) ||
            (identifier.includes('@') && u.email && u.email.toLowerCase() === identifier)),
      );

      if (!target || !target.passwordHash) {
        await recordSecurityEvent({
          username: identifier,
          eventType: 'login_failed_unknown_user',
          severity: 'warning',
          req,
        });
        res.status(401).json({ error: 'نام کاربری یا رمز درست نیست.' });
        return;
      }

      if (target.status !== 'active') {
        await recordSecurityEvent({
          userId: target.id,
          username: target.username,
          eventType: 'login_blocked_inactive_account',
          severity: 'warning',
          req,
          details: { status: target.status },
        });
        res.status(403).json({
          error:
            target.status === 'suspended'
              ? 'حسابت توسط مدیر پلتفرم معلق شده.'
              : 'این حساب فعال نیست.',
        });
        return;
      }

      if (target.lockedUntil && new Date(target.lockedUntil).getTime() > Date.now()) {
        const minsLeft = Math.max(1, Math.ceil((new Date(target.lockedUntil).getTime() - Date.now()) / 60_000));
        res.status(423).json({
          error: `چند بار پشت سر هم اشتباه زدی و حساب موقتاً قفل شد. ${minsLeft} دقیقه دیگه دوباره امتحان کن.`,
          lockedUntil: target.lockedUntil,
        });
        return;
      }

      const passwordOk = verifyPassword(password, target.passwordHash);
      if (!passwordOk) {
        const nextFailed = (target.failedLoginAttempts || 0) + 1;
        const maxAttempts = Math.max(3, settings.registration.maxFailedLogins || 5);
        const lockMinutes = Math.max(1, settings.registration.lockoutMinutes || 15);
        const shouldLock = nextFailed >= maxAttempts;
        const lockedUntil = shouldLock ? new Date(Date.now() + lockMinutes * 60_000) : null;

        await db
          .update(users)
          .set({
            failedLoginAttempts: nextFailed,
            lockedUntil,
          })
          .where(eq(users.id, target.id));

        await recordSecurityEvent({
          userId: target.id,
          username: target.username,
          eventType: shouldLock ? 'account_locked_failed_logins' : 'login_failed_bad_password',
          severity: shouldLock ? 'critical' : 'warning',
          req,
          details: { attempts: nextFailed },
        });

        res.status(shouldLock ? 423 : 401).json({
          error: shouldLock
            ? `تعداد تلاش‌های اشتباه از حد مجاز گذشت و حساب ${lockMinutes} دقیقه قفل شد.`
            : 'نام کاربری یا رمز درست نیست.',
        });
        return;
      }

      if (target.mfaEnabled && target.mfaSecret) {
        if (!mfaCode) {
          res.status(200).json({ mfaRequired: true });
          return;
        }
        if (!verifyTotpCode(target.mfaSecret, mfaCode)) {
          await recordSecurityEvent({
            userId: target.id,
            username: target.username,
            eventType: 'login_failed_invalid_mfa',
            severity: 'warning',
            req,
          });
          res.status(401).json({ error: 'کد تأیید درست نیست؛ یه بار دیگه بزن.', mfaRequired: true });
          return;
        }
      }

      const [updatedUser] = await db
        .update(users)
        .set({
          failedLoginAttempts: 0,
          lockedUntil: null,
          lastLoginAt: new Date(),
        })
        .where(eq(users.id, target.id))
        .returning();

      const { rawToken, expiresAt } = await createSessionForUser({
        userId: target.id,
        isGuest: false,
        rememberMe,
        req,
      });

      setSessionCookie(res, req, rawToken, expiresAt);

      await recordSecurityEvent({
        userId: target.id,
        username: target.username,
        eventType: 'login_success',
        severity: 'info',
        req,
      });

      const orgs = await loadUserOrganizations(target.id);
      res.json({
        user: serializeClientUser(updatedUser || target),
        sessionToken: rawToken,
        organizations: orgs,
      });
    } catch (error) {
      console.error('Login error:', error);
      res.status(500).json({ error: 'ورود انجام نشد. دوباره امتحان کن.' });
    }
  });

  app.post('/api/auth/guest', rateLimit('auth_guest', 20, 60_000), async (req, res) => {
    try {
      const settings = await ensurePlatformSettings();
      if (!settings.featureFlags.guestMode || !settings.registration.allowGuestMode) {
        res.status(403).json({ error: 'ورود مهمان فعلاً بسته‌ست.' });
        return;
      }

      const rawName = String(req.body?.displayName || '').trim().slice(0, 60);
      const guestTag = crypto.randomBytes(2).toString('hex').toUpperCase();
      const displayName = rawName || `مهمان ${guestTag}`;
      const guestExpiresAt = new Date(Date.now() + 4 * 3600 * 1000);

      const [guestUser] = await db
        .insert(users)
        .values({
          uid: `guest_${crypto.randomUUID()}`,
          username: null,
          email: '',
          displayName,
          isSuperAdmin: false,
          platformRole: PLATFORM_ROLES.GUEST,
          platformPermissions: [],
          status: 'active',
          isGuest: true,
          guestExpiresAt,
          preferredLocale: settings.identity.defaultLocale || 'fa',
          preferredTheme: settings.identity.defaultTheme || 'system',
          lastLoginAt: new Date(),
        })
        .returning();

      const { rawToken, expiresAt } = await createSessionForUser({
        userId: guestUser.id,
        isGuest: true,
        ttlHoursOverride: 4,
        req,
      });

      setSessionCookie(res, req, rawToken, expiresAt);

      await recordSecurityEvent({
        userId: guestUser.id,
        username: guestUser.uid,
        eventType: 'guest_session_created',
        severity: 'info',
        req,
      });

      res.status(201).json({
        user: serializeClientUser(guestUser),
        sessionToken: rawToken,
        organizations: [],
        isGuest: true,
      });
    } catch (error) {
      console.error('Guest session error:', error);
      res.status(500).json({ error: 'نشست مهمان ساخته نشد.' });
    }
  });

  app.post('/api/auth/oauth/firebase', rateLimit('auth_oauth', 20, 60_000), async (req, res) => {
    try {
      const settings = await ensurePlatformSettings();
      if (!settings.registration.allowOptionalGoogleOAuth) {
        res.status(403).json({ error: 'ورود اختیاری از طریق Google توسط مدیر غیرفعال شده است.' });
        return;
      }
      const idToken = String(req.body?.idToken || '').trim();
      if (!idToken) {
        res.status(400).json({ error: 'توکن احراز هویت ارسال نشده است.' });
        return;
      }
      const decoded = await adminAuth.verifyIdToken(idToken);
      const synced = await syncFirebaseUser({
        uid: decoded.uid,
        email: decoded.email || `${decoded.uid}@oauth.local`,
        name: decoded.name,
        picture: decoded.picture,
        provider: decoded.firebase?.sign_in_provider || 'google',
      });
      if (synced.status !== 'active') {
        res.status(403).json({ error: 'این حساب کاربری در حال حاضر فعال نیست.' });
        return;
      }
      const [updated] = await db
        .update(users)
        .set({ lastLoginAt: new Date() })
        .where(eq(users.id, synced.id))
        .returning();

      const { rawToken, expiresAt } = await createSessionForUser({
        userId: synced.id,
        isGuest: false,
        rememberMe: true,
        req,
      });
      setSessionCookie(res, req, rawToken, expiresAt);

      const orgs = await loadUserOrganizations(synced.id);
      res.json({
        user: serializeClientUser(updated || synced),
        sessionToken: rawToken,
        organizations: orgs,
      });
    } catch (error) {
      console.error('Optional Firebase OAuth exchange error:', error);
      res.status(401).json({ error: 'تایید توکن Google انجام نشد. از ورود با نام کاربری استفاده کنید.' });
    }
  });

  app.get('/api/auth/me', optionalAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.authUser) {
        res.json({ authenticated: false, user: null, organizations: [] });
        return;
      }
      const [userRow] = await db.select().from(users).where(eq(users.id, req.authUser.id)).limit(1);
      if (!userRow) {
        res.json({ authenticated: false, user: null, organizations: [] });
        return;
      }
      const orgs = userRow.isGuest ? [] : await loadUserOrganizations(userRow.id);
      res.json({
        authenticated: true,
        user: serializeClientUser(userRow),
        organizations: orgs,
      });
    } catch (error) {
      console.error('Auth me error:', error);
      res.status(500).json({ error: 'Failed to load current account.' });
    }
  });

  app.post('/api/auth/logout', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const authHeader = req.headers.authorization;
      const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
      const cookie = parseCookieValue(req, SESSION_COOKIE_NAME);
      const token = bearer || cookie;
      if (token) {
        await db
          .update(userSessions)
          .set({ revokedAt: new Date() })
          .where(eq(userSessions.tokenHash, hashSessionToken(token)));
      } else if (req.authSessionId) {
        await db
          .update(userSessions)
          .set({ revokedAt: new Date() })
          .where(eq(userSessions.id, req.authSessionId));
      }
      clearSessionCookie(res, req);
      res.json({ ok: true });
    } catch (error) {
      console.error('Logout error:', error);
      clearSessionCookie(res, req);
      res.json({ ok: true });
    }
  });

  app.post('/api/auth/logout-all', requireAuth, async (req: AuthRequest, res) => {
    try {
      await db
        .update(userSessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(userSessions.userId, req.authUser!.id), isNull(userSessions.revokedAt)));
      clearSessionCookie(res, req);
      await recordSecurityEvent({
        userId: req.authUser!.id,
        username: req.authUser!.username,
        eventType: 'logout_all_devices',
        severity: 'info',
        req,
      });
      res.json({ ok: true });
    } catch (error) {
      console.error('Logout all error:', error);
      res.status(500).json({ error: 'Unable to revoke all sessions.' });
    }
  });

  app.post('/api/auth/reset-password', rateLimit('auth_reset', 15, 60_000), async (req, res) => {
    try {
      const settings = await ensurePlatformSettings();
      const rawToken = String(req.body?.token || '').trim();
      const newPassword = String(req.body?.newPassword || '');
      const confirmPassword = String(req.body?.confirmPassword || '');

      if (!rawToken || !newPassword) {
        res.status(400).json({ error: 'توکن بازیابی و رمز عبور جدید الزامی هستند.' });
        return;
      }
      if (newPassword !== confirmPassword) {
        res.status(400).json({ error: 'رمز عبور جدید و تکرار آن مطابقت ندارند.' });
        return;
      }

      const strength = evaluatePasswordStrength(
        newPassword,
        settings.registration.minPasswordLength,
        settings.registration.requireStrongPassword,
      );
      if (!strength.valid) {
        res.status(400).json({
          error: `رمز عبور جدید باید حداقل ${settings.registration.minPasswordLength} کاراکتر و شامل حروف و عدد باشد.`,
        });
        return;
      }

      const tokenHash = hashSessionToken(rawToken);
      const [resetRow] = await db
        .select()
        .from(passwordResetTokens)
        .where(eq(passwordResetTokens.tokenHash, tokenHash))
        .limit(1);

      if (!resetRow || resetRow.usedAt || new Date(resetRow.expiresAt).getTime() <= Date.now()) {
        res.status(400).json({ error: 'کد بازیابی درست نیست یا منقضی شده.' });
        return;
      }

      await db
        .update(users)
        .set({
          passwordHash: hashPassword(newPassword),
          mustChangePassword: false,
          failedLoginAttempts: 0,
          lockedUntil: null,
        })
        .where(eq(users.id, resetRow.userId));

      await db
        .update(passwordResetTokens)
        .set({ usedAt: new Date() })
        .where(eq(passwordResetTokens.id, resetRow.id));

      await db
        .update(userSessions)
        .set({ revokedAt: new Date() })
        .where(eq(userSessions.userId, resetRow.userId));

      await recordSecurityEvent({
        userId: resetRow.userId,
        eventType: 'password_reset_completed',
        severity: 'info',
        req,
      });

      res.json({ ok: true });
    } catch (error) {
      console.error('Reset password error:', error);
      res.status(500).json({ error: 'رمز عوض نشد. دوباره امتحان کن.' });
    }
  });

  app.patch('/api/auth/profile', requireAuth, requireNonGuest, async (req: AuthRequest, res) => {
    try {
      const userId = req.authUser!.id;
      const patch: Partial<typeof users.$inferInsert> = {};

      if (req.body?.displayName !== undefined) {
        const dn = String(req.body.displayName).trim().slice(0, 120);
        if (!dn) {
          res.status(400).json({ error: 'اسم نمایشی نمی‌تونه خالی باشه.' });
          return;
        }
        patch.displayName = dn;
      }
      if (req.body?.firstName !== undefined) {
        patch.firstName = req.body.firstName ? String(req.body.firstName).trim().slice(0, 80) : null;
      }
      if (req.body?.lastName !== undefined) {
        patch.lastName = req.body.lastName ? String(req.body.lastName).trim().slice(0, 80) : null;
      }
      if (req.body?.phone !== undefined) {
        patch.phone = req.body.phone ? String(req.body.phone).trim().slice(0, 32) : null;
      }
      if (req.body?.avatarUrl !== undefined) {
        patch.avatarUrl = validateAvatarUrl(req.body.avatarUrl);
      }
      if (req.body?.preferredLocale === 'fa' || req.body?.preferredLocale === 'en') {
        patch.preferredLocale = req.body.preferredLocale;
      }
      if (['light', 'dark', 'system'].includes(req.body?.preferredTheme)) {
        patch.preferredTheme = String(req.body.preferredTheme);
      }
      if (req.body?.email !== undefined) {
        const email = String(req.body.email || '').trim().toLowerCase().slice(0, 160);
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          res.status(400).json({ error: 'ایمیل رو درست وارد نکردی.' });
          return;
        }
        if (email) {
          const all = await db.select().from(users);
          if (all.some((u) => u.id !== userId && u.status !== 'deleted' && u.email.toLowerCase() === email)) {
            res.status(409).json({ error: 'این ایمیل برای حساب دیگری ثبت شده است.' });
            return;
          }
        }
        patch.email = email;
      }

      const [updated] = await db.update(users).set(patch).where(eq(users.id, userId)).returning();
      res.json({ user: serializeClientUser(updated) });
    } catch (error) {
      console.error('Update profile error:', error);
      res.status(500).json({ error: 'به‌روزرسانی پروفایل ناموفق بود.' });
    }
  });

  app.patch('/api/auth/username', requireAuth, requireNonGuest, async (req: AuthRequest, res) => {
    try {
      const settings = await ensurePlatformSettings();
      const userId = req.authUser!.id;
      const newUsername = normalizeUsername(req.body?.username);
      const currentPassword = String(req.body?.currentPassword || '');

      const err = validateUsernameFormat(newUsername, settings.registration.minUsernameLength);
      if (err) {
        res.status(400).json({ error: err });
        return;
      }

      const [userRow] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      if (!userRow) {
        res.status(404).json({ error: 'کاربر یافت نشد.' });
        return;
      }
      if (userRow.passwordHash && !verifyPassword(currentPassword, userRow.passwordHash)) {
        res.status(401).json({ error: 'رمز فعلی درست نیست.' });
        return;
      }

      const all = await db.select().from(users);
      if (all.some((u) => u.id !== userId && (u.username || '').toLowerCase() === newUsername)) {
        res.status(409).json({ error: 'این نام کاربری قبلاً استفاده شده است.' });
        return;
      }

      const [updated] = await db
        .update(users)
        .set({ username: newUsername })
        .where(eq(users.id, userId))
        .returning();

      await recordSecurityEvent({
        userId,
        username: newUsername,
        eventType: 'username_changed',
        severity: 'info',
        req,
        details: { previousUsername: userRow.username },
      });

      res.json({ user: serializeClientUser(updated) });
    } catch (error) {
      console.error('Username change error:', error);
      res.status(500).json({ error: 'تغییر نام کاربری ناموفق بود.' });
    }
  });

  app.post('/api/auth/change-password', requireAuth, requireNonGuest, async (req: AuthRequest, res) => {
    try {
      const settings = await ensurePlatformSettings();
      const userId = req.authUser!.id;
      const currentPassword = String(req.body?.currentPassword || '');
      const newPassword = String(req.body?.newPassword || '');
      const confirmPassword = String(req.body?.confirmPassword || '');
      const revokeOtherSessions = req.body?.revokeOtherSessions !== false;

      if (newPassword !== confirmPassword) {
        res.status(400).json({ error: 'رمز عبور جدید و تکرار آن مطابقت ندارند.' });
        return;
      }

      const [userRow] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      if (!userRow) {
        res.status(404).json({ error: 'کاربر یافت نشد.' });
        return;
      }

      if (userRow.passwordHash && !verifyPassword(currentPassword, userRow.passwordHash)) {
        res.status(401).json({ error: 'رمز فعلی درست نیست.' });
        return;
      }

      const strength = evaluatePasswordStrength(
        newPassword,
        settings.registration.minPasswordLength,
        settings.registration.requireStrongPassword,
      );
      if (!strength.valid) {
        res.status(400).json({
          error: `رمز عبور جدید باید حداقل ${settings.registration.minPasswordLength} کاراکتر و شامل حروف و عدد باشد.`,
        });
        return;
      }

      const [updated] = await db
        .update(users)
        .set({
          passwordHash: hashPassword(newPassword),
          mustChangePassword: false,
        })
        .where(eq(users.id, userId))
        .returning();

      if (revokeOtherSessions) {
        const activeSessions = await db.select().from(userSessions).where(eq(userSessions.userId, userId));
        for (const s of activeSessions) {
          if (s.id !== req.authSessionId && !s.revokedAt) {
            await db.update(userSessions).set({ revokedAt: new Date() }).where(eq(userSessions.id, s.id));
          }
        }
      }

      await recordSecurityEvent({
        userId,
        username: userRow.username,
        eventType: 'password_changed',
        severity: 'info',
        req,
      });

      res.json({ ok: true, user: serializeClientUser(updated) });
    } catch (error) {
      console.error('Change password error:', error);
      res.status(500).json({ error: 'تغییر رمز عبور ناموفق بود.' });
    }
  });

  app.get('/api/auth/sessions', requireAuth, requireNonGuest, async (req: AuthRequest, res) => {
    try {
      const rows = await db
        .select()
        .from(userSessions)
        .where(eq(userSessions.userId, req.authUser!.id))
        .orderBy(desc(userSessions.lastActiveAt));

      const now = Date.now();
      const active = rows
        .filter((r) => !r.revokedAt && new Date(r.expiresAt).getTime() > now)
        .map((r) => ({
          id: r.id,
          userAgent: r.userAgent,
          ipAddress: r.ipAddress,
          rememberMe: r.rememberMe,
          isCurrent: r.id === req.authSessionId,
          createdAt: r.createdAt,
          lastActiveAt: r.lastActiveAt,
          expiresAt: r.expiresAt,
        }));

      res.json({ sessions: active });
    } catch (error) {
      console.error('List auth sessions error:', error);
      res.status(500).json({ error: 'Unable to load active sessions.' });
    }
  });

  app.delete('/api/auth/sessions/:sessionId', requireAuth, requireNonGuest, async (req: AuthRequest, res) => {
    try {
      const targetId = req.params['sessionId'];
      const [row] = await db
        .select()
        .from(userSessions)
        .where(and(eq(userSessions.id, targetId), eq(userSessions.userId, req.authUser!.id)))
        .limit(1);

      if (!row) {
        res.status(404).json({ error: 'نشست یافت نشد.' });
        return;
      }

      await db.update(userSessions).set({ revokedAt: new Date() }).where(eq(userSessions.id, row.id));
      if (row.id === req.authSessionId) {
        clearSessionCookie(res, req);
      }
      res.json({ ok: true });
    } catch (error) {
      console.error('Revoke session error:', error);
      res.status(500).json({ error: 'Unable to revoke session.' });
    }
  });

  app.post('/api/auth/mfa/setup', requireAuth, requireNonGuest, async (req: AuthRequest, res) => {
    try {
      const [userRow] = await db.select().from(users).where(eq(users.id, req.authUser!.id)).limit(1);
      if (!userRow) {
        res.status(404).json({ error: 'User not found' });
        return;
      }
      const secret = generateTotpSecret();
      await db.update(users).set({ mfaSecret: secret }).where(eq(users.id, userRow.id));
      const otpauthUri = buildTotpUri(secret, userRow.username || userRow.email || userRow.uid);
      res.json({ secret, otpauthUri });
    } catch (error) {
      console.error('MFA setup error:', error);
      res.status(500).json({ error: 'Unable to initialize MFA.' });
    }
  });

  app.post('/api/auth/mfa/verify', requireAuth, requireNonGuest, async (req: AuthRequest, res) => {
    try {
      const code = String(req.body?.code || '').trim();
      const [userRow] = await db.select().from(users).where(eq(users.id, req.authUser!.id)).limit(1);
      if (!userRow || !userRow.mfaSecret) {
        res.status(400).json({ error: 'ابتدا راه‌اندازی MFA را آغاز کنید.' });
        return;
      }
      if (!verifyTotpCode(userRow.mfaSecret, code)) {
        res.status(400).json({ error: 'این کد درست نیست؛ دوباره بزن.' });
        return;
      }
      const [updated] = await db
        .update(users)
        .set({ mfaEnabled: true })
        .where(eq(users.id, userRow.id))
        .returning();
      await recordSecurityEvent({
        userId: userRow.id,
        username: userRow.username,
        eventType: 'mfa_enabled',
        severity: 'info',
        req,
      });
      res.json({ user: serializeClientUser(updated) });
    } catch (error) {
      console.error('MFA verify error:', error);
      res.status(500).json({ error: 'MFA verification failed.' });
    }
  });

  app.post('/api/auth/mfa/disable', requireAuth, requireNonGuest, async (req: AuthRequest, res) => {
    try {
      const currentPassword = String(req.body?.currentPassword || '');
      const [userRow] = await db.select().from(users).where(eq(users.id, req.authUser!.id)).limit(1);
      if (!userRow) {
        res.status(404).json({ error: 'User not found' });
        return;
      }
      if (userRow.passwordHash && !verifyPassword(currentPassword, userRow.passwordHash)) {
        res.status(401).json({ error: 'رمز فعلی درست نیست.' });
        return;
      }
      const [updated] = await db
        .update(users)
        .set({ mfaEnabled: false, mfaSecret: null })
        .where(eq(users.id, userRow.id))
        .returning();
      await recordSecurityEvent({
        userId: userRow.id,
        username: userRow.username,
        eventType: 'mfa_disabled',
        severity: 'warning',
        req,
      });
      res.json({ user: serializeClientUser(updated) });
    } catch (error) {
      console.error('MFA disable error:', error);
      res.status(500).json({ error: 'Unable to disable MFA.' });
    }
  });

  app.post('/api/auth/deactivate', requireAuth, requireNonGuest, async (req: AuthRequest, res) => {
    try {
      const password = String(req.body?.password || '');
      const [userRow] = await db.select().from(users).where(eq(users.id, req.authUser!.id)).limit(1);
      if (!userRow) {
        res.status(404).json({ error: 'User not found' });
        return;
      }
      if (userRow.isSuperAdmin || userRow.platformRole === PLATFORM_ROLES.SUPER_ADMIN) {
        const allUsers = await db.select().from(users);
        const activeAdmins = allUsers.filter(
          (u) =>
            u.id !== userRow.id &&
            u.status === 'active' &&
            (u.isSuperAdmin || u.platformRole === PLATFORM_ROLES.SUPER_ADMIN),
        );
        if (activeAdmins.length === 0) {
          res.status(409).json({ error: 'تنها مدیر ارشد فعال پلتفرم نمی‌تواند حساب خود را غیرفعال کند.' });
          return;
        }
      }
      if (userRow.passwordHash && !verifyPassword(password, userRow.passwordHash)) {
        res.status(401).json({ error: 'رمز عبور تایید نشده است.' });
        return;
      }

      await db.update(users).set({ status: 'deactivated' }).where(eq(users.id, userRow.id));
      await db.update(userSessions).set({ revokedAt: new Date() }).where(eq(userSessions.userId, userRow.id));
      clearSessionCookie(res, req);
      await recordSecurityEvent({
        userId: userRow.id,
        username: userRow.username,
        eventType: 'account_deactivated_by_user',
        severity: 'warning',
        req,
      });
      res.json({ ok: true });
    } catch (error) {
      console.error('Deactivate account error:', error);
      res.status(500).json({ error: 'غیرفعال‌سازی حساب ناموفق بود.' });
    }
  });

  app.delete('/api/auth/account', requireAuth, requireNonGuest, async (req: AuthRequest, res) => {
    try {
      const password = String(req.body?.password || '');
      const [userRow] = await db.select().from(users).where(eq(users.id, req.authUser!.id)).limit(1);
      if (!userRow) {
        res.status(404).json({ error: 'User not found' });
        return;
      }
      if (userRow.isSuperAdmin || userRow.platformRole === PLATFORM_ROLES.SUPER_ADMIN) {
        const allUsers = await db.select().from(users);
        const activeAdmins = allUsers.filter(
          (u) =>
            u.id !== userRow.id &&
            u.status === 'active' &&
            (u.isSuperAdmin || u.platformRole === PLATFORM_ROLES.SUPER_ADMIN),
        );
        if (activeAdmins.length === 0) {
          res.status(409).json({ error: 'تنها مدیر ارشد فعال پلتفرم قابل حذف نیست.' });
          return;
        }
      }
      if (userRow.passwordHash && !verifyPassword(password, userRow.passwordHash)) {
        res.status(401).json({ error: 'رمز عبور تایید نشده است.' });
        return;
      }

      const ownedOrgs = await db
        .select()
        .from(organizations)
        .where(eq(organizations.ownerUserId, userRow.id));
      const activeOwned = ownedOrgs.filter((o) => o.status !== 'archived');
      if (activeOwned.length > 0) {
        res.status(409).json({
          error: 'پیش از حذف حساب، مالکیت سازمان‌های فعال خود را منتقل یا بایگانی کنید.',
        });
        return;
      }

      await db
        .update(users)
        .set({
          status: 'deleted',
          username: null,
          email: `deleted_${userRow.id}@deleted.local`,
          displayName: 'کاربر حذف‌شده',
          firstName: null,
          lastName: null,
          phone: null,
          avatarUrl: null,
          passwordHash: null,
          mfaSecret: null,
          mfaEnabled: false,
        })
        .where(eq(users.id, userRow.id));

      await db.update(userSessions).set({ revokedAt: new Date() }).where(eq(userSessions.userId, userRow.id));
      clearSessionCookie(res, req);

      await recordSecurityEvent({
        userId: userRow.id,
        eventType: 'account_deleted_anonymized',
        severity: 'warning',
        req,
      });

      res.json({ ok: true });
    } catch (error) {
      console.error('Delete account error:', error);
      res.status(500).json({ error: 'حذف حساب ناموفق بود.' });
    }
  });
}
