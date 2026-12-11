import 'dotenv/config';
import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { assertDatabaseReady, db, isPostgresConfigured } from '../db/index.ts';
import { platformSettings, users } from '../db/schema.ts';
import { ALL_PLATFORM_PERMISSIONS, PLATFORM_ROLES } from '../shared/capabilities.ts';
import { isBootstrapNeeded } from './authRoutes.ts';
import { evaluatePasswordStrength, hashPassword, recordAuditEvent, recordSecurityEvent } from './security.ts';
import { ensureBaselinePlans, ensurePlatformSettings } from './seed.ts';


function parseArg(flag: string): string {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && process.argv[idx + 1]) return process.argv[idx + 1];
  const prefixed = process.argv.find((a) => a.startsWith(`${flag}=`));
  return prefixed ? prefixed.slice(flag.length + 1) : '';
}

async function main() {
  if (!isPostgresConfigured) {
    throw new Error('Super Admin bootstrap requires PostgreSQL. Set DATABASE_URL before running this command.');
  }
  await assertDatabaseReady();
  await ensureBaselinePlans();
  const settings = await ensurePlatformSettings();
  const needed = await isBootstrapNeeded();
  if (!needed) {
    console.error('Bootstrap aborted: A Super Admin already exists and bootstrap is locked.');
    process.exit(1);
  }

  const username = (parseArg('--username') || process.env['SUPER_ADMIN_USERNAME'] || '').trim().toLowerCase();
  const password = parseArg('--password') || process.env['SUPER_ADMIN_PASSWORD'] || '';
  const displayName = (parseArg('--name') || process.env['SUPER_ADMIN_DISPLAY_NAME'] || 'مدیر ارشد پلتفرم').trim();
  const email = (parseArg('--email') || process.env['SUPER_ADMIN_EMAIL'] || '').trim().toLowerCase();

  if (!username || username.length < 3 || !/^[a-z0-9][a-z0-9._-]*[a-z0-9]$/.test(username)) {
    console.error('Usage: npx tsx src/server/bootstrap-admin.ts --username <min-3-alnum> --password <strong-password>');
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
