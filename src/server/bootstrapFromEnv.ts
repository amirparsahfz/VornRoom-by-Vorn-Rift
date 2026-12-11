import crypto from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { platformSettings, userSessions, users } from '../db/schema.ts';
import { ALL_PLATFORM_PERMISSIONS, PLATFORM_ROLES } from '../shared/capabilities.ts';
import { isBootstrapNeeded } from './authRoutes.ts';
import { evaluatePasswordStrength, hashPassword, recordAuditEvent } from './security.ts';
import { ensureBaselinePlans, ensurePlatformSettings } from './seed.ts';

const USERNAME_RE = /^[a-z0-9][a-z0-9._-]*[a-z0-9]$/;

/**
 * Creates (or, on request, resets) the platform super admin from environment variables, so the
 * credentials can be chosen in the Railway dashboard instead of the public setup screen.
 *
 *   SUPER_ADMIN_USERNAME        required, 3+ chars: a-z 0-9 . _ -
 *   SUPER_ADMIN_PASSWORD        required, 10+ chars with letters and digits
 *   SUPER_ADMIN_DISPLAY_NAME    optional
 *   SUPER_ADMIN_EMAIL           optional
 *   SUPER_ADMIN_RESET_PASSWORD  "true" -> overwrite the password of that existing super admin
 *                               (set it for one deploy, then remove it)
 *
 * Without the reset flag an existing account is never modified, so restarting the server can
 * not undo a password the admin changed from the panel. The password is only ever hashed and
 * is never logged.
 */
export async function ensureSuperAdminFromEnv(): Promise<void> {
  const username = (process.env['SUPER_ADMIN_USERNAME'] || '').trim().toLowerCase();
  const password = process.env['SUPER_ADMIN_PASSWORD'] || '';
  if (!username && !password) return;
  if (!username || !password) {
    throw new Error('Set both SUPER_ADMIN_USERNAME and SUPER_ADMIN_PASSWORD, or leave both empty.');
  }
  const reservedUsernames = new Set(['admin', 'root', 'system', 'guest', 'support', 'api', 'null', 'undefined']);
  if (
    username.length < 3 ||
    username.length > 40 ||
    !USERNAME_RE.test(username) ||
    /[._-]{2}/.test(username) ||
    reservedUsernames.has(username)
  ) {
    throw new Error('SUPER_ADMIN_USERNAME must be 3-40 characters using a-z, 0-9, dot, dash or underscore; reserved names and repeated punctuation are not allowed.');
  }

  await ensureBaselinePlans();
  const settings = await ensurePlatformSettings();
  const wantReset = (process.env['SUPER_ADMIN_RESET_PASSWORD'] || '').trim().toLowerCase() === 'true';

  const [existing] = await db.select().from(users).where(eq(users.username, username)).limit(1);

  if (existing) {
    const isSuper = existing.isSuperAdmin || existing.platformRole === PLATFORM_ROLES.SUPER_ADMIN;
    if (!isSuper) {
      throw new Error(`SUPER_ADMIN_USERNAME "${username}" is already used by a regular account. Choose another username.`);
    }
    if (!wantReset) {
      console.log(`[bootstrap] Super admin "${username}" already exists (set SUPER_ADMIN_RESET_PASSWORD=true to reset its password).`);
      return;
    }
    const strength = evaluatePasswordStrength(password, Math.max(10, settings.registration.minPasswordLength), true);
    if (!strength.valid) {
      throw new Error('SUPER_ADMIN_PASSWORD must be at least 10 characters with letters and digits.');
    }
    await db
      .update(users)
      .set({
        passwordHash: hashPassword(password),
        status: 'active',
        mustChangePassword: false,
        failedLoginAttempts: 0,
        lockedUntil: null,
      })
      .where(eq(users.id, existing.id));
    // A reset must also end every session that was opened with the old password.
    await db
      .update(userSessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(userSessions.userId, existing.id), isNull(userSessions.revokedAt)));
    await recordAuditEvent({
      actorUserId: existing.id,
      actorEmail: existing.username || existing.uid,
      action: 'platform.super_admin_password_reset_from_env',
      targetType: 'user',
      targetId: String(existing.id),
    });
    console.log(`[bootstrap] Password for super admin "${username}" was reset from SUPER_ADMIN_PASSWORD. Remove SUPER_ADMIN_RESET_PASSWORD now.`);
    return;
  }

  if (!(await isBootstrapNeeded())) {
    console.log('[bootstrap] A super admin already exists; SUPER_ADMIN_USERNAME was ignored.');
    return;
  }

  const strength = evaluatePasswordStrength(password, Math.max(10, settings.registration.minPasswordLength), true);
  if (!strength.valid) {
    throw new Error('SUPER_ADMIN_PASSWORD must be at least 10 characters with letters and digits.');
  }

  const [created] = await db
    .insert(users)
    .values({
      uid: `local_sa_${crypto.randomUUID()}`,
      username,
      email: (process.env['SUPER_ADMIN_EMAIL'] || '').trim().toLowerCase().slice(0, 160),
      displayName: (process.env['SUPER_ADMIN_DISPLAY_NAME'] || 'مدیر ارشد پلتفرم').trim().slice(0, 120),
      passwordHash: hashPassword(password),
      isSuperAdmin: true,
      platformRole: PLATFORM_ROLES.SUPER_ADMIN,
      platformPermissions: [...ALL_PLATFORM_PERMISSIONS],
      status: 'active',
      preferredLocale: settings.identity.defaultLocale || 'fa',
      preferredTheme: settings.identity.defaultTheme || 'system',
    })
    .returning();

  await db
    .update(platformSettings)
    .set({ bootstrapCompleted: true, updatedByUserId: created.id, updatedAt: new Date() })
    .where(eq(platformSettings.id, 1));

  await recordAuditEvent({
    actorUserId: created.id,
    actorEmail: created.username || created.uid,
    action: 'platform.super_admin_bootstrapped_from_env',
    targetType: 'user',
    targetId: String(created.id),
  });
  console.log(`[bootstrap] Super admin "${username}" created from environment variables.`);
}
