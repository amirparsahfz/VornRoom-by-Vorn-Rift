import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Express, Request } from 'express';
import { desc, eq } from 'drizzle-orm';
import { db, dbPool } from '../db/index.ts';
import {
  announcements,
  auditEvents,
  contactInquiries,
  organizationMemberships,
  organizations,
  passwordResetTokens,
  payments,
  planPriceVersions,
  plans,
  platformCouponRedemptions,
  platformCoupons,
  platformSettings,
  recordings,
  roles,
  securityEvents,
  sessions,
  subscriptionHistory,
  subscriptions,
  supportRecords,
  uploadedAssets,
  users,
  userSessions,
} from '../db/schema.ts';
import {
  requireAuth,
  requireNonGuest,
  requirePlatformPermission,
  requireSuperAdmin,
  type AuthRequest,
} from '../middleware/auth.ts';
import {
  ALL_PLATFORM_PERMISSIONS,
  isPlatformAdminRole,
  PLATFORM_PERMISSIONS,
  PLATFORM_ROLE_DEFINITIONS,
  PLATFORM_ROLES,
  resolveEffectivePlatformPermissions,
  type PlatformPermission,
} from '../shared/capabilities.ts';
import {
  evaluatePasswordStrength,
  generateSessionToken,
  getApiMetricsSnapshot,
  hashPassword,
  hashSessionToken,
  recordAuditEvent,
  recordSecurityEvent,
  sanitizeUser,
  STORAGE_ROOT,
} from './security.ts';
import { getServerTurnDiagnostics } from './ice.ts';
import { createOrganizationWithDefaults, ensureBaselinePlans, ensurePlatformSettings } from './seed.ts';
import { closeAllRoomSockets, getOnlineRoomStats, getSignalingArchitectureStatus } from './ws.ts';

function csvCell(val: unknown): string {
  const s = String(val ?? '').replace(/\r?\n/g, ' ');
  return `"${s.replace(/"/g, '""')}"`;
}

function getStorageBytesOnDisk(): number {
  let total = 0;
  function walk(dir: string) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (entry.isFile()) {
        try {
          total += fs.statSync(p).size;
        } catch {
          // ignore race
        }
      }
    }
  }
  walk(STORAGE_ROOT);
  return total;
}

function isWithinDateRange(dateVal: Date | string | null | undefined, fromMs: number | null, toMs: number | null): boolean {
  if (!dateVal) return false;
  const ms = new Date(dateVal).getTime();
  if (fromMs !== null && ms < fromMs) return false;
  if (toMs !== null && ms > toMs) return false;
  return true;
}

function parseDateBounds(req: Request): { fromMs: number | null; toMs: number | null } {
  const fromStr = req.query['from'] ? String(req.query['from']) : '';
  const toStr = req.query['to'] ? String(req.query['to']) : '';
  const fromMs = fromStr && !Number.isNaN(Date.parse(fromStr)) ? Date.parse(fromStr) : null;
  const toMs = toStr && !Number.isNaN(Date.parse(toStr)) ? Date.parse(toStr) + 86_399_999 : null;
  return { fromMs, toMs };
}

async function actorAudit(req: AuthRequest, action: string, targetType: string, targetId?: string, metadata?: Record<string, unknown>) {
  await recordAuditEvent({
    actorUserId: req.authUser?.id ?? null,
    actorEmail: req.authUser?.username || req.authUser?.email || req.authUser?.uid || 'admin',
    action,
    targetType,
    targetId,
    metadata,
  });
}

function sanitizeUserListRow(u: typeof users.$inferSelect) {
  const safe = sanitizeUser(u as unknown as Record<string, unknown>);
  return {
    ...safe,
    platformRole: u.isSuperAdmin ? PLATFORM_ROLES.SUPER_ADMIN : u.platformRole,
    platformPermissions: resolveEffectivePlatformPermissions(u.platformRole, u.platformPermissions, u.isSuperAdmin),
  };
}

export function registerAdminRoutes(app: Express) {
  const guard = [requireAuth, requireNonGuest] as const;

  app.use('/api/admin', requireAuth, requireNonGuest, (req: AuthRequest, res, next) => {
    const u = req.authUser;
    if (!u || !isPlatformAdminRole(u.platformRole, u.isSuperAdmin)) {
      res.status(403).json({ error: 'Platform administrator access required.' });
      return;
    }
    next();
  });

  // 1. OVERVIEW DASHBOARD
  app.get(
    '/api/admin/overview',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.ANALYTICS_VIEW),
    async (req: AuthRequest, res) => {
      try {
        await ensureBaselinePlans();
        const { fromMs, toMs } = parseDateBounds(req);

        const [
          allUsers,
          allOrgs,
          allPlans,
          allSubs,
          allPayments,
          allSessions,
          allAssets,
          allRecordings,
          allAuthSessions,
          allSecurityEvents,
          allAudits,
        ] = await Promise.all([
          db.select().from(users),
          db.select().from(organizations),
          db.select().from(plans),
          db.select().from(subscriptions),
          db.select().from(payments),
          db.select().from(sessions),
          db.select().from(uploadedAssets),
          db.select().from(recordings),
          db.select().from(userSessions),
          db.select().from(securityEvents).orderBy(desc(securityEvents.createdAt)).limit(20),
          db.select().from(auditEvents).orderBy(desc(auditEvents.createdAt)).limit(20),
        ]);

        const nonDeletedUsers = allUsers.filter((u) => u.status !== 'deleted');
        const guestUsers = nonDeletedUsers.filter((u) => u.isGuest);
        const regularUsers = nonDeletedUsers.filter((u) => !u.isGuest);
        const filteredUsers = fromMs || toMs ? regularUsers.filter((u) => isWithinDateRange(u.createdAt, fromMs, toMs)) : regularUsers;
        const filteredOrgs = fromMs || toMs ? allOrgs.filter((o) => isWithinDateRange(o.createdAt, fromMs, toMs)) : allOrgs;
        const filteredSessions = fromMs || toMs ? allSessions.filter((s) => isWithinDateRange(s.startedAt, fromMs, toMs)) : allSessions;
        const filteredPayments = fromMs || toMs ? allPayments.filter((p) => isWithinDateRange(p.createdAt, fromMs, toMs)) : allPayments;

        const planMap = new Map(allPlans.map((p) => [p.id, p]));
        const latestSubByOrg = new Map<string, typeof subscriptions.$inferSelect>();
        for (const sub of [...allSubs].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())) {
          if (!latestSubByOrg.has(sub.organizationId)) {
            latestSubByOrg.set(sub.organizationId, sub);
          }
        }

        let mrrToman = 0;
        let paidOrgCount = 0;
        let trialOrgCount = 0;
        for (const org of allOrgs) {
          if (org.status === 'archived') continue;
          const sub = latestSubByOrg.get(org.id);
          if (!sub) continue;
          if (sub.status === 'trialing') trialOrgCount += 1;
          if (sub.status === 'active') {
            const p = planMap.get(sub.planId);
            const snap = sub.priceSnapshotToman ?? (sub.billingPeriod === 'annual' ? p?.annualToman ?? 0 : p?.monthlyToman ?? 0);
            const monthlyEq = sub.billingPeriod === 'annual' ? Math.round(snap / 12) : snap;
            if (monthlyEq > 0) {
              mrrToman += monthlyEq;
              paidOrgCount += 1;
            }
          }
        }

        const verifiedRevenueToman = filteredPayments
          .filter((p) => p.status === 'verified')
          .reduce((acc, p) => acc + Math.max(0, p.amountToman - (p.refundedToman || 0)), 0);

        const wsStats = getOnlineRoomStats();
        const dbStorageBytes =
          allAssets.reduce((a, b) => a + (b.sizeBytes || 0), 0) +
          allRecordings.reduce((a, b) => a + (b.sizeBytes || 0), 0);
        const diskBytes = getStorageBytesOnDisk();
        const activeAuthSessions = allAuthSessions.filter(
          (s) => !s.revokedAt && new Date(s.expiresAt).getTime() > Date.now(),
        );

        // Daily trend over last 14 days from real DB timestamps
        const dailyBuckets: { date: string; users: number; sessions: number; revenueToman: number }[] = [];
        for (let i = 13; i >= 0; i--) {
          const dayStart = new Date();
          dayStart.setHours(0, 0, 0, 0);
          dayStart.setDate(dayStart.getDate() - i);
          const dayEnd = new Date(dayStart.getTime() + 86_400_000 - 1);
          const isoDate = dayStart.toISOString().slice(0, 10);
          const dayUsers = regularUsers.filter((u) => isWithinDateRange(u.createdAt, dayStart.getTime(), dayEnd.getTime())).length;
          const daySessions = allSessions.filter((s) => isWithinDateRange(s.startedAt, dayStart.getTime(), dayEnd.getTime())).length;
          const dayRev = allPayments
            .filter((p) => p.status === 'verified' && isWithinDateRange(p.createdAt, dayStart.getTime(), dayEnd.getTime()))
            .reduce((acc, p) => acc + Math.max(0, p.amountToman - (p.refundedToman || 0)), 0);
          dailyBuckets.push({ date: isoDate, users: dayUsers, sessions: daySessions, revenueToman: dayRev });
        }

        res.json({
          metrics: {
            totalUsers: regularUsers.length,
            activeUsers: regularUsers.filter((u) => u.status === 'active').length,
            suspendedUsers: regularUsers.filter((u) => u.status === 'suspended').length,
            lockedUsers: regularUsers.filter((u) => u.lockedUntil && new Date(u.lockedUntil).getTime() > Date.now()).length,
            activeGuestSessions: guestUsers.filter((g) => !g.guestExpiresAt || new Date(g.guestExpiresAt).getTime() > Date.now()).length,
            filteredUsersCount: filteredUsers.length,
            totalOrganizations: allOrgs.filter((o) => o.status !== 'archived').length,
            activeOrganizations: allOrgs.filter((o) => o.status === 'active' && !o.emergencyDisabled).length,
            suspendedOrganizations: allOrgs.filter((o) => o.status === 'suspended' || o.emergencyDisabled).length,
            filteredOrganizationsCount: filteredOrgs.length,
            paidOrganizations: paidOrgCount,
            trialOrganizations: trialOrgCount,
            mrrToman,
            verifiedRevenueToman,
            totalLiveEvents: allSessions.filter((s) => s.status === 'active').length,
            filteredSessionsCount: filteredSessions.length,
            activeWsRooms: wsStats.activeRooms,
            activeWsConnections: wsStats.totalConnections,
            activeAuthSessions: activeAuthSessions.length,
            storageBytes: Math.max(dbStorageBytes, diskBytes),
          },
          dailyTrends: dailyBuckets,
          recentSecurityEvents: allSecurityEvents,
          recentAuditEvents: allAudits,
        });
      } catch (error) {
        console.error('Admin overview error:', error);
        res.status(500).json({ error: 'Failed to load overview metrics.' });
      }
    },
  );

  // 2. GLOBAL USER MANAGEMENT
  app.get(
    '/api/admin/users',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.USERS_VIEW),
    async (req: AuthRequest, res) => {
      try {
        const search = String(req.query['search'] || '').trim().toLowerCase();
        const roleFilter = String(req.query['role'] || '').trim();
        const statusFilter = String(req.query['status'] || '').trim();
        const includeGuests = req.query['includeGuests'] === 'true';

        const [allUsers, allMemberships, allOrgs, allSessions] = await Promise.all([
          db.select().from(users).orderBy(desc(users.createdAt)),
          db.select().from(organizationMemberships),
          db.select().from(organizations),
          db.select().from(userSessions),
        ]);

        const orgNameMap = new Map(allOrgs.map((o) => [o.id, o.name]));
        const now = Date.now();

        const enriched = allUsers
          .filter((u) => {
            if (!includeGuests && u.isGuest) return false;
            if (roleFilter && (u.isSuperAdmin ? PLATFORM_ROLES.SUPER_ADMIN : u.platformRole) !== roleFilter) return false;
            if (statusFilter && u.status !== statusFilter) return false;
            if (search) {
              const hay = [u.username, u.displayName, u.firstName, u.lastName, u.email, u.phone]
                .filter(Boolean)
                .join(' ')
                .toLowerCase();
              if (!hay.includes(search)) return false;
            }
            return true;
          })
          .map((u) => {
            const memberships = allMemberships
              .filter((m) => m.userId === u.id && m.status === 'active')
              .map((m) => ({ organizationId: m.organizationId, organizationName: orgNameMap.get(m.organizationId) || '' }));
            const activeSessionsCount = allSessions.filter(
              (s) => s.userId === u.id && !s.revokedAt && new Date(s.expiresAt).getTime() > now,
            ).length;
            return {
              ...sanitizeUserListRow(u),
              organizations: memberships,
              activeSessionsCount,
              isLocked: Boolean(u.lockedUntil && new Date(u.lockedUntil).getTime() > now),
            };
          });

        res.json({ users: enriched });
      } catch (error) {
        console.error('Admin users list error:', error);
        res.status(500).json({ error: 'Failed to load users.' });
      }
    },
  );

  app.post(
    '/api/admin/users',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.USERS_CREATE),
    async (req: AuthRequest, res) => {
      try {
        const settings = await ensurePlatformSettings();
        const username = String(req.body?.username || '').trim().toLowerCase();
        const password = String(req.body?.password || '');
        const displayName = String(req.body?.displayName || username).trim().slice(0, 120);
        const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 160);
        const phone = req.body?.phone ? String(req.body.phone).trim().slice(0, 32) : null;
        const requestedRole = String(req.body?.platformRole || PLATFORM_ROLES.PARTICIPANT);

        if (!username || username.length < 3 || !/^[a-z0-9._-]+$/.test(username)) {
          res.status(400).json({ error: 'نام کاربری معتبر نیست (حداقل ۳ کاراکتر انگلیسی/عدد).' });
          return;
        }
        const strength = evaluatePasswordStrength(password, settings.registration.minPasswordLength, true);
        if (!strength.valid) {
          res.status(400).json({ error: 'رمز عبور باید حداقل ۸ کاراکتر و شامل حروف و عدد باشد.' });
          return;
        }
        if (requestedRole === PLATFORM_ROLES.SUPER_ADMIN && !req.authUser!.isSuperAdmin) {
          res.status(403).json({ error: 'فقط مدیر ارشد فعلی می‌تواند حساب SUPER_ADMIN جدید ایجاد کند.' });
          return;
        }

        const existing = await db.select().from(users);
        if (existing.some((u) => (u.username || '').toLowerCase() === username)) {
          res.status(409).json({ error: 'این نام کاربری قبلاً ثبت شده است.' });
          return;
        }

        const validRoles = new Set<string>(Object.values(PLATFORM_ROLES));
        const finalRole = validRoles.has(requestedRole) ? requestedRole : PLATFORM_ROLES.PARTICIPANT;
        const isSuper = finalRole === PLATFORM_ROLES.SUPER_ADMIN;

        const [created] = await db
          .insert(users)
          .values({
            uid: `local_${crypto.randomUUID()}`,
            username,
            email,
            displayName,
            phone,
            passwordHash: hashPassword(password),
            isSuperAdmin: isSuper,
            platformRole: finalRole,
            platformPermissions: isSuper ? [...ALL_PLATFORM_PERMISSIONS] : [],
            mustChangePassword: Boolean(req.body?.mustChangePassword),
            adminNotes: String(req.body?.adminNotes || '').slice(0, 1000),
            status: 'active',
          })
          .returning();

        await actorAudit(req, 'admin.user_created', 'user', String(created.id), { username, platformRole: finalRole });
        res.status(201).json({ user: sanitizeUserListRow(created) });
      } catch (error) {
        console.error('Admin create user error:', error);
        res.status(500).json({ error: 'Failed to create user.' });
      }
    },
  );

  app.patch(
    '/api/admin/users/:id',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.USERS_UPDATE),
    async (req: AuthRequest, res) => {
      try {
        const userId = Number(req.params['id']);
        const [target] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
        if (!target) {
          res.status(404).json({ error: 'User not found' });
          return;
        }

        if ((target.isSuperAdmin || target.platformRole === PLATFORM_ROLES.SUPER_ADMIN) && !req.authUser!.isSuperAdmin) {
          res.status(403).json({ error: 'Only a Super Admin can modify another Super Admin.' });
          return;
        }

        const patch: Partial<typeof users.$inferInsert> = {};
        if (req.body?.displayName !== undefined) patch.displayName = String(req.body.displayName).trim().slice(0, 120);
        if (req.body?.firstName !== undefined) patch.firstName = req.body.firstName ? String(req.body.firstName).trim().slice(0, 80) : null;
        if (req.body?.lastName !== undefined) patch.lastName = req.body.lastName ? String(req.body.lastName).trim().slice(0, 80) : null;
        if (req.body?.email !== undefined) patch.email = String(req.body.email).trim().toLowerCase().slice(0, 160);
        if (req.body?.phone !== undefined) patch.phone = req.body.phone ? String(req.body.phone).trim().slice(0, 32) : null;
        if (req.body?.adminNotes !== undefined) patch.adminNotes = String(req.body.adminNotes).slice(0, 2000);
        if (req.body?.mustChangePassword !== undefined) patch.mustChangePassword = Boolean(req.body.mustChangePassword);

        if (req.body?.platformRole !== undefined) {
          const nextRole = String(req.body.platformRole);
          const validRoles = new Set<string>(Object.values(PLATFORM_ROLES));
          if (!validRoles.has(nextRole)) {
            res.status(400).json({ error: 'Invalid platform role specified.' });
            return;
          }
          if (
            (nextRole === PLATFORM_ROLES.SUPER_ADMIN || target.isSuperAdmin) &&
            !req.authUser!.isSuperAdmin
          ) {
            res.status(403).json({ error: 'Only a Super Admin can assign or revoke SUPER_ADMIN role.' });
            return;
          }
          if (target.id === req.authUser!.id && nextRole !== PLATFORM_ROLES.SUPER_ADMIN && req.authUser!.isSuperAdmin) {
            res.status(409).json({ error: 'شما نمی‌توانید نقش مدیر ارشد خودتان را لغو کنید.' });
            return;
          }
          patch.platformRole = nextRole;
          patch.isSuperAdmin = nextRole === PLATFORM_ROLES.SUPER_ADMIN;
          if (!Array.isArray(req.body?.platformPermissions)) {
            patch.platformPermissions = nextRole === PLATFORM_ROLES.SUPER_ADMIN ? [...ALL_PLATFORM_PERMISSIONS] : [];
          }
        }

        if (Array.isArray(req.body?.platformPermissions)) {
          if (!req.authUser!.platformPermissions.includes(PLATFORM_PERMISSIONS.ADMIN_MANAGE)) {
            res.status(403).json({ error: 'Requires admin.manage permission to customize granular permissions.' });
            return;
          }
          const valid = new Set<string>(ALL_PLATFORM_PERMISSIONS);
          patch.platformPermissions = req.body.platformPermissions.filter(
            (p: unknown): p is PlatformPermission => typeof p === 'string' && valid.has(p),
          );
        }

        const [updated] = await db.update(users).set(patch).where(eq(users.id, userId)).returning();
        await actorAudit(req, 'admin.user_updated', 'user', String(userId), {
          updatedFields: Object.keys(patch),
          platformRole: updated.platformRole,
        });
        res.json({ user: sanitizeUserListRow(updated) });
      } catch (error) {
        console.error('Admin update user error:', error);
        res.status(500).json({ error: 'Failed to update user.' });
      }
    },
  );

  app.post(
    '/api/admin/users/:id/suspend',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.USERS_SUSPEND),
    async (req: AuthRequest, res) => {
      try {
        const userId = Number(req.params['id']);
        if (userId === req.authUser!.id) {
          res.status(409).json({ error: 'Cannot suspend your own account.' });
          return;
        }
        const [target] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
        if (!target) {
          res.status(404).json({ error: 'User not found' });
          return;
        }
        if (target.isSuperAdmin && !req.authUser!.isSuperAdmin) {
          res.status(403).json({ error: 'Cannot suspend a Super Admin.' });
          return;
        }

        const [updated] = await db.update(users).set({ status: 'suspended' }).where(eq(users.id, userId)).returning();
        await db.update(userSessions).set({ revokedAt: new Date() }).where(eq(userSessions.userId, userId));
        await actorAudit(req, 'admin.user_suspended', 'user', String(userId));
        await recordSecurityEvent({ userId, username: target.username, eventType: 'admin_suspended_user', severity: 'warning', req });
        res.json({ user: sanitizeUserListRow(updated) });
      } catch (error) {
        console.error('Suspend user error:', error);
        res.status(500).json({ error: 'Failed to suspend user.' });
      }
    },
  );

  app.post(
    '/api/admin/users/:id/reactivate',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.USERS_SUSPEND),
    async (req: AuthRequest, res) => {
      try {
        const userId = Number(req.params['id']);
        const [updated] = await db
          .update(users)
          .set({ status: 'active', failedLoginAttempts: 0, lockedUntil: null })
          .where(eq(users.id, userId))
          .returning();
        if (!updated) {
          res.status(404).json({ error: 'User not found' });
          return;
        }
        await actorAudit(req, 'admin.user_reactivated', 'user', String(userId));
        res.json({ user: sanitizeUserListRow(updated) });
      } catch (error) {
        console.error('Reactivate user error:', error);
        res.status(500).json({ error: 'Failed to reactivate user.' });
      }
    },
  );

  app.post(
    '/api/admin/users/:id/force-logout',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.USERS_UPDATE),
    async (req: AuthRequest, res) => {
      try {
        const userId = Number(req.params['id']);
        await db.update(userSessions).set({ revokedAt: new Date() }).where(eq(userSessions.userId, userId));
        await actorAudit(req, 'admin.user_force_logout', 'user', String(userId));
        await recordSecurityEvent({ userId, eventType: 'admin_force_logout', severity: 'warning', req });
        res.json({ ok: true });
      } catch (error) {
        console.error('Force logout error:', error);
        res.status(500).json({ error: 'Failed to revoke user sessions.' });
      }
    },
  );

  app.post(
    '/api/admin/users/:id/require-password-change',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.USERS_UPDATE),
    async (req: AuthRequest, res) => {
      try {
        const userId = Number(req.params['id']);
        const [updated] = await db
          .update(users)
          .set({ mustChangePassword: true })
          .where(eq(users.id, userId))
          .returning();
        if (!updated) {
          res.status(404).json({ error: 'User not found' });
          return;
        }
        await actorAudit(req, 'admin.user_require_password_change', 'user', String(userId));
        res.json({ user: sanitizeUserListRow(updated) });
      } catch (error) {
        console.error('Require password change error:', error);
        res.status(500).json({ error: 'Failed to flag user for password change.' });
      }
    },
  );

  app.post(
    '/api/admin/users/:id/recovery-token',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.USERS_UPDATE),
    async (req: AuthRequest, res) => {
      try {
        const userId = Number(req.params['id']);
        const [target] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
        if (!target || target.isGuest) {
          res.status(404).json({ error: 'Permanent user not found' });
          return;
        }
        const rawToken = `VRC-${generateSessionToken().slice(0, 24)}`;
        const expiresAt = new Date(Date.now() + 2 * 3600 * 1000);
        await db.insert(passwordResetTokens).values({
          userId,
          tokenHash: hashSessionToken(rawToken),
          createdByAdminId: req.authUser!.id,
          expiresAt,
        });
        await actorAudit(req, 'admin.recovery_token_issued', 'user', String(userId));
        await recordSecurityEvent({
          userId,
          username: target.username,
          eventType: 'admin_issued_recovery_token',
          severity: 'warning',
          req,
        });
        res.json({ recoveryToken: rawToken, expiresAt });
      } catch (error) {
        console.error('Recovery token error:', error);
        res.status(500).json({ error: 'Failed to generate recovery token.' });
      }
    },
  );

  app.delete(
    '/api/admin/users/:id',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.USERS_DELETE),
    async (req: AuthRequest, res) => {
      try {
        const userId = Number(req.params['id']);
        if (userId === req.authUser!.id) {
          res.status(409).json({ error: 'Cannot delete your own active account from admin panel.' });
          return;
        }
        const [target] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
        if (!target) {
          res.status(404).json({ error: 'User not found' });
          return;
        }
        if (target.isSuperAdmin) {
          res.status(409).json({ error: 'Super Admin accounts cannot be deleted directly.' });
          return;
        }

        await db
          .update(users)
          .set({
            status: 'deleted',
            username: null,
            email: `deleted_${target.id}@deleted.local`,
            displayName: 'حساب حذف‌شده',
            firstName: null,
            lastName: null,
            phone: null,
            avatarUrl: null,
            passwordHash: null,
            mfaEnabled: false,
            mfaSecret: null,
          })
          .where(eq(users.id, userId));
        await db.update(userSessions).set({ revokedAt: new Date() }).where(eq(userSessions.userId, userId));
        await actorAudit(req, 'admin.user_deleted', 'user', String(userId), { previousUsername: target.username });
        res.json({ ok: true });
      } catch (error) {
        console.error('Admin delete user error:', error);
        res.status(500).json({ error: 'Failed to delete user.' });
      }
    },
  );

  app.post(
    '/api/admin/users/bulk',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.USERS_UPDATE),
    async (req: AuthRequest, res) => {
      try {
        const userIds: number[] = Array.isArray(req.body?.userIds)
          ? req.body.userIds.map(Number).filter((n: number) => Number.isFinite(n) && n !== req.authUser!.id)
          : [];
        const action = String(req.body?.action || '');
        if (userIds.length === 0 || !['suspend', 'reactivate', 'force_logout'].includes(action)) {
          res.status(400).json({ error: 'Invalid bulk user action.' });
          return;
        }
        let affected = 0;
        for (const id of userIds) {
          const [u] = await db.select().from(users).where(eq(users.id, id)).limit(1);
          if (!u || u.isSuperAdmin) continue;
          if (action === 'suspend') {
            await db.update(users).set({ status: 'suspended' }).where(eq(users.id, id));
            await db.update(userSessions).set({ revokedAt: new Date() }).where(eq(userSessions.userId, id));
          } else if (action === 'reactivate') {
            await db.update(users).set({ status: 'active', failedLoginAttempts: 0, lockedUntil: null }).where(eq(users.id, id));
          } else if (action === 'force_logout') {
            await db.update(userSessions).set({ revokedAt: new Date() }).where(eq(userSessions.userId, id));
          }
          affected += 1;
        }
        await actorAudit(req, 'admin.users_bulk_action', 'users', undefined, { action, affected });
        res.json({ affected });
      } catch (error) {
        console.error('Bulk user action error:', error);
        res.status(500).json({ error: 'Bulk action failed.' });
      }
    },
  );

  // 3. ORGANIZATIONS & INSTITUTES
  app.get(
    '/api/admin/organizations',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.ORGANIZATIONS_VIEW),
    async (req: AuthRequest, res) => {
      try {
        await ensureBaselinePlans();
        const search = String(req.query['search'] || '').trim().toLowerCase();
        const [allOrgs, allUsers, allMemberships, allSubs, allPlans, allSessions, allAssets, allRecs] = await Promise.all([
          db.select().from(organizations).orderBy(desc(organizations.createdAt)),
          db.select().from(users),
          db.select().from(organizationMemberships),
          db.select().from(subscriptions),
          db.select().from(plans),
          db.select().from(sessions),
          db.select().from(uploadedAssets),
          db.select().from(recordings),
        ]);

        const userMap = new Map(allUsers.map((u) => [u.id, u]));
        const planMap = new Map(allPlans.map((p) => [p.id, p]));
        const freePlan = allPlans.find((p) => p.slug === 'free') || allPlans[0];

        const rows = allOrgs
          .filter((o) => {
            if (!search) return true;
            const owner = userMap.get(o.ownerUserId);
            const hay = [o.name, o.slug, owner?.displayName, owner?.username, owner?.email]
              .filter(Boolean)
              .join(' ')
              .toLowerCase();
            return hay.includes(search);
          })
          .map((o) => {
            const owner = userMap.get(o.ownerUserId);
            const orgSubs = allSubs
              .filter((s) => s.organizationId === o.id)
              .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
            const latestSub = orgSubs[0] ?? null;
            const plan = latestSub ? planMap.get(latestSub.planId) || freePlan : freePlan;
            const memberCount = allMemberships.filter((m) => m.organizationId === o.id && m.status === 'active').length;
            const orgSessions = allSessions.filter((s) => s.organizationId === o.id);
            const storageBytes =
              allAssets.filter((a) => a.organizationId === o.id).reduce((a, b) => a + (b.sizeBytes || 0), 0) +
              allRecs.filter((r) => r.organizationId === o.id).reduce((a, b) => a + (b.sizeBytes || 0), 0);

            return {
              ...o,
              owner: owner
                ? { id: owner.id, username: owner.username, displayName: owner.displayName, email: owner.email }
                : null,
              memberCount,
              sessionCount: orgSessions.length,
              activeSessionCount: orgSessions.filter((s) => s.status === 'active').length,
              storageBytes,
              subscription: latestSub,
              plan,
            };
          });

        res.json({ organizations: rows });
      } catch (error) {
        console.error('Admin orgs error:', error);
        res.status(500).json({ error: 'Failed to load organizations.' });
      }
    },
  );

  app.post(
    '/api/admin/organizations',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.ORGANIZATIONS_CREATE),
    async (req: AuthRequest, res) => {
      try {
        const name = String(req.body?.name || '').trim().slice(0, 120);
        const ownerUserId = Number(req.body?.ownerUserId || req.authUser!.id);
        const workspaceType = req.body?.workspaceType === 'personal' ? 'personal' : 'institute';
        const description = String(req.body?.description || '').trim().slice(0, 500);
        if (!name) {
          res.status(400).json({ error: 'نام سازمان الزامی است.' });
          return;
        }
        const [owner] = await db.select().from(users).where(eq(users.id, ownerUserId)).limit(1);
        if (!owner || owner.isGuest || owner.status === 'deleted') {
          res.status(404).json({ error: 'مالک انتخاب‌شده یافت نشد.' });
          return;
        }
        const org = await createOrganizationWithDefaults({
          ownerUser: owner,
          name,
          workspaceType,
          description,
        });
        await actorAudit(req, 'admin.org_created', 'organization', org.id, { name, ownerUserId });
        res.status(201).json({ organization: org });
      } catch (error) {
        console.error('Admin create org error:', error);
        res.status(500).json({ error: 'Failed to create organization.' });
      }
    },
  );

  app.patch(
    '/api/admin/organizations/:orgId',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.ORGANIZATIONS_UPDATE),
    async (req: AuthRequest, res) => {
      try {
        const [org] = await db.select().from(organizations).where(eq(organizations.id, req.params['orgId'])).limit(1);
        if (!org) {
          res.status(404).json({ error: 'Organization not found' });
          return;
        }
        const patch: Partial<typeof organizations.$inferInsert> = {};
        if (req.body?.name !== undefined) patch.name = String(req.body.name).trim().slice(0, 120);
        if (req.body?.description !== undefined) patch.description = String(req.body.description).trim().slice(0, 500);
        if (req.body?.adminNotes !== undefined) patch.adminNotes = String(req.body.adminNotes).slice(0, 2000);
        if (['active', 'suspended', 'archived'].includes(req.body?.status)) patch.status = String(req.body.status);
        if (req.body?.emergencyDisabled !== undefined) patch.emergencyDisabled = Boolean(req.body.emergencyDisabled);
        if (req.body?.customLimits && typeof req.body.customLimits === 'object') {
          patch.customLimits = req.body.customLimits as Record<string, unknown>;
        }
        const [updated] = await db.update(organizations).set(patch).where(eq(organizations.id, org.id)).returning();
        await actorAudit(req, 'admin.org_updated', 'organization', org.id, { keys: Object.keys(patch) });
        res.json({ organization: updated });
      } catch (error) {
        console.error('Admin update org error:', error);
        res.status(500).json({ error: 'Failed to update organization.' });
      }
    },
  );

  app.post(
    '/api/admin/organizations/:orgId/toggle-emergency',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.ORGANIZATIONS_SUSPEND),
    async (req: AuthRequest, res) => {
      try {
        const [org] = await db.select().from(organizations).where(eq(organizations.id, req.params['orgId'])).limit(1);
        if (!org) {
          res.status(404).json({ error: 'Organization not found' });
          return;
        }
        const nextEmergency = !org.emergencyDisabled;
        const [updated] = await db
          .update(organizations)
          .set({
            emergencyDisabled: nextEmergency,
            status: nextEmergency ? 'suspended' : 'active',
          })
          .where(eq(organizations.id, org.id))
          .returning();
        await actorAudit(req, nextEmergency ? 'admin.org_suspended' : 'admin.org_reactivated', 'organization', org.id);
        res.json({ organization: updated });
      } catch (error) {
        console.error('Admin emergency toggle error:', error);
        res.status(500).json({ error: 'Unable to update organization status.' });
      }
    },
  );

  app.post(
    '/api/admin/orgs/:orgId/toggle-emergency',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.ORGANIZATIONS_SUSPEND),
    async (req: AuthRequest, res) => {
      try {
        const [org] = await db.select().from(organizations).where(eq(organizations.id, req.params['orgId'])).limit(1);
        if (!org) {
          res.status(404).json({ error: 'Organization not found' });
          return;
        }
        const nextEmergency = !org.emergencyDisabled;
        const [updated] = await db
          .update(organizations)
          .set({ emergencyDisabled: nextEmergency, status: nextEmergency ? 'suspended' : 'active' })
          .where(eq(organizations.id, org.id))
          .returning();
        await actorAudit(req, nextEmergency ? 'admin.org_suspended' : 'admin.org_reactivated', 'organization', org.id);
        res.json({ organization: updated });
      } catch (error) {
        console.error('Emergency toggle error:', error);
        res.status(500).json({ error: 'Unable to update organization status.' });
      }
    },
  );

  app.delete(
    '/api/admin/organizations/:orgId',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.ORGANIZATIONS_UPDATE),
    async (req: AuthRequest, res) => {
      try {
        const [org] = await db.select().from(organizations).where(eq(organizations.id, req.params['orgId'])).limit(1);
        if (!org) {
          res.status(404).json({ error: 'Organization not found' });
          return;
        }
        const orgSessions = await db.select().from(sessions).where(eq(sessions.organizationId, org.id));
        for (const s of orgSessions) {
          if (s.status === 'active') closeAllRoomSockets(s.id);
        }
        const [updated] = await db
          .update(organizations)
          .set({ status: 'archived', emergencyDisabled: true })
          .where(eq(organizations.id, org.id))
          .returning();
        await actorAudit(req, 'admin.org_archived', 'organization', org.id);
        res.json({ organization: updated });
      } catch (error) {
        console.error('Archive org error:', error);
        res.status(500).json({ error: 'Failed to archive organization.' });
      }
    },
  );

  // 4. ROLES & PERMISSIONS
  app.get(
    '/api/admin/roles',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.USERS_VIEW),
    async (_req: AuthRequest, res) => {
      try {
        const [allUsers, orgRoles, allOrgs] = await Promise.all([
          db.select().from(users).orderBy(desc(users.createdAt)),
          db.select().from(roles),
          db.select().from(organizations),
        ]);
        const roleCounts: Record<string, number> = {};
        for (const u of allUsers) {
          if (u.status === 'deleted') continue;
          const r = u.isSuperAdmin ? PLATFORM_ROLES.SUPER_ADMIN : u.platformRole;
          roleCounts[r] = (roleCounts[r] || 0) + 1;
        }
        const orgMap = new Map(allOrgs.map((o) => [o.id, o]));
        const assignableUsers = allUsers
          .filter((u) => !u.isGuest && u.status !== 'deleted')
          .map((u) => ({
            id: u.id,
            username: u.username,
            displayName: u.displayName,
            email: u.email,
            status: u.status,
            isSuperAdmin: u.isSuperAdmin,
            platformRole: u.isSuperAdmin ? PLATFORM_ROLES.SUPER_ADMIN : u.platformRole,
            explicitPermissions: Array.isArray(u.platformPermissions) ? u.platformPermissions : [],
            platformPermissions: resolveEffectivePlatformPermissions(
              u.platformRole,
              u.platformPermissions,
              u.isSuperAdmin,
            ),
          }));

        const organizationRoles = orgRoles.map((r) => {
          const org = r.organizationId ? orgMap.get(r.organizationId) : undefined;
          return {
            ...r,
            organizationName: org?.name || r.organizationId || '-',
            organizationSlug: org?.slug || '',
          };
        });

        res.json({
          platformRoles: PLATFORM_ROLE_DEFINITIONS.map((def) => ({
            ...def,
            userCount: roleCounts[def.key] || 0,
          })),
          allPermissions: ALL_PLATFORM_PERMISSIONS,
          orgCustomRolesCount: orgRoles.filter((r) => !r.isSystem).length,
          users: assignableUsers,
          organizationRoles,
        });
      } catch (error) {
        console.error('Admin roles error:', error);
        res.status(500).json({ error: 'Failed to load role definitions.' });
      }
    },
  );

  app.patch(
    '/api/admin/org-roles/:roleId',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.ORGANIZATIONS_UPDATE),
    async (req: AuthRequest, res) => {
      try {
        const [target] = await db.select().from(roles).where(eq(roles.id, req.params['roleId'])).limit(1);
        if (!target) {
          res.status(404).json({ error: 'Organization role not found' });
          return;
        }
        if (target.key === 'org_owner') {
          res.status(400).json({ error: 'نقش مالک سازمان قابل محدودسازی نیست.' });
          return;
        }
        const patch: Partial<typeof roles.$inferInsert> = {};
        if (!target.isSystem && req.body?.nameFa !== undefined) {
          const nextFa = String(req.body.nameFa).trim().slice(0, 80);
          if (nextFa) patch.nameFa = nextFa;
        }
        if (!target.isSystem && req.body?.nameEn !== undefined) {
          const nextEn = String(req.body.nameEn).trim().slice(0, 80);
          if (nextEn) patch.nameEn = nextEn;
        }
        if (Array.isArray(req.body?.capabilities)) {
          patch.capabilities = req.body.capabilities.map(String).filter(Boolean);
        }
        const [updated] = await db.update(roles).set(patch).where(eq(roles.id, target.id)).returning();
        await actorAudit(req, 'admin.org_role_updated', 'role', updated.id, {
          organizationId: updated.organizationId,
          capabilitiesCount: updated.capabilities?.length || 0,
        });
        res.json({ role: updated });
      } catch (error) {
        console.error('Admin update org role error:', error);
        res.status(500).json({ error: 'Failed to update organization role.' });
      }
    },
  );

  // 5. SUBSCRIPTIONS
  app.get(
    '/api/admin/subscriptions',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.SUBSCRIPTIONS_VIEW),
    async (req: AuthRequest, res) => {
      try {
        await ensureBaselinePlans();
        const statusFilter = String(req.query['status'] || '').trim();
        const [allSubs, allOrgs, allPlans, allHistory] = await Promise.all([
          db.select().from(subscriptions).orderBy(desc(subscriptions.createdAt)),
          db.select().from(organizations),
          db.select().from(plans),
          db.select().from(subscriptionHistory).orderBy(desc(subscriptionHistory.createdAt)).limit(60),
        ]);
        const orgMap = new Map(allOrgs.map((o) => [o.id, o]));
        const planMap = new Map(allPlans.map((p) => [p.id, p]));

        const enriched = allSubs
          .filter((s) => !statusFilter || s.status === statusFilter)
          .map((s) => ({
            ...s,
            organizationName: orgMap.get(s.organizationId)?.name || s.organizationId,
            plan: planMap.get(s.planId) || null,
          }));

        res.json({ subscriptions: enriched, history: allHistory });
      } catch (error) {
        console.error('Admin subscriptions error:', error);
        res.status(500).json({ error: 'Failed to load subscriptions.' });
      }
    },
  );

  app.post(
    '/api/admin/subscriptions/:orgId/assign',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.SUBSCRIPTIONS_MANAGE),
    async (req: AuthRequest, res) => {
      try {
        const orgId = req.params['orgId'];
        const planId = Number(req.body?.planId);
        const billingPeriod = req.body?.billingPeriod === 'annual' ? 'annual' : 'monthly';
        const status = ['active', 'trialing', 'past_due', 'canceled', 'suspended'].includes(req.body?.status)
          ? String(req.body.status)
          : 'active';
        const durationDays = Math.max(1, Number(req.body?.durationDays || (billingPeriod === 'annual' ? 365 : 30)));
        const promoLabel = req.body?.promoLabel ? String(req.body.promoLabel).trim().slice(0, 80) : null;
        const discountToman = Math.max(0, Math.round(Number(req.body?.discountToman || 0)));

        const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId)).limit(1);
        const [plan] = await db.select().from(plans).where(eq(plans.id, planId)).limit(1);
        if (!org || !plan) {
          res.status(404).json({ error: 'Organization or plan not found.' });
          return;
        }

        const basePrice = billingPeriod === 'annual' ? plan.annualToman : plan.monthlyToman;
        const priceSnapshotToman = Math.max(0, basePrice - discountToman);
        const periodEnd = new Date(Date.now() + durationDays * 86_400_000);

        const [created] = await db
          .insert(subscriptions)
          .values({
            organizationId: org.id,
            planId: plan.id,
            billingPeriod,
            status,
            priceSnapshotToman,
            planVersion: plan.version,
            discountToman,
            promoLabel,
            overrideLimits: req.body?.overrideLimits && typeof req.body.overrideLimits === 'object' ? req.body.overrideLimits : {},
            trialEndsAt: status === 'trialing' ? periodEnd : null,
            currentPeriodEnd: periodEnd,
          })
          .returning();

        await db.insert(subscriptionHistory).values({
          subscriptionId: created.id,
          organizationId: org.id,
          actorUserId: req.authUser!.id,
          action: status === 'trialing' ? 'trial_activated' : 'plan_assigned',
          toPlanId: plan.id,
          notes: JSON.stringify({ billingPeriod, priceSnapshotToman, durationDays, promoLabel }),
        });

        await actorAudit(req, 'admin.subscription_assigned', 'subscription', created.id, {
          organizationId: org.id,
          planSlug: plan.slug,
          status,
        });
        res.status(201).json({ subscription: created });
      } catch (error) {
        console.error('Assign subscription error:', error);
        res.status(500).json({ error: 'Failed to assign subscription.' });
      }
    },
  );

  app.patch(
    '/api/admin/subscriptions/:id',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.SUBSCRIPTIONS_MANAGE),
    async (req: AuthRequest, res) => {
      try {
        const subId = req.params['id'];
        const [existing] = await db.select().from(subscriptions).where(eq(subscriptions.id, subId)).limit(1);
        if (!existing) {
          res.status(404).json({ error: 'Subscription not found.' });
          return;
        }
        const patch: Partial<typeof subscriptions.$inferInsert> = {};
        if (['active', 'trialing', 'past_due', 'canceled', 'suspended'].includes(req.body?.status)) {
          patch.status = String(req.body.status);
        }
        if (req.body?.extendDays) {
          const base = existing.currentPeriodEnd ? new Date(existing.currentPeriodEnd).getTime() : Date.now();
          patch.currentPeriodEnd = new Date(Math.max(base, Date.now()) + Number(req.body.extendDays) * 86_400_000);
        }
        if (req.body?.overrideLimits && typeof req.body.overrideLimits === 'object') {
          patch.overrideLimits = req.body.overrideLimits as Record<string, unknown>;
        }
        if (req.body?.promoLabel !== undefined) patch.promoLabel = req.body.promoLabel ? String(req.body.promoLabel) : null;

        const [updated] = await db.update(subscriptions).set(patch).where(eq(subscriptions.id, subId)).returning();
        await db.insert(subscriptionHistory).values({
          subscriptionId: subId,
          organizationId: existing.organizationId,
          actorUserId: req.authUser!.id,
          action: 'subscription_updated',
          fromPlanId: existing.planId,
          toPlanId: updated.planId,
          notes: JSON.stringify(patch),
        });
        await actorAudit(req, 'admin.subscription_updated', 'subscription', subId, { keys: Object.keys(patch) });
        res.json({ subscription: updated });
      } catch (error) {
        console.error('Update subscription error:', error);
        res.status(500).json({ error: 'Failed to update subscription.' });
      }
    },
  );

  // 6. PRICING & PLANS (with immutable price snapshots)
  app.get(
    '/api/admin/plans',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.PRICING_MANAGE),
    async (_req: AuthRequest, res) => {
      try {
        await ensureBaselinePlans();
        const [allPlans, versions] = await Promise.all([
          db.select().from(plans),
          db.select().from(planPriceVersions).orderBy(desc(planPriceVersions.createdAt)),
        ]);
        res.json({
          plans: allPlans.sort((a, b) => a.monthlyToman - b.monthlyToman),
          priceVersions: versions,
        });
      } catch (error) {
        console.error('Admin plans error:', error);
        res.status(500).json({ error: 'Failed to load plans.' });
      }
    },
  );

  app.post(
    '/api/admin/plans',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.PRICING_MANAGE),
    async (req: AuthRequest, res) => {
      try {
        const slug = String(req.body?.slug || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
        const nameFa = String(req.body?.nameFa || '').trim().slice(0, 80);
        const nameEn = String(req.body?.nameEn || nameFa).trim().slice(0, 80);
        if (!slug || !nameFa) {
          res.status(400).json({ error: 'شناسه (slug) و نام فارسی پلن الزامی هستند.' });
          return;
        }
        const existing = await db.select().from(plans).where(eq(plans.slug, slug)).limit(1);
        if (existing.length > 0) {
          res.status(409).json({ error: 'پلنی با این شناسه قبلاً ثبت شده است.' });
          return;
        }

        const monthlyToman = Math.max(0, Math.round(Number(req.body?.monthlyToman || 0)));
        const annualToman = Math.max(0, Math.round(Number(req.body?.annualToman || monthlyToman * 10)));

        const [created] = await db
          .insert(plans)
          .values({
            slug,
            nameFa,
            nameEn,
            targetFa: String(req.body?.targetFa || '').slice(0, 140),
            targetEn: String(req.body?.targetEn || '').slice(0, 140),
            descriptionFa: String(req.body?.descriptionFa || '').slice(0, 400),
            descriptionEn: String(req.body?.descriptionEn || '').slice(0, 400),
            monthlyToman,
            annualToman,
            introMonthlyToman: req.body?.introMonthlyToman != null ? Math.max(0, Number(req.body.introMonthlyToman)) : null,
            promoMonthlyToman: req.body?.promoMonthlyToman != null ? Math.max(0, Number(req.body.promoMonthlyToman)) : null,
            currency: String(req.body?.currency || 'TOMAN').slice(0, 16),
            trialDays: Math.max(0, Number(req.body?.trialDays || 0)),
            maxParticipants: Math.max(2, Number(req.body?.maxParticipants || 50)),
            maxDurationMinutes: Math.max(15, Number(req.body?.maxDurationMinutes || 120)),
            maxConcurrentEvents: Math.max(1, Number(req.body?.maxConcurrentEvents || 2)),
            maxRooms: Math.max(1, Number(req.body?.maxRooms || 3)),
            maxMembers: Math.max(1, Number(req.body?.maxMembers || 10)),
            recordingAllowed: Boolean(req.body?.recordingAllowed),
            storageQuotaMb: Math.max(50, Number(req.body?.storageQuotaMb || 500)),
            aiMonthlyCredits: Math.max(0, Number(req.body?.aiMonthlyCredits || 5)),
            breakoutAllowed: Boolean(req.body?.breakoutAllowed),
            whiteboardProAllowed: req.body?.whiteboardProAllowed !== false,
            apiAllowed: Boolean(req.body?.apiAllowed),
            webhooksAllowed: Boolean(req.body?.webhooksAllowed),
            featureFlags: typeof req.body?.featureFlags === 'object' && req.body.featureFlags ? req.body.featureFlags : {},
            addons: Array.isArray(req.body?.addons) ? req.body.addons.map(String) : [],
            version: 1,
            isActive: req.body?.isActive !== false,
            isArchived: false,
          })
          .returning();

        await db.insert(planPriceVersions).values({
          planId: created.id,
          version: 1,
          monthlyToman: created.monthlyToman,
          annualToman: created.annualToman,
          currency: created.currency,
          changedByUserId: req.authUser!.id,
        });

        await actorAudit(req, 'admin.plan_created', 'plan', String(created.id), { slug, monthlyToman, annualToman });
        res.status(201).json({ plan: created });
      } catch (error) {
        console.error('Create plan error:', error);
        res.status(500).json({ error: 'Failed to create plan.' });
      }
    },
  );

  app.patch(
    '/api/admin/plans/:id',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.PRICING_MANAGE),
    async (req: AuthRequest, res) => {
      try {
        const planId = Number(req.params['id']);
        const [existing] = await db.select().from(plans).where(eq(plans.id, planId)).limit(1);
        if (!existing) {
          res.status(404).json({ error: 'Plan not found' });
          return;
        }

        const nextMonthly =
          req.body?.monthlyToman !== undefined ? Math.max(0, Math.round(Number(req.body.monthlyToman))) : existing.monthlyToman;
        const nextAnnual =
          req.body?.annualToman !== undefined ? Math.max(0, Math.round(Number(req.body.annualToman))) : existing.annualToman;
        const priceChanged = nextMonthly !== existing.monthlyToman || nextAnnual !== existing.annualToman;
        const nextVersion = priceChanged ? existing.version + 1 : existing.version;

        const patch: Partial<typeof plans.$inferInsert> = {
          monthlyToman: nextMonthly,
          annualToman: nextAnnual,
          version: nextVersion,
        };
        if (req.body?.nameFa !== undefined) patch.nameFa = String(req.body.nameFa).trim().slice(0, 80);
        if (req.body?.nameEn !== undefined) patch.nameEn = String(req.body.nameEn).trim().slice(0, 80);
        if (req.body?.descriptionFa !== undefined) patch.descriptionFa = String(req.body.descriptionFa).slice(0, 400);
        if (req.body?.descriptionEn !== undefined) patch.descriptionEn = String(req.body.descriptionEn).slice(0, 400);
        if (req.body?.introMonthlyToman !== undefined) {
          patch.introMonthlyToman = req.body.introMonthlyToman === null ? null : Math.max(0, Number(req.body.introMonthlyToman));
        }
        if (req.body?.promoMonthlyToman !== undefined) {
          patch.promoMonthlyToman = req.body.promoMonthlyToman === null ? null : Math.max(0, Number(req.body.promoMonthlyToman));
        }
        if (req.body?.trialDays !== undefined) patch.trialDays = Math.max(0, Number(req.body.trialDays));
        if (req.body?.maxParticipants !== undefined) patch.maxParticipants = Math.max(2, Number(req.body.maxParticipants));
        if (req.body?.maxDurationMinutes !== undefined) patch.maxDurationMinutes = Math.max(15, Number(req.body.maxDurationMinutes));
        if (req.body?.maxConcurrentEvents !== undefined) patch.maxConcurrentEvents = Math.max(1, Number(req.body.maxConcurrentEvents));
        if (req.body?.maxRooms !== undefined) patch.maxRooms = Math.max(1, Number(req.body.maxRooms));
        if (req.body?.maxMembers !== undefined) patch.maxMembers = Math.max(1, Number(req.body.maxMembers));
        if (req.body?.storageQuotaMb !== undefined) patch.storageQuotaMb = Math.max(50, Number(req.body.storageQuotaMb));
        if (req.body?.aiMonthlyCredits !== undefined) patch.aiMonthlyCredits = Math.max(0, Number(req.body.aiMonthlyCredits));
        if (req.body?.recordingAllowed !== undefined) patch.recordingAllowed = Boolean(req.body.recordingAllowed);
        if (req.body?.breakoutAllowed !== undefined) patch.breakoutAllowed = Boolean(req.body.breakoutAllowed);
        if (req.body?.apiAllowed !== undefined) patch.apiAllowed = Boolean(req.body.apiAllowed);
        if (req.body?.webhooksAllowed !== undefined) patch.webhooksAllowed = Boolean(req.body.webhooksAllowed);
        if (req.body?.isActive !== undefined) patch.isActive = Boolean(req.body.isActive);
        if (req.body?.isArchived !== undefined) {
          patch.isArchived = Boolean(req.body.isArchived);
          if (patch.isArchived) patch.isActive = false;
        }
        if (Array.isArray(req.body?.addons)) patch.addons = req.body.addons.map(String);

        const [updated] = await db.update(plans).set(patch).where(eq(plans.id, planId)).returning();

        if (priceChanged) {
          await db.insert(planPriceVersions).values({
            planId: updated.id,
            version: nextVersion,
            monthlyToman: updated.monthlyToman,
            annualToman: updated.annualToman,
            currency: updated.currency,
            changedByUserId: req.authUser!.id,
          });
        }

        await actorAudit(req, 'admin.plan_updated', 'plan', String(planId), { priceChanged, version: nextVersion });
        res.json({ plan: updated });
      } catch (error) {
        console.error('Update plan error:', error);
        res.status(500).json({ error: 'Failed to update plan.' });
      }
    },
  );

  // 7. PAYMENTS & TRANSACTIONS
  app.get(
    '/api/admin/payments',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.PAYMENTS_VIEW),
    async (req: AuthRequest, res) => {
      try {
        const statusFilter = String(req.query['status'] || '').trim();
        const search = String(req.query['search'] || '').trim().toLowerCase();
        const [allPayments, allOrgs, allPlans, settings] = await Promise.all([
          db.select().from(payments).orderBy(desc(payments.createdAt)),
          db.select().from(organizations),
          db.select().from(plans),
          ensurePlatformSettings(),
        ]);
        const orgMap = new Map(allOrgs.map((o) => [o.id, o]));
        const planMap = new Map(allPlans.map((p) => [p.id, p]));

        const rows = allPayments
          .filter((p) => (!statusFilter || p.status === statusFilter))
          .filter((p) => {
            if (!search) return true;
            const orgName = orgMap.get(p.organizationId)?.name || '';
            return (
              p.referenceCode.toLowerCase().includes(search) ||
              (p.invoiceNumber || '').toLowerCase().includes(search) ||
              orgName.toLowerCase().includes(search)
            );
          })
          .map((p) => ({
            ...p,
            organizationName: orgMap.get(p.organizationId)?.name || p.organizationId,
            planNameFa: planMap.get(p.planId)?.nameFa || String(p.planId),
          }));

        res.json({
          payments: rows,
          refundsSupported: settings.paymentGateways.refundsSupported,
          gateway: settings.paymentGateways,
        });
      } catch (error) {
        console.error('Admin payments error:', error);
        res.status(500).json({ error: 'Failed to load payments.' });
      }
    },
  );

  app.post(
    '/api/admin/payments/:id/refund',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.PAYMENTS_REFUND),
    async (req: AuthRequest, res) => {
      try {
        const settings = await ensurePlatformSettings();
        if (!settings.paymentGateways.refundsSupported) {
          res.status(501).json({ error: 'بازپرداخت توسط درگاه فعلی پشتیبانی نمی‌شود.' });
          return;
        }
        const [payment] = await db.select().from(payments).where(eq(payments.id, req.params['id'])).limit(1);
        if (!payment) {
          res.status(404).json({ error: 'Payment not found' });
          return;
        }
        if (payment.status !== 'verified') {
          res.status(409).json({ error: 'فقط تراکنش‌های تاییدشده قابل بازپرداخت هستند.' });
          return;
        }
        const refundAmount = Math.min(
          payment.amountToman,
          Math.max(1, Math.round(Number(req.body?.amountToman || payment.amountToman))),
        );
        const reason = String(req.body?.reason || 'بازپرداخت ثبت‌شده توسط مدیر پلتفرم').trim().slice(0, 300);

        const [updated] = await db
          .update(payments)
          .set({
            status: 'refunded',
            refundedToman: refundAmount,
            refundReason: reason,
            refundedAt: new Date(),
          })
          .where(eq(payments.id, payment.id))
          .returning();

        await actorAudit(req, 'admin.payment_refunded', 'payment', payment.id, { refundAmount, reason });
        res.json({ payment: updated });
      } catch (error) {
        console.error('Refund payment error:', error);
        res.status(500).json({ error: 'Refund action failed.' });
      }
    },
  );

  app.get(
    '/api/admin/payments/export',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.PAYMENTS_VIEW),
    async (_req: AuthRequest, res) => {
      try {
        const [allPayments, allOrgs] = await Promise.all([
          db.select().from(payments).orderBy(desc(payments.createdAt)),
          db.select().from(organizations),
        ]);
        const orgMap = new Map(allOrgs.map((o) => [o.id, o.name]));
        const lines = [
          'id,referenceCode,invoiceNumber,organization,planId,billingPeriod,amountToman,discountToman,status,provider,createdAt',
          ...allPayments.map((p) =>
            [
              csvCell(p.id),
              csvCell(p.referenceCode),
              csvCell(p.invoiceNumber || ''),
              csvCell(orgMap.get(p.organizationId) || p.organizationId),
              csvCell(p.planId),
              csvCell(p.billingPeriod),
              csvCell(p.amountToman),
              csvCell(p.discountToman || 0),
              csvCell(p.status),
              csvCell(p.provider),
              csvCell(new Date(p.createdAt).toISOString()),
            ].join(','),
          ),
        ];
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="vornroom-payments.csv"');
        res.send('\uFEFF' + lines.join('\n'));
      } catch (error) {
        console.error('Export payments error:', error);
        res.status(500).json({ error: 'Export failed.' });
      }
    },
  );

  // 8. COUPONS & DISCOUNTS
  app.get(
    '/api/admin/coupons',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.PRICING_MANAGE),
    async (_req: AuthRequest, res) => {
      try {
        const [coupons, redemptions] = await Promise.all([
          db.select().from(platformCoupons).orderBy(desc(platformCoupons.createdAt)),
          db.select().from(platformCouponRedemptions).orderBy(desc(platformCouponRedemptions.createdAt)).limit(50),
        ]);
        res.json({ coupons, redemptions });
      } catch (error) {
        console.error('Admin coupons error:', error);
        res.status(500).json({ error: 'Failed to load coupons.' });
      }
    },
  );

  app.post(
    '/api/admin/coupons',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.PRICING_MANAGE),
    async (req: AuthRequest, res) => {
      try {
        const code = String(req.body?.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
        if (!code || code.length < 3) {
          res.status(400).json({ error: 'کد تخفیف باید حداقل ۳ کاراکتر انگلیسی/عدد باشد.' });
          return;
        }
        const existing = await db.select().from(platformCoupons).where(eq(platformCoupons.code, code)).limit(1);
        if (existing.length > 0) {
          res.status(409).json({ error: 'این کد تخفیف قبلاً ثبت شده است.' });
          return;
        }
        const discountType = req.body?.discountType === 'fixed' ? 'fixed' : 'percent';
        const discountValue =
          discountType === 'percent'
            ? Math.min(100, Math.max(1, Math.round(Number(req.body?.discountValue || 10))))
            : Math.max(1000, Math.round(Number(req.body?.discountValue || 50000)));

        const [created] = await db
          .insert(platformCoupons)
          .values({
            code,
            discountType,
            discountValue,
            allowedPlanSlugs: Array.isArray(req.body?.allowedPlanSlugs)
              ? req.body.allowedPlanSlugs.map(String)
              : [],
            maxUses: Math.max(1, Number(req.body?.maxUses ?? req.body?.maxRedemptions ?? 100)),
            perOrgLimit: Math.max(1, Number(req.body?.perOrgLimit || 1)),
            perUserLimit: Math.max(1, Number(req.body?.perUserLimit || 1)),
            startsAt: req.body?.startsAt ? new Date(String(req.body.startsAt)) : null,
            expiresAt: req.body?.expiresAt ? new Date(String(req.body.expiresAt)) : null,
            active: req.body?.active !== undefined ? Boolean(req.body.active) : req.body?.isActive !== false,
          })
          .returning();

        await actorAudit(req, 'admin.coupon_created', 'coupon', created.id, { code, discountType, discountValue });
        res.status(201).json({ coupon: created });
      } catch (error) {
        console.error('Create coupon error:', error);
        res.status(500).json({ error: 'Failed to create coupon.' });
      }
    },
  );

  app.patch(
    '/api/admin/coupons/:id',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.PRICING_MANAGE),
    async (req: AuthRequest, res) => {
      try {
        const patch: Partial<typeof platformCoupons.$inferInsert> = {};
        if (req.body?.active !== undefined) patch.active = Boolean(req.body.active);
        else if (req.body?.isActive !== undefined) patch.active = Boolean(req.body.isActive);
        if (req.body?.maxUses !== undefined) patch.maxUses = Math.max(1, Number(req.body.maxUses));
        else if (req.body?.maxRedemptions !== undefined) patch.maxUses = Math.max(1, Number(req.body.maxRedemptions));
        const [updated] = await db
          .update(platformCoupons)
          .set(patch)
          .where(eq(platformCoupons.id, req.params['id']))
          .returning();
        if (!updated) {
          res.status(404).json({ error: 'Coupon not found' });
          return;
        }
        await actorAudit(req, 'admin.coupon_updated', 'coupon', updated.id, patch as Record<string, unknown>);
        res.json({ coupon: updated });
      } catch (error) {
        console.error('Update coupon error:', error);
        res.status(500).json({ error: 'Failed to update coupon.' });
      }
    },
  );

  app.delete(
    '/api/admin/coupons/:id',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.PRICING_MANAGE),
    async (req: AuthRequest, res) => {
      try {
        await db.delete(platformCoupons).where(eq(platformCoupons.id, req.params['id']));
        await actorAudit(req, 'admin.coupon_deleted', 'coupon', req.params['id']);
        res.json({ ok: true });
      } catch (error) {
        console.error('Delete coupon error:', error);
        res.status(500).json({ error: 'Failed to delete coupon.' });
      }
    },
  );

  // 9. LIVE EVENTS (Classrooms, Webinars, Meetings)
  app.get(
    '/api/admin/events',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.MEETINGS_MANAGE),
    async (req: AuthRequest, res) => {
      try {
        const statusFilter = String(req.query['status'] || '').trim();
        const templateFilter = String(req.query['template'] || '').trim();
        const search = String(req.query['search'] || '').trim().toLowerCase();

        const [allSessions, allOrgs, allUsers] = await Promise.all([
          db.select().from(sessions).orderBy(desc(sessions.startedAt)),
          db.select().from(organizations),
          db.select().from(users),
        ]);
        const orgMap = new Map(allOrgs.map((o) => [o.id, o]));
        const userMap = new Map(allUsers.map((u) => [u.id, u]));
        const wsStats = getOnlineRoomStats();

        const rows = allSessions
          .filter((s) => (!statusFilter || s.status === statusFilter))
          .filter((s) => (!templateFilter || s.template === templateFilter))
          .filter((s) => {
            if (!search) return true;
            const orgName = orgMap.get(s.organizationId)?.name || '';
            const hostName = userMap.get(s.hostUserId)?.displayName || '';
            return `${s.title} ${orgName} ${hostName}`.toLowerCase().includes(search);
          })
          .map((s) => ({
            id: s.id,
            title: s.title,
            template: s.template,
            status: s.status,
            joinPolicy: s.joinPolicy,
            maxParticipants: s.maxParticipants,
            publicRegistrationEnabled: s.publicRegistrationEnabled,
            startedAt: s.startedAt,
            endedAt: s.endedAt,
            organizationId: s.organizationId,
            organizationName: orgMap.get(s.organizationId)?.name || s.organizationId,
            hostDisplayName: userMap.get(s.hostUserId)?.displayName || '',
            liveParticipants: wsStats.bySession[s.id] || 0,
          }));

        res.json({ events: rows, totalOnlineSockets: wsStats.totalConnections });
      } catch (error) {
        console.error('Admin events error:', error);
        res.status(500).json({ error: 'Failed to load events.' });
      }
    },
  );

  app.post(
    '/api/admin/events/:id/terminate',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.MEETINGS_MANAGE),
    async (req: AuthRequest, res) => {
      try {
        const sessionId = req.params['id'];
        const reason = String(req.body?.reason || 'توقف اضطراری توسط مدیر پلتفرم').slice(0, 300);
        const [updated] = await db
          .update(sessions)
          .set({ status: 'closed', endedAt: new Date() })
          .where(eq(sessions.id, sessionId))
          .returning();
        if (!updated) {
          res.status(404).json({ error: 'Session not found' });
          return;
        }
        closeAllRoomSockets(sessionId);
        await actorAudit(req, 'admin.event_terminated', 'session', sessionId, { reason });
        res.json({ session: updated });
      } catch (error) {
        console.error('Terminate event error:', error);
        res.status(500).json({ error: 'Failed to terminate session.' });
      }
    },
  );

  // 10. PLATFORM ANALYTICS
  app.get(
    '/api/admin/analytics',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.ANALYTICS_VIEW),
    async (req: AuthRequest, res) => {
      try {
        const days = Math.min(90, Math.max(7, Number(req.query['days'] || 30)));
        const [allUsers, allOrgs, allSessions, allPayments, allPlans, allSubs] = await Promise.all([
          db.select().from(users),
          db.select().from(organizations),
          db.select().from(sessions),
          db.select().from(payments),
          db.select().from(plans),
          db.select().from(subscriptions),
        ]);

        const now = Date.now();
        const permanentUsers = allUsers.filter((u) => !u.isGuest && u.status !== 'deleted');
        const dau = permanentUsers.filter((u) => u.lastLoginAt && now - new Date(u.lastLoginAt).getTime() <= 86_400_000).length;
        const wau = permanentUsers.filter((u) => u.lastLoginAt && now - new Date(u.lastLoginAt).getTime() <= 7 * 86_400_000).length;
        const mau = permanentUsers.filter((u) => u.lastLoginAt && now - new Date(u.lastLoginAt).getTime() <= 30 * 86_400_000).length;

        const templateBreakdown = ['class', 'webinar', 'meeting', 'hybrid'].map((tpl) => ({
          template: tpl,
          count: allSessions.filter((s) => s.template === tpl).length,
        }));

        const planDistribution = allPlans.map((p) => {
          const count = allSubs.filter((s) => s.planId === p.id && (s.status === 'active' || s.status === 'trialing')).length;
          return { slug: p.slug, nameFa: p.nameFa, nameEn: p.nameEn, activeSubscriptions: count };
        });

        const series: { date: string; newUsers: number; newOrgs: number; events: number; revenueToman: number }[] = [];
        for (let i = days - 1; i >= 0; i--) {
          const d0 = new Date();
          d0.setHours(0, 0, 0, 0);
          d0.setDate(d0.getDate() - i);
          const start = d0.getTime();
          const end = start + 86_400_000 - 1;
          series.push({
            date: d0.toISOString().slice(0, 10),
            newUsers: permanentUsers.filter((u) => isWithinDateRange(u.createdAt, start, end)).length,
            newOrgs: allOrgs.filter((o) => isWithinDateRange(o.createdAt, start, end)).length,
            events: allSessions.filter((s) => isWithinDateRange(s.startedAt, start, end)).length,
            revenueToman: allPayments
              .filter((p) => p.status === 'verified' && isWithinDateRange(p.createdAt, start, end))
              .reduce((acc, p) => acc + Math.max(0, p.amountToman - (p.refundedToman || 0)), 0),
          });
        }

        const totalOrgs = allOrgs.filter((o) => o.status !== 'archived').length;
        const paidSubs = allSubs.filter((s) => s.status === 'active' && (s.priceSnapshotToman ?? 0) > 0).length;
        const canceledSubs = allSubs.filter((s) => s.status === 'canceled').length;

        res.json({
          engagement: {
            dau,
            wau,
            mau,
            conversionRatePercent: totalOrgs > 0 ? Math.round((paidSubs / totalOrgs) * 1000) / 10 : 0,
            churnRatePercent: paidSubs + canceledSubs > 0 ? Math.round((canceledSubs / (paidSubs + canceledSubs)) * 1000) / 10 : 0,
          },
          templateBreakdown,
          planDistribution,
          series,
        });
      } catch (error) {
        console.error('Admin analytics error:', error);
        res.status(500).json({ error: 'Failed to load analytics.' });
      }
    },
  );

  // 11. ANNOUNCEMENTS
  app.get(
    '/api/admin/announcements',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.SETTINGS_MANAGE),
    async (_req: AuthRequest, res) => {
      try {
        const list = await db.select().from(announcements).orderBy(desc(announcements.createdAt));
        res.json({ announcements: list });
      } catch (error) {
        console.error('Admin announcements error:', error);
        res.status(500).json({ error: 'Failed to load announcements.' });
      }
    },
  );

  app.post(
    '/api/admin/announcements',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.SETTINGS_MANAGE),
    async (req: AuthRequest, res) => {
      try {
        const titleFa = String(req.body?.titleFa || req.body?.title || '').trim().slice(0, 140);
        const titleEn = String(req.body?.titleEn || titleFa).trim().slice(0, 140);
        const bodyFa = String(req.body?.bodyFa || req.body?.message || '').trim().slice(0, 1000);
        const bodyEn = String(req.body?.bodyEn || bodyFa).trim().slice(0, 1000);
        if (!titleFa || !bodyFa) {
          res.status(400).json({ error: 'عنوان و متن اطلاعیه الزامی هستند.' });
          return;
        }
        const audRaw = String(req.body?.audience || req.body?.targetAudience || 'all');
        const audience = ['all', 'organizations', 'plans', 'admins'].includes(audRaw) ? audRaw : 'all';
        const [created] = await db
          .insert(announcements)
          .values({
            titleFa,
            titleEn,
            bodyFa,
            bodyEn,
            audience,
            targetPlanSlugs: req.body?.targetPlanSlug
              ? [String(req.body.targetPlanSlug)]
              : Array.isArray(req.body?.targetPlanSlugs)
                ? req.body.targetPlanSlugs.map(String)
                : [],
            status: ['draft', 'scheduled', 'published', 'archived'].includes(req.body?.status)
              ? String(req.body.status)
              : 'published',
            scheduledAt: req.body?.scheduledAt
              ? new Date(String(req.body.scheduledAt))
              : req.body?.startsAt
                ? new Date(String(req.body.startsAt))
                : null,
            expiresAt: req.body?.expiresAt ? new Date(String(req.body.expiresAt)) : null,
            createdByUserId: req.authUser!.id,
          })
          .returning();
        await actorAudit(req, 'admin.announcement_created', 'announcement', created.id, { titleFa, status: created.status });
        res.status(201).json({ announcement: created });
      } catch (error) {
        console.error('Create announcement error:', error);
        res.status(500).json({ error: 'Failed to create announcement.' });
      }
    },
  );

  app.patch(
    '/api/admin/announcements/:id',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.SETTINGS_MANAGE),
    async (req: AuthRequest, res) => {
      try {
        const patch: Partial<typeof announcements.$inferInsert> = {};
        if (req.body?.titleFa !== undefined || req.body?.title !== undefined) {
          patch.titleFa = String(req.body.titleFa ?? req.body.title).trim().slice(0, 140);
        }
        if (req.body?.titleEn !== undefined) patch.titleEn = String(req.body.titleEn).trim().slice(0, 140);
        if (req.body?.bodyFa !== undefined || req.body?.message !== undefined) {
          patch.bodyFa = String(req.body.bodyFa ?? req.body.message).trim().slice(0, 1000);
        }
        if (req.body?.bodyEn !== undefined) patch.bodyEn = String(req.body.bodyEn).trim().slice(0, 1000);
        if (['draft', 'scheduled', 'published', 'archived'].includes(req.body?.status)) patch.status = String(req.body.status);
        if (['all', 'organizations', 'plans', 'admins'].includes(req.body?.audience)) patch.audience = String(req.body.audience);

        const [updated] = await db
          .update(announcements)
          .set(patch)
          .where(eq(announcements.id, req.params['id']))
          .returning();
        if (!updated) {
          res.status(404).json({ error: 'Announcement not found' });
          return;
        }
        await actorAudit(req, 'admin.announcement_updated', 'announcement', updated.id);
        res.json({ announcement: updated });
      } catch (error) {
        console.error('Update announcement error:', error);
        res.status(500).json({ error: 'Failed to update announcement.' });
      }
    },
  );

  app.delete(
    '/api/admin/announcements/:id',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.SETTINGS_MANAGE),
    async (req: AuthRequest, res) => {
      try {
        await db.delete(announcements).where(eq(announcements.id, req.params['id']));
        await actorAudit(req, 'admin.announcement_deleted', 'announcement', req.params['id']);
        res.json({ ok: true });
      } catch (error) {
        console.error('Delete announcement error:', error);
        res.status(500).json({ error: 'Failed to delete announcement.' });
      }
    },
  );

  // 12. SUPPORT & INCIDENTS
  app.get(
    '/api/admin/support',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.USERS_VIEW),
    async (req: AuthRequest, res) => {
      try {
        const statusFilter = String(req.query['status'] || '').trim();
        const [tickets, inquiries] = await Promise.all([
          db.select().from(supportRecords).orderBy(desc(supportRecords.createdAt)),
          db.select().from(contactInquiries).orderBy(desc(contactInquiries.createdAt)).limit(40),
        ]);
        res.json({
          tickets: statusFilter ? tickets.filter((t) => t.status === statusFilter) : tickets,
          contactInquiries: inquiries,
        });
      } catch (error) {
        console.error('Admin support error:', error);
        res.status(500).json({ error: 'Failed to load support records.' });
      }
    },
  );

  app.post(
    '/api/admin/support',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.USERS_VIEW),
    async (req: AuthRequest, res) => {
      try {
        const subject = String(req.body?.subject || '').trim().slice(0, 160);
        const description = String(req.body?.description || '').trim().slice(0, 2000);
        if (!subject || !description) {
          res.status(400).json({ error: 'موضوع و شرح تیکت الزامی هستند.' });
          return;
        }
        const [created] = await db
          .insert(supportRecords)
          .values({
            subject,
            description,
            category: String(req.body?.category || 'incident').slice(0, 60),
            priority: ['low', 'medium', 'high', 'critical'].includes(req.body?.priority)
              ? String(req.body.priority)
              : 'medium',
            status: 'open',
            assignedAdminId: req.authUser!.id,
            organizationId: req.body?.organizationId ? String(req.body.organizationId) : null,
            userId: req.body?.userId ? Number(req.body.userId) : null,
          })
          .returning();
        await actorAudit(req, 'admin.support_created', 'support_record', created.id, { subject });
        res.status(201).json({ ticket: created });
      } catch (error) {
        console.error('Admin create support error:', error);
        res.status(500).json({ error: 'Failed to create support record.' });
      }
    },
  );

  app.patch(
    '/api/admin/support/:id',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.USERS_VIEW),
    async (req: AuthRequest, res) => {
      try {
        const patch: Partial<typeof supportRecords.$inferInsert> = { updatedAt: new Date() };
        if (['open', 'in_progress', 'resolved', 'closed'].includes(req.body?.status)) {
          patch.status = String(req.body.status);
        }
        if (['low', 'medium', 'high', 'critical'].includes(req.body?.priority)) patch.priority = String(req.body.priority);
        if (req.body?.internalNotes !== undefined) patch.internalNotes = String(req.body.internalNotes).slice(0, 2000);
        if (req.body?.resolutionNotes !== undefined) patch.resolutionNotes = String(req.body.resolutionNotes).slice(0, 2000);
        if (req.body?.assignedAdminId !== undefined) patch.assignedAdminId = req.body.assignedAdminId ? Number(req.body.assignedAdminId) : null;

        const [updated] = await db
          .update(supportRecords)
          .set(patch)
          .where(eq(supportRecords.id, req.params['id']))
          .returning();
        if (!updated) {
          res.status(404).json({ error: 'Ticket not found' });
          return;
        }
        await actorAudit(req, 'admin.support_updated', 'support_record', updated.id, { status: updated.status });
        res.json({ ticket: updated });
      } catch (error) {
        console.error('Admin update support error:', error);
        res.status(500).json({ error: 'Failed to update support record.' });
      }
    },
  );

  // 13. AUDIT LOGS
  app.get(
    '/api/admin/audit-logs',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.SECURITY_AUDIT),
    async (req: AuthRequest, res) => {
      try {
        const search = String(req.query['search'] || '').trim().toLowerCase();
        const actionFilter = String(req.query['action'] || '').trim().toLowerCase();
        const events = await db.select().from(auditEvents).orderBy(desc(auditEvents.createdAt)).limit(300);

        const filtered = events.filter((e) => {
          if (actionFilter && !e.action.toLowerCase().includes(actionFilter)) return false;
          if (search) {
            const hay = `${e.action} ${e.actorEmail || ''} ${e.targetType} ${e.targetId || ''}`.toLowerCase();
            if (!hay.includes(search)) return false;
          }
          return true;
        });
        res.json({ events: filtered });
      } catch (error) {
        console.error('Admin audit logs error:', error);
        res.status(500).json({ error: 'Failed to load audit logs.' });
      }
    },
  );

  app.get(
    '/api/admin/audit-logs/export',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.SECURITY_AUDIT),
    async (_req: AuthRequest, res) => {
      try {
        const events = await db.select().from(auditEvents).orderBy(desc(auditEvents.createdAt)).limit(1000);
        const lines = [
          'id,action,actorEmail,targetType,targetId,organizationId,createdAt',
          ...events.map((e) =>
            [
              csvCell(e.id),
              csvCell(e.action),
              csvCell(e.actorEmail || ''),
              csvCell(e.targetType),
              csvCell(e.targetId || ''),
              csvCell(e.organizationId || ''),
              csvCell(new Date(e.createdAt).toISOString()),
            ].join(','),
          ),
        ];
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="vornroom-audit-logs.csv"');
        res.send('\uFEFF' + lines.join('\n'));
      } catch (error) {
        console.error('Export audit logs error:', error);
        res.status(500).json({ error: 'Export failed.' });
      }
    },
  );

  // 14. SECURITY & SESSIONS
  app.get(
    '/api/admin/security',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.SECURITY_AUDIT),
    async (_req: AuthRequest, res) => {
      try {
        const now = Date.now();
        const [allSessions, allUsers, secEvents] = await Promise.all([
          db.select().from(userSessions).orderBy(desc(userSessions.lastActiveAt)).limit(200),
          db.select().from(users),
          db.select().from(securityEvents).orderBy(desc(securityEvents.createdAt)).limit(150),
        ]);
        const userMap = new Map(allUsers.map((u) => [u.id, u]));

        const activeSessions = allSessions
          .filter((s) => !s.revokedAt && new Date(s.expiresAt).getTime() > now)
          .map((s) => {
            const u = userMap.get(s.userId);
            return {
              id: s.id,
              userId: s.userId,
              username: u?.username || u?.uid || String(s.userId),
              displayName: u?.displayName || '',
              platformRole: u?.platformRole || '',
              isGuest: s.isGuest,
              ipAddress: s.ipAddress,
              userAgent: s.userAgent,
              lastActiveAt: s.lastActiveAt,
              expiresAt: s.expiresAt,
            };
          });

        const lockedAccounts = allUsers
          .filter((u) => u.lockedUntil && new Date(u.lockedUntil).getTime() > now)
          .map((u) => sanitizeUserListRow(u));

        res.json({ activeSessions, lockedAccounts, securityEvents: secEvents });
      } catch (error) {
        console.error('Admin security error:', error);
        res.status(500).json({ error: 'Failed to load security overview.' });
      }
    },
  );

  app.post(
    '/api/admin/security/sessions/:sessionId/revoke',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.SECURITY_AUDIT),
    async (req: AuthRequest, res) => {
      try {
        await db
          .update(userSessions)
          .set({ revokedAt: new Date() })
          .where(eq(userSessions.id, req.params['sessionId']));
        await actorAudit(req, 'admin.session_revoked', 'user_session', req.params['sessionId']);
        res.json({ ok: true });
      } catch (error) {
        console.error('Revoke session error:', error);
        res.status(500).json({ error: 'Failed to revoke session.' });
      }
    },
  );

  app.post(
    '/api/admin/security/users/:id/unlock',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.SECURITY_AUDIT),
    async (req: AuthRequest, res) => {
      try {
        const userId = Number(req.params['id']);
        const [updated] = await db
          .update(users)
          .set({ failedLoginAttempts: 0, lockedUntil: null })
          .where(eq(users.id, userId))
          .returning();
        if (!updated) {
          res.status(404).json({ error: 'User not found' });
          return;
        }
        await actorAudit(req, 'admin.user_unlocked', 'user', String(userId));
        res.json({ user: sanitizeUserListRow(updated) });
      } catch (error) {
        console.error('Unlock user error:', error);
        res.status(500).json({ error: 'Failed to unlock user.' });
      }
    },
  );

  // 15. PLATFORM SETTINGS & FEATURE FLAGS
  app.get(
    '/api/admin/settings',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.SETTINGS_MANAGE),
    async (_req: AuthRequest, res) => {
      try {
        const settings = await ensurePlatformSettings();
        res.json({ settings });
      } catch (error) {
        console.error('Admin get settings error:', error);
        res.status(500).json({ error: 'Failed to load platform settings.' });
      }
    },
  );

  app.patch(
    '/api/admin/settings',
    ...guard,
    requireSuperAdmin,
    async (req: AuthRequest, res) => {
      try {
        const current = await ensurePlatformSettings();
        const nextIdentity = req.body?.identity ? { ...current.identity, ...req.body.identity } : current.identity;
        const nextRegistration = req.body?.registration
          ? { ...current.registration, ...req.body.registration }
          : current.registration;
        const nextLimits = req.body?.limits ? { ...current.limits, ...req.body.limits } : current.limits;
        const nextFlags = req.body?.featureFlags ? { ...current.featureFlags, ...req.body.featureFlags } : current.featureFlags;
        const nextGateways = req.body?.paymentGateways
          ? { ...current.paymentGateways, ...req.body.paymentGateways }
          : current.paymentGateways;

        const [updated] = await db
          .update(platformSettings)
          .set({
            identity: nextIdentity,
            registration: nextRegistration,
            limits: nextLimits,
            featureFlags: nextFlags,
            paymentGateways: nextGateways,
            updatedByUserId: req.authUser!.id,
            updatedAt: new Date(),
          })
          .where(eq(platformSettings.id, 1))
          .returning();

        await actorAudit(req, 'admin.platform_settings_updated', 'platform_settings', '1', {
          updatedSections: Object.keys(req.body || {}),
        });
        res.json({ settings: updated });
      } catch (error) {
        console.error('Admin update settings error:', error);
        res.status(500).json({ error: 'Failed to update platform settings.' });
      }
    },
  );

  // 16. SYSTEM HEALTH & INFRASTRUCTURE TELEMETRY
  app.get(
    '/api/admin/health',
    ...guard,
    requirePlatformPermission(PLATFORM_PERMISSIONS.ANALYTICS_VIEW),
    async (_req: AuthRequest, res) => {
      try {
        const t0 = performance.now();
        let dbHealthy = false;
        let dbMode: 'postgres' | 'memory_fallback' = process.env['DATABASE_URL'] || process.env['SQL_HOST'] ? 'postgres' : 'memory_fallback';
        try {
          await dbPool.query('SELECT 1');
          dbHealthy = true;
        } catch {
          dbHealthy = false;
        }
        const dbLatencyMs = Math.round((performance.now() - t0) * 10) / 10;

        const wsStats = getOnlineRoomStats();
        const signalingStatus = getSignalingArchitectureStatus();
        const turnDiagnostics = getServerTurnDiagnostics();
        const apiMetrics = getApiMetricsSnapshot();
        const mem = process.memoryUsage();
        const diskBytes = getStorageBytesOnDisk();

        res.json({
          health: {
            service: 'vornroom',
            status: dbHealthy ? 'healthy' : 'degraded',
            uptimeSeconds: Math.floor(process.uptime()),
            nodeVersion: process.version,
            database: {
              connected: dbHealthy,
              mode: dbMode,
              latencyMs: dbLatencyMs,
            },
            websocket: {
              activeRooms: wsStats.activeRooms,
              totalConnections: wsStats.totalConnections,
            },
            signaling: signalingStatus,
            turn: turnDiagnostics,
            api: apiMetrics,
            memory: {
              rssMb: Math.round((mem.rss / 1024 / 1024) * 10) / 10,
              heapUsedMb: Math.round((mem.heapUsed / 1024 / 1024) * 10) / 10,
              heapTotalMb: Math.round((mem.heapTotal / 1024 / 1024) * 10) / 10,
            },
            storage: {
              localDiskBytes: diskBytes,
            },
            unavailableMetrics: {
              emailSmtpQueue: !process.env['EMAIL_PROVIDER_API_KEY'],
              smsGatewayQueue: !process.env['SMS_PROVIDER_API_KEY'],
              externalObjectStorage: true,
              externalAnalyticsWorker: true,
            },
            checkedAt: new Date().toISOString(),
          },
        });
      } catch (error) {
        console.error('Admin health error:', error);
        res.status(500).json({ error: 'Health check failed.' });
      }
    },
  );
}
