import 'dotenv/config';
import crypto from 'node:crypto';
import { and, eq, ne, or } from 'drizzle-orm';
import { db, isPostgresConfigured } from '../db/index.ts';
import { platformSettings, users } from '../db/schema.ts';
import { ALL_PLATFORM_PERMISSIONS, PLATFORM_ROLES } from '../shared/capabilities.ts';
import { evaluatePasswordStrength, hashPassword, recordAuditEvent, recordSecurityEvent } from './security.ts';
import { ensureBaselinePlans, ensurePlatformSettings } from './seed.ts';

function parseArg(flag: string): string {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && process.argv[idx + 1]) return process.argv[idx + 1];
  const prefixed = process.argv.find((a) => a.startsWith(`${flag}=`));
  return prefixed ? prefixed.slice(flag.length + 1) : '';
}

async function main() {
  const username = (parseArg('--username') || process.env['SUPER_ADMIN_USERNAME'] || '').trim().toLowerCase();
  const password = parseArg('--password') || process.env['SUPER_ADMIN_PASSWORD'] || '';
  const displayName = (parseArg('--name') || process.env['SUPER_ADMIN_DISPLAY_NAME'] || 'مدیر ارشد پلتفرم').trim();
  const email = (parseArg('--email') || process.env['SUPER_ADMIN_EMAIL'] || '').trim().toLowerCase();

  // Make bootstrap safe as a Railway pre-deploy step on every future deploy.
  // Empty credentials intentionally leave the one-time web setup flow available.
  if (!username && !password) {
    console.log('Super Admin bootstrap skipped: set SUPER_ADMIN_USERNAME and SUPER_ADMIN_PASSWORD to create it automatically.');
    process.exit(0);
  }
  if (!username || !password) {
    console.error('Both SUPER_ADMIN_USERNAME and SUPER_ADMIN_PASSWORD must be set.');
    process.exit(1);
  }
  if (!isPostgresConfigured) {
    console.error('Super Admin bootstrap requires a real PostgreSQL connection. Set DATABASE_URL first.');
    process.exit(1);
  }

  await ensureBaselinePlans();
  const settings = await ensurePlatformSettings();
  if (settings.bootstrapCompleted) {
    console.log('Super Admin bootstrap skipped: initial setup is already complete.');
    process.exit(0);
  }

  const [existingSuperAdmin] = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        or(eq(users.isSuperAdmin, true), eq(users.platformRole, PLATFORM_ROLES.SUPER_ADMIN)),
        ne(users.status, 'deleted'),
      ),
    )
    .limit(1);
  if (existingSuperAdmin) {
    await db
      .update(platformSettings)
      .set({ bootstrapCompleted: true, updatedAt: new Date() })
      .where(eq(platformSettings.id, 1));
    console.log('Super Admin bootstrap skipped: an existing Superadmin was found and bootstrap has been locked.');
    process.exit(0);
  }

  const reservedUsernames = new Set(['admin', 'root', 'system', 'guest', 'support', 'api', 'null', 'undefined']);
  if (
    username.length < 3 ||
    username.length > 40 ||
    !/^[a-z0-9][a-z0-9._-]*[a-z0-9]$/.test(username) ||
    /[._-]{2}/.test(username) ||
    reservedUsernames.has(username)
  ) {
    console.error('Username must be 3–40 lowercase letters/numbers with optional single dots, dashes or underscores; reserved names are not allowed.');
    process.exit(1);
  }

  const strength = evaluatePasswordStrength(password, Math.max(10, settings.registration.minPasswordLength), true);
  if (!strength.valid) {
    console.error('Password must be at least 10 characters and include letters and numbers.');
    process.exit(1);
  }

  const [existing] = await db.select().from(users).where(eq(users.username, username)).limit(1);
  if (existing) {
    console.error(`Username "${username}" already exists.`);
    process.exit(1);
  }

  const [created] = await db
    .insert(users)
    .values({
      uid: `local_sa_${crypto.randomUUID()}`,
      username,
      email,
      displayName,
      passwordHash: hashPassword(password),
      isSuperAdmin: true,
      platformRole: PLATFORM_ROLES.SUPER_ADMIN,
      platformPermissions: [...ALL_PLATFORM_PERMISSIONS],
      status: 'active',
    })
    .returning();

  await db
    .update(platformSettings)
    .set({ bootstrapCompleted: true, updatedByUserId: created.id, updatedAt: new Date() })
    .where(eq(platformSettings.id, 1));

  await recordAuditEvent({
    actorUserId: created.id,
    actorEmail: created.username || created.uid,
    action: 'platform.super_admin_cli_bootstrapped',
    targetType: 'user',
    targetId: String(created.id),
  });

  await recordSecurityEvent({
    userId: created.id,
    username: created.username,
    eventType: 'super_admin_cli_bootstrapped',
    severity: 'info',
  });

  console.log(`Super Admin "${created.username}" created (id=${created.id}). Bootstrap is now permanently locked.`);
  process.exit(0);
}

main().catch((err) => {
  console.error('CLI bootstrap failed:', err);
  process.exit(1);
});
