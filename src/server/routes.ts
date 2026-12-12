import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Express, NextFunction, Request, Response } from 'express';
import multer from 'multer';
import ExcelJS from 'exceljs';
import { and, desc, eq, ilike, isNull, sql } from 'drizzle-orm';
import { db, dbPool, isPostgresConfigured } from '../db/index.ts';
import {
  aiArtifacts,
  announcements,
  apiKeys,
  attendanceCorrections,
  attendanceSegments,
  auditEvents,
  breakoutRooms,
  chatMessages,
  contactInquiries,
  helpFeedback,
  invitations,
  organizationMemberships,
  organizations,
  payments,
  plans,
  platformCouponRedemptions,
  platformCoupons,
  pollResponses,
  polls,
  qaQuestions,
  recordings,
  roles,
  sessionParticipants,
  sessions,
  subscriptions,
  supportRecords,
  uploadedAssets,
  users,
  webinarCoupons,
  webinarRegistrations,
  webinarTickets,
  webhookDeliveries,
  webhookEndpoints,
  whiteboardOperations,
} from '../db/schema.ts';
import { optionalAuth, requireAuth, requireNonGuest, type AuthRequest } from '../middleware/auth.ts';
import { CAPABILITIES, isPlatformAdminRole, ROOM_TOOL_REGISTRY, type SessionTemplate } from '../shared/capabilities.ts';
import { registerAdminRoutes } from './adminRoutes.ts';
import { registerAuthRoutes, serializeClientUser } from './authRoutes.ts';
import { getIceConfiguration, getServerTurnDiagnostics } from './ice.ts';
import { analyzeSessionWithGemini, transcribeAudioWithGemini } from './gemini.ts';
import { createOrganizationWithDefaults, ensureBaselinePlans, ensurePlatformSettings, syncFirebaseUser } from './seed.ts';
import {
  buildStartPayUrl,
  getPaymentMode,
  getZarinpalConfig,
  requestPayment,
  verifyPayment,
} from './zarinpal.ts';
import {
  assertSafeWebhookUrl,
  detectAllowedMimeFromBuffer,
  dispatchWebhookEvent,
  encryptWebhookSecret,
  ensureStorageDir,
  hashApiKey,
  hashSecret,
  isUuidString,
  rateLimit,
  recordAuditEvent,
  resolveSafeStoragePath,
  sanitizeUser,
  signDownloadToken,
  signRoomToken,
  transcodeVideoBufferToMp4,
  verifyDownloadToken,
  verifyRoomToken,
  verifySecret,
} from './security.ts';
import {
  broadcastToRoom,
  closeAllRoomSockets,
  disconnectParticipant,
  finalizeExplicitLeave,
  getOnlineMediaStates,
  getRoomPresentationView,
  getSignalingArchitectureStatus,
  registerActiveRoomSession,
  sendToParticipant,
} from './ws.ts';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

const recordingUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 },
});

interface RoomAuthedRequest extends Request {
  roomUser?: ReturnType<typeof verifyRoomToken>;
}

function requireRoomToken(req: RoomAuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers['x-room-token'];
  const tokenStr = Array.isArray(header) ? header[0] : header;
  if (!tokenStr) {
    res.status(401).json({ error: 'Missing room token' });
    return;
  }
  const verified = verifyRoomToken(tokenStr);
  if (!verified || (req.params['sessionId'] && verified.sessionId !== req.params['sessionId'])) {
    res.status(401).json({ error: 'Invalid or expired room token' });
    return;
  }
  req.roomUser = verified;
  next();
}

async function getOrgAccess(userId: number, organizationId: string) {
  const rows = await db
    .select({
      org: organizations,
      membership: organizationMemberships,
      role: roles,
    })
    .from(organizationMemberships)
    .innerJoin(organizations, eq(organizationMemberships.organizationId, organizations.id))
    .innerJoin(roles, eq(organizationMemberships.roleId, roles.id))
    .where(
      and(
        eq(organizationMemberships.userId, userId),
        eq(organizationMemberships.organizationId, organizationId),
        eq(organizationMemberships.status, 'active'),
        eq(organizations.status, 'active'),
        eq(organizations.emergencyDisabled, false),
      ),
    );
  return rows[0] ?? null;
}

function hasCap(capabilities: string[], required: string): boolean {
  return capabilities.includes(required);
}

/** A tenant admin may only delegate capabilities they personally possess. */
function canGrantCapabilities(actorCapabilities: string[], requestedCapabilities: string[]): boolean {
  const actorSet = new Set(actorCapabilities);
  return requestedCapabilities.every((capability) => actorSet.has(capability));
}

type PlanCheckoutPrep =
  | {
      ok: true;
      plan: typeof plans.$inferSelect;
      billingPeriod: 'monthly' | 'annual';
      baseAmount: number;
      discountToman: number;
      amountToman: number;
      couponCode: string | null;
    }
  | { ok: false; status: number; error: string };

/** Validates the plan, period and coupon for both sandbox and real checkout. */
async function preparePlanCheckout(body: Record<string, unknown> | undefined | null): Promise<PlanCheckoutPrep> {
  const planId = Number(body?.['planId']);
  const billingPeriod: 'monthly' | 'annual' = body?.['billingPeriod'] === 'annual' ? 'annual' : 'monthly';
  const couponCodeRaw = String(body?.['couponCode'] || '').trim().toUpperCase();

  const [planRow] = await db.select().from(plans).where(eq(plans.id, planId));
  if (!planRow || !planRow.isActive || planRow.isArchived) {
    return { ok: false, status: 404, error: 'Plan not found or inactive' };
  }

  const baseAmount = billingPeriod === 'annual' ? planRow.annualToman : planRow.monthlyToman;
  let discountToman = 0;
  let appliedCouponCode: string | null = null;

  if (couponCodeRaw) {
    const [coupon] = await db
      .select()
      .from(platformCoupons)
      .where(eq(platformCoupons.code, couponCodeRaw))
      .limit(1);
    const now = Date.now();
    if (
      !coupon ||
      !coupon.active ||
      coupon.usedCount >= coupon.maxUses ||
      (coupon.startsAt && new Date(coupon.startsAt).getTime() > now) ||
      (coupon.expiresAt && new Date(coupon.expiresAt).getTime() <= now) ||
      (coupon.allowedPlanSlugs.length > 0 && !coupon.allowedPlanSlugs.includes(planRow.slug))
    ) {
      return {
        ok: false,
        status: 400,
        error: 'کد تخفیف معتبر نیست یا برای این پلن قابل استفاده نمی‌باشد.',
      };
    }
    appliedCouponCode = coupon.code;
    discountToman =
      coupon.discountType === 'percent'
        ? Math.round((baseAmount * Math.min(100, coupon.discountValue)) / 100)
        : Math.min(baseAmount, coupon.discountValue);
  }

  return {
    ok: true,
    plan: planRow,
    billingPeriod,
    baseAmount,
    discountToman,
    amountToman: Math.max(0, baseAmount - discountToman),
    couponCode: appliedCouponCode,
  };
}

/** Public base URL of this deployment, used to build gateway callbacks. */
function appBaseUrl(req: Request): string {
  const configured = (process.env['APP_URL'] || '').trim();
  const base = configured || `${req.protocol}://${req.get('host')}`;
  return base.replace(/\/+$/, '');
}

/** Records coupon usage exactly once, right before an upgrade is granted. */
async function redeemPlatformCoupon(params: {
  couponCode: string | null;
  organizationId: string;
  userId: number | null;
  paymentId: string;
  discountToman: number;
}) {
  if (!params.couponCode) return;
  const [coupon] = await db
    .select()
    .from(platformCoupons)
    .where(eq(platformCoupons.code, params.couponCode))
    .limit(1);
  if (!coupon) return;
  await db
    .update(platformCoupons)
    .set({ usedCount: coupon.usedCount + 1 })
    .where(eq(platformCoupons.id, coupon.id));
  await db.insert(platformCouponRedemptions).values({
    couponId: coupon.id,
    organizationId: params.organizationId,
    userId: params.userId,
    paymentId: params.paymentId,
    discountToman: params.discountToman,
  });
}

async function getOrgPlanEntitlements(organizationId: string) {
  await ensureBaselinePlans();
  const subs = await db
    .select({ sub: subscriptions, plan: plans })
    .from(subscriptions)
    .innerJoin(plans, eq(subscriptions.planId, plans.id))
    .where(eq(subscriptions.organizationId, organizationId))
    .orderBy(desc(subscriptions.createdAt))
    .limit(1);

  if (subs.length > 0) return subs[0];
  const freeRows = await db.select().from(plans).where(eq(plans.slug, 'free')).limit(1);
  return { sub: null, plan: freeRows[0] };
}

async function computeSessionAttendance(organizationId: string, sessionId: string) {
  const segments = await db
    .select()
    .from(attendanceSegments)
    .where(
      and(
        eq(attendanceSegments.organizationId, organizationId),
        eq(attendanceSegments.sessionId, sessionId),
      ),
    );
  const corrections = await db
    .select()
    .from(attendanceCorrections)
    .where(
      and(
        eq(attendanceCorrections.organizationId, organizationId),
        eq(attendanceCorrections.sessionId, sessionId),
      ),
    );

  const byKey = new Map<
    string,
    {
      participantKey: string;
      displayName: string;
      role: string;
      isGuest: boolean;
      firstJoinedAt: string;
      lastLeftAt: string | null;
      rawDurationSeconds: number;
      correctionSeconds: number;
      finalDurationSeconds: number;
      reconnectCount: number;
      segments: {
        id: string;
        joinedAt: string;
        leftAt: string | null;
        leaveReason: string | null;
        breakoutRoomId: string | null;
      }[];
      corrections: { id: string; deltaSeconds: number; reason: string; createdAt: string }[];
    }
  >();

  const nowMs = Date.now();
  for (const seg of segments) {
    const startMs = new Date(seg.joinedAt).getTime();
    const endMs = seg.leftAt ? new Date(seg.leftAt).getTime() : nowMs;
    const dur = Math.max(0, Math.floor((endMs - startMs) / 1000));
    let entry = byKey.get(seg.participantKey);
    if (!entry) {
      entry = {
        participantKey: seg.participantKey,
        displayName: seg.displayName,
        role: seg.role,
        isGuest: seg.isGuest,
        firstJoinedAt: new Date(seg.joinedAt).toISOString(),
        lastLeftAt: seg.leftAt ? new Date(seg.leftAt).toISOString() : null,
        rawDurationSeconds: 0,
        correctionSeconds: 0,
        finalDurationSeconds: 0,
        reconnectCount: 0,
        segments: [],
        corrections: [],
      };
      byKey.set(seg.participantKey, entry);
    } else {
      entry.reconnectCount += 1;
    }

    if (new Date(seg.joinedAt).getTime() < new Date(entry.firstJoinedAt).getTime()) {
      entry.firstJoinedAt = new Date(seg.joinedAt).toISOString();
    }
    if (!seg.leftAt) {
      entry.lastLeftAt = null;
    } else if (entry.lastLeftAt !== null) {
      const segEnd = new Date(seg.leftAt).getTime();
      if (segEnd > new Date(entry.lastLeftAt).getTime()) {
        entry.lastLeftAt = new Date(seg.leftAt).toISOString();
      }
    }

    entry.rawDurationSeconds += dur;
    entry.segments.push({
      id: seg.id,
      joinedAt: new Date(seg.joinedAt).toISOString(),
      leftAt: seg.leftAt ? new Date(seg.leftAt).toISOString() : null,
      leaveReason: seg.leaveReason,
      breakoutRoomId: seg.breakoutRoomId,
    });
  }

  for (const corr of corrections) {
    const entry = byKey.get(corr.participantKey);
    if (entry) {
      entry.correctionSeconds += corr.deltaSeconds;
      entry.corrections.push({
        id: corr.id,
        deltaSeconds: corr.deltaSeconds,
        reason: corr.reason,
        createdAt: new Date(corr.createdAt).toISOString(),
      });
    }
  }

  const rows = Array.from(byKey.values()).map((r) => ({
    ...r,
    finalDurationSeconds: Math.max(0, r.rawDurationSeconds + r.correctionSeconds),
  }));
  return rows;
}

export function registerRoutes(app: Express) {
  registerAuthRoutes(app);
  registerAdminRoutes(app);

  // Enforce non-guest access on all organization-scoped routes
  app.use('/api/orgs', requireAuth, requireNonGuest);

  // Liveness probe: no database dependency, safe for Railway health checks.
  app.get('/api/health/live', (_req, res) => {
    const sig = getSignalingArchitectureStatus();
    const turn = getServerTurnDiagnostics();
    res.json({
      ok: true,
      service: 'vornroom',
      uptimeSeconds: Math.round(process.uptime()),
      signaling: sig,
      turn: { hasTurn: turn.hasTurn, mode: turn.mode },
    });
  });

  // Readiness probe for Railway / Kubernetes / Uptime monitors
  app.get('/api/health', async (_req, res) => {
    const sig = getSignalingArchitectureStatus();
    const turn = getServerTurnDiagnostics();
    try {
      if (!isPostgresConfigured) {
        res.status(503).json({
          ok: false,
          service: 'vornroom',
          db: 'not_configured',
          signaling: sig,
          turn: { hasTurn: turn.hasTurn, mode: turn.mode },
        });
        return;
      }
      await dbPool.query('SELECT 1');
      res.json({
        ok: true,
        service: 'vornroom',
        db: 'connected',
        signaling: sig,
        turn: { hasTurn: turn.hasTurn, mode: turn.mode },
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      console.error('Healthcheck DB failure:', error);
      res.status(503).json({ ok: false, service: 'vornroom', db: 'error', signaling: sig });
    }
  });

  // Safe public platform configuration & announcements
  app.get('/api/public/platform-config', async (_req, res) => {
    try {
      const settings = await ensurePlatformSettings();
      res.json({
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
      });
    } catch (error) {
      console.error('Platform config error:', error);
      res.status(500).json({ error: 'Unable to load platform configuration.' });
    }
  });

  app.get('/api/announcements/active', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const all = await db.select().from(announcements).orderBy(desc(announcements.createdAt));
      const now = Date.now();
      const isAdmin = Boolean(
        req.authUser &&
          !req.authUser.isGuest &&
          isPlatformAdminRole(req.authUser.platformRole, req.authUser.isSuperAdmin),
      );
      const active = all.filter((a) => {
        if (a.status !== 'published') return false;
        if (a.scheduledAt && new Date(a.scheduledAt).getTime() > now) return false;
        if (a.expiresAt && new Date(a.expiresAt).getTime() <= now) return false;
        if (a.audience === 'admins' && !isAdmin) return false;
        return true;
      });
      res.json({ announcements: active });
    } catch (error) {
      console.error('Active announcements error:', error);
      res.status(500).json({ error: 'Unable to load announcements.' });
    }
  });

  app.post('/api/support', requireAuth, requireNonGuest, rateLimit('user_support', 10, 60_000), async (req: AuthRequest, res) => {
    try {
      const subject = String(req.body?.subject || '').trim().slice(0, 160);
      const description = String(req.body?.description || '').trim().slice(0, 2000);
      const category = String(req.body?.category || 'general').trim().slice(0, 60);
      const priority = ['low', 'medium', 'high'].includes(req.body?.priority) ? String(req.body.priority) : 'medium';
      const organizationId = req.body?.organizationId ? String(req.body.organizationId) : null;
      if (!subject || !description) {
        res.status(400).json({ error: 'موضوع و متن درخواست پشتیبانی الزامی هستند.' });
        return;
      }
      const [ticket] = await db
        .insert(supportRecords)
        .values({
          userId: req.authUser!.id,
          organizationId,
          subject,
          description,
          category,
          priority,
          status: 'open',
        })
        .returning();
      res.status(201).json({ ticket });
    } catch (error) {
      console.error('Create user support ticket error:', error);
      res.status(500).json({ error: 'ثبت درخواست پشتیبانی ناموفق بود.' });
    }
  });

  // Public endpoints
  app.get('/api/public/plans', async (_req, res) => {
    try {
      await ensureBaselinePlans();
      const allPlans = await db.select().from(plans).where(eq(plans.isActive, true));
      res.json({
        plans: allPlans.filter((p) => !p.isArchived).sort((a, b) => a.monthlyToman - b.monthlyToman),
      });
    } catch (error) {
      console.error('Failed to fetch plans:', error);
      res.status(500).json({ error: 'Unable to load plans.' });
    }
  });

  app.post('/api/public/contact', rateLimit('contact', 10, 60_000), async (req, res) => {
    try {
      const name = String(req.body?.name || '').trim().slice(0, 120);
      const email = String(req.body?.email || '').trim().slice(0, 160);
      const organization = String(req.body?.organization || '').trim().slice(0, 160);
      const message = String(req.body?.message || '').trim().slice(0, 2000);
      if (!name || !email.includes('@') || !message) {
        res.status(400).json({ error: 'Please complete required contact fields.' });
        return;
      }
      const [row] = await db
        .insert(contactInquiries)
        .values({ name, email, organization, message })
        .returning();
      res.json({ inquiry: row });
    } catch (error) {
      console.error('Contact form error:', error);
      res.status(500).json({ error: 'Unable to submit inquiry.' });
    }
  });

  app.post('/api/public/help-feedback', rateLimit('help_feedback', 30, 60_000), async (req, res) => {
    try {
      const articleId = String(req.body?.articleId || '').trim().slice(0, 80);
      const helpful = Boolean(req.body?.helpful);
      const locale = req.body?.locale === 'en' ? 'en' : 'fa';
      if (!articleId) {
        res.status(400).json({ error: 'Missing articleId' });
        return;
      }
      await db.insert(helpFeedback).values({ articleId, helpful, locale });
      res.json({ ok: true });
    } catch (error) {
      console.error('Help feedback error:', error);
      res.status(500).json({ error: 'Unable to save feedback.' });
    }
  });

  app.get('/api/public/help-stats', async (_req, res) => {
    try {
      const rows = await db
        .select({
          articleId: helpFeedback.articleId,
          helpful: helpFeedback.helpful,
          count: sql<number>`count(*)::int`,
        })
        .from(helpFeedback)
        .groupBy(helpFeedback.articleId, helpFeedback.helpful);
      res.json({ stats: rows });
    } catch (error) {
      console.error('Help stats error:', error);
      res.status(500).json({ error: 'Unable to load stats.' });
    }
  });

  // Auth user profile & workspaces
  app.get('/api/me', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureBaselinePlans();
      let userRow: typeof users.$inferSelect | undefined;
      if (req.authUser) {
        const rows = await db.select().from(users).where(eq(users.id, req.authUser.id)).limit(1);
        userRow = rows[0];
      }
      if (!userRow) {
        const decoded = req.user!;
        userRow = await syncFirebaseUser({
          uid: decoded.uid,
          email: decoded.email || `${decoded.uid}@oauth.local`,
          name: decoded.name,
          picture: decoded.picture,
          provider: decoded.firebase?.sign_in_provider || 'google',
        });
      }

      const memberships = userRow.isGuest
        ? []
        : await db
            .select({
              org: organizations,
              role: roles,
            })
            .from(organizationMemberships)
            .innerJoin(organizations, eq(organizationMemberships.organizationId, organizations.id))
            .innerJoin(roles, eq(organizationMemberships.roleId, roles.id))
            .where(
              and(
                eq(organizationMemberships.userId, userRow.id),
                eq(organizationMemberships.status, 'active'),
              ),
            );

      const orgSummaries = await Promise.all(
        memberships
          .filter((m) => m.org.status !== 'archived')
          .map(async (m) => {
            const { plan } = await getOrgPlanEntitlements(m.org.id);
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
              planSlug: plan.slug,
              planNameFa: plan.nameFa,
              planNameEn: plan.nameEn,
            };
          }),
      );

      res.json({ user: serializeClientUser(userRow), organizations: orgSummaries });
    } catch (error) {
      console.error('Failed to load profile:', error);
      res.status(500).json({ error: 'Failed to load profile.' });
    }
  });

  app.patch('/api/me/preferences', requireAuth, requireNonGuest, async (req: AuthRequest, res) => {
    try {
      const decoded = req.user!;
      const displayName = req.body?.displayName ? String(req.body.displayName).trim().slice(0, 120) : undefined;
      const preferredLocale = req.body?.preferredLocale === 'en' ? 'en' : req.body?.preferredLocale === 'fa' ? 'fa' : undefined;
      const preferredTheme = ['light', 'dark', 'system'].includes(req.body?.preferredTheme)
        ? String(req.body.preferredTheme)
        : undefined;

      const patch: Partial<typeof users.$inferInsert> = {};
      if (displayName) patch.displayName = displayName;
      if (preferredLocale) patch.preferredLocale = preferredLocale;
      if (preferredTheme) patch.preferredTheme = preferredTheme;

      const [updated] = await db
        .update(users)
        .set(patch)
        .where(eq(users.uid, decoded.uid))
        .returning();
      res.json({ user: updated ? serializeClientUser(updated) : null });
    } catch (error) {
      console.error('Preference update error:', error);
      res.status(500).json({ error: 'Unable to update preferences.' });
    }
  });

  // Organizations & Onboarding
  app.post('/api/orgs', requireAuth, requireNonGuest, async (req: AuthRequest, res) => {
    try {
      const settings = await ensurePlatformSettings();
      if (!settings.featureFlags.organizations) {
        res.status(403).json({ error: 'ایجاد سازمان جدید توسط مدیر پلتفرم غیرفعال شده است.' });
        return;
      }

      const decoded = req.user!;
      const user = await syncFirebaseUser({
        uid: decoded.uid,
        email: decoded.email || `${decoded.uid}@oauth.local`,
        name: decoded.name,
        picture: decoded.picture,
      });

      const ownedOrgs = await db
        .select()
        .from(organizations)
        .where(eq(organizations.ownerUserId, user.id));
      const activeOwnedCount = ownedOrgs.filter((o) => o.status !== 'archived').length;
      if (activeOwnedCount >= (settings.limits.maxOrgsPerUser || 10)) {
        res.status(409).json({ error: 'سقف مجاز ایجاد سازمان برای حساب شما تکمیل شده است.' });
        return;
      }

      const name = String(req.body?.name || '').trim().slice(0, 120);
      const workspaceType = req.body?.workspaceType === 'institute' ? 'institute' : 'personal';
      if (!name) {
        res.status(400).json({ error: 'Organization or workspace name is required.' });
        return;
      }

      const org = await createOrganizationWithDefaults({
        ownerUser: user,
        name,
        workspaceType,
      });

      await recordAuditEvent({
        organizationId: org.id,
        actorUserId: user.id,
        actorEmail: user.email || user.username || user.uid,
        action: 'organization.created',
        targetType: 'organization',
        targetId: org.id,
        metadata: { workspaceType },
      });

      res.status(201).json({ organization: org });
    } catch (error) {
      console.error('Create org error:', error);
      res.status(500).json({ error: 'Unable to create workspace.' });
    }
  });

  app.patch('/api/orgs/:orgId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({
        uid: req.user!.uid,
        email: req.user!.email || '',
      });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || !hasCap(access.role.capabilities, CAPABILITIES.ORG_SETTINGS)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const name = String(req.body?.name || access.org.name).trim().slice(0, 120);
      const [updated] = await db
        .update(organizations)
        .set({ name })
        .where(eq(organizations.id, access.org.id))
        .returning();
      res.json({ organization: updated });
    } catch (error) {
      console.error('Org update error:', error);
      res.status(500).json({ error: 'Unable to update organization.' });
    }
  });

  app.post('/api/orgs/:orgId/logo', requireAuth, upload.single('logo'), async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || !hasCap(access.role.capabilities, CAPABILITIES.ORG_SETTINGS)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Logo file missing' });
        return;
      }
      const check = detectAllowedMimeFromBuffer(req.file.buffer, req.file.mimetype);
      if (!check.valid || !check.mime.startsWith('image/')) {
        res.status(400).json({ error: 'Only valid PNG, JPEG, or WebP images are permitted.' });
        return;
      }
      const dir = ensureStorageDir('logos');
      const ext = check.mime === 'image/png' ? 'png' : check.mime === 'image/webp' ? 'webp' : 'jpg';
      const filename = `${access.org.id}-${Date.now()}.${ext}`;
      const fullPath = path.resolve(dir, filename);
      fs.writeFileSync(fullPath, req.file.buffer);
      const logoUrl = `/api/public/logos/${filename}`;
      await db
        .update(organizations)
        .set({ logoUrl })
        .where(eq(organizations.id, access.org.id));
      res.json({ logoUrl });
    } catch (error) {
      console.error('Logo upload error:', error);
      res.status(500).json({ error: 'Unable to save logo.' });
    }
  });

  app.get('/api/public/logos/:filename', (req, res) => {
    try {
      const cleanName = path.basename(req.params['filename']);
      const fullPath = resolveSafeStoragePath(path.join('logos', cleanName));
      if (!fs.existsSync(fullPath)) {
        res.status(404).end();
        return;
      }
      res.sendFile(fullPath);
    } catch {
      res.status(400).end();
    }
  });

  // Custom Roles & RBAC
  app.get('/api/orgs/:orgId/roles', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const orgRoles = await db
        .select()
        .from(roles)
        .where(eq(roles.organizationId, access.org.id));
      res.json({ roles: orgRoles });
    } catch (error) {
      console.error('Fetch roles error:', error);
      res.status(500).json({ error: 'Failed to load roles.' });
    }
  });

  app.post('/api/orgs/:orgId/roles', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || !hasCap(access.role.capabilities, CAPABILITIES.ROLE_MANAGE)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const nameFa = String(req.body?.nameFa || '').trim().slice(0, 80);
      const nameEn = String(req.body?.nameEn || nameFa).trim().slice(0, 80);
      const requestedCaps = Array.isArray(req.body?.capabilities) ? req.body.capabilities : [];
      const validSet = new Set<string>(Object.values(CAPABILITIES));
      const safeCaps = requestedCaps.filter((c: unknown): c is string => typeof c === 'string' && validSet.has(c));

      if (!nameFa || safeCaps.length === 0) {
        res.status(400).json({ error: 'Role name and at least one valid capability are required.' });
        return;
      }
      if (!canGrantCapabilities(access.role.capabilities, safeCaps)) {
        res.status(403).json({ error: 'You cannot create a role with permissions you do not have.' });
        return;
      }

      const [created] = await db
        .insert(roles)
        .values({
          organizationId: access.org.id,
          key: `custom_${Date.now()}`,
          nameFa,
          nameEn,
          isSystem: false,
          capabilities: safeCaps,
        })
        .returning();

      await recordAuditEvent({
        organizationId: access.org.id,
        actorUserId: user.id,
        actorEmail: user.email,
        action: 'role.created',
        targetType: 'role',
        targetId: created.id,
        metadata: { nameFa, capabilities: safeCaps },
      });

      res.status(201).json({ role: created });
    } catch (error) {
      console.error('Create role error:', error);
      res.status(500).json({ error: 'Failed to create custom role.' });
    }
  });

  app.patch('/api/orgs/:orgId/roles/:roleId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || !hasCap(access.role.capabilities, CAPABILITIES.ROLE_MANAGE)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const [target] = await db
        .select()
        .from(roles)
        .where(and(eq(roles.id, req.params['roleId']), eq(roles.organizationId, access.org.id)));
      if (!target) {
        res.status(404).json({ error: 'Role not found.' });
        return;
      }
      if (target.key === 'org_owner') {
        res.status(400).json({ error: 'Organization owner role cannot be restricted or modified.' });
        return;
      }
      const validSet = new Set<string>(Object.values(CAPABILITIES));
      const patch: Partial<typeof roles.$inferInsert> = {};
      if (!target.isSystem && req.body?.nameFa !== undefined) {
        const nextFa = String(req.body.nameFa).trim().slice(0, 80);
        if (!nextFa) {
          res.status(400).json({ error: 'Role title cannot be empty.' });
          return;
        }
        patch.nameFa = nextFa;
      }
      if (!target.isSystem && req.body?.nameEn !== undefined) {
        patch.nameEn = String(req.body.nameEn).trim().slice(0, 80) || target.nameEn;
      }
      if (Array.isArray(req.body?.capabilities)) {
        const safeCaps = req.body.capabilities.filter(
          (c: unknown): c is string => typeof c === 'string' && validSet.has(c),
        );
        if (safeCaps.length === 0) {
          res.status(400).json({ error: 'At least one valid capability is required.' });
          return;
        }
        if (!canGrantCapabilities(access.role.capabilities, safeCaps)) {
          res.status(403).json({ error: 'You cannot grant permissions you do not have.' });
          return;
        }
        patch.capabilities = safeCaps;
      }
      if (Object.keys(patch).length === 0) {
        res.json({ role: target });
        return;
      }
      const [updated] = await db
        .update(roles)
        .set(patch)
        .where(and(eq(roles.id, target.id), eq(roles.organizationId, access.org.id)))
        .returning();

      await recordAuditEvent({
        organizationId: access.org.id,
        actorUserId: user.id,
        actorEmail: user.email,
        action: 'role.updated',
        targetType: 'role',
        targetId: updated.id,
        metadata: { nameFa: updated.nameFa, capabilities: updated.capabilities },
      });

      res.json({ role: updated });
    } catch (error) {
      console.error('Update role error:', error);
      res.status(500).json({ error: 'Failed to update role.' });
    }
  });

  app.delete('/api/orgs/:orgId/roles/:roleId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || !hasCap(access.role.capabilities, CAPABILITIES.ROLE_MANAGE)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const [target] = await db
        .select()
        .from(roles)
        .where(and(eq(roles.id, req.params['roleId']), eq(roles.organizationId, access.org.id)));
      if (!target || target.isSystem) {
        res.status(400).json({ error: 'Built-in roles cannot be deleted.' });
        return;
      }
      const assigned = await db
        .select({ id: organizationMemberships.id })
        .from(organizationMemberships)
        .where(
          and(
            eq(organizationMemberships.organizationId, access.org.id),
            eq(organizationMemberships.roleId, target.id),
          ),
        );
      if (assigned.length > 0) {
        res.status(409).json({ error: 'این نقش هنوز به تعدادی از اعضا اختصاص دارد. ابتدا نقش اعضا را تغییر دهید.' });
        return;
      }
      await db.delete(roles).where(eq(roles.id, target.id));
      await recordAuditEvent({
        organizationId: access.org.id,
        actorUserId: user.id,
        actorEmail: user.email,
        action: 'role.deleted',
        targetType: 'role',
        targetId: target.id,
      });
      res.json({ ok: true });
    } catch (error) {
      console.error('Delete role error:', error);
      res.status(500).json({ error: 'Role may still be assigned to active members.' });
    }
  });

  // Members & CSV/XLSX Bulk Import
  app.get('/api/orgs/:orgId/members', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const rows = await db
        .select({
          member: organizationMemberships,
          role: roles,
        })
        .from(organizationMemberships)
        .innerJoin(roles, eq(organizationMemberships.roleId, roles.id))
        .where(eq(organizationMemberships.organizationId, access.org.id))
        .orderBy(desc(organizationMemberships.createdAt));

      res.json({
        members: rows.map((r) => ({
          ...r.member,
          roleKey: r.role.key,
          roleNameFa: r.role.nameFa,
          roleNameEn: r.role.nameEn,
        })),
      });
    } catch (error) {
      console.error('Fetch members error:', error);
      res.status(500).json({ error: 'Failed to load members.' });
    }
  });

  app.post('/api/orgs/:orgId/members', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || !hasCap(access.role.capabilities, CAPABILITIES.MEMBER_INVITE)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }

      const { plan } = await getOrgPlanEntitlements(access.org.id);
      const currentMembers = await db
        .select({ id: organizationMemberships.id })
        .from(organizationMemberships)
        .where(eq(organizationMemberships.organizationId, access.org.id));
      if (currentMembers.length >= plan.maxMembers) {
        res.status(402).json({
          error: `Member limit (${plan.maxMembers}) reached for your plan.`,
          upgradeRequired: true,
        });
        return;
      }

      const email = String(req.body?.email || '').trim().toLowerCase();
      const displayName = String(req.body?.displayName || '').trim().slice(0, 120);
      const phone = String(req.body?.phone || '').trim().slice(0, 32);
      const roleId = String(req.body?.roleId || '');
      const tags = Array.isArray(req.body?.tags) ? req.body.tags.map(String) : [];

      if (!email || !email.includes('@')) {
        res.status(400).json({ error: 'Valid email is required.' });
        return;
      }

      const dup = await db
        .select()
        .from(organizationMemberships)
        .where(
          and(
            eq(organizationMemberships.organizationId, access.org.id),
            eq(organizationMemberships.invitedEmail, email),
          ),
        );
      if (dup.length > 0) {
        res.status(409).json({ error: 'Member is already invited or active in this organization.' });
        return;
      }

      const [roleRow] = await db
        .select()
        .from(roles)
        .where(and(eq(roles.id, roleId), eq(roles.organizationId, access.org.id)));
      if (!roleRow) {
        res.status(400).json({ error: 'Invalid role selected.' });
        return;
      }
      if (!canGrantCapabilities(access.role.capabilities, roleRow.capabilities)) {
        res.status(403).json({ error: 'You cannot assign a role with permissions you do not have.' });
        return;
      }

      const [existingUser] = await db.select().from(users).where(eq(users.email, email));
      const [inserted] = await db
        .insert(organizationMemberships)
        .values({
          organizationId: access.org.id,
          userId: existingUser?.id ?? null,
          invitedEmail: email,
          displayName: displayName || existingUser?.displayName || email.split('@')[0],
          phone: phone || null,
          roleId: roleRow.id,
          tags,
          status: existingUser ? 'active' : 'invited',
        })
        .returning();

      await recordAuditEvent({
        organizationId: access.org.id,
        actorUserId: user.id,
        actorEmail: user.email,
        action: 'member.invited',
        targetType: 'membership',
        targetId: inserted.id,
        metadata: { email, roleKey: roleRow.key },
      });

      res.status(201).json({ member: inserted });
    } catch (error) {
      console.error('Add member error:', error);
      res.status(500).json({ error: 'Unable to invite member.' });
    }
  });

  app.post(
    '/api/orgs/:orgId/members/import-preview',
    requireAuth,
    upload.single('file'),
    async (req: AuthRequest, res) => {
      try {
        const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
        const access = await getOrgAccess(user.id, req.params['orgId']);
        if (!access || !hasCap(access.role.capabilities, CAPABILITIES.MEMBER_INVITE)) {
          res.status(403).json({ error: 'Forbidden' });
          return;
        }
        const existingRows = await db
          .select({ email: organizationMemberships.invitedEmail })
          .from(organizationMemberships)
          .where(eq(organizationMemberships.organizationId, access.org.id));
        const existingEmails = new Set(existingRows.map((r) => r.email.toLowerCase()));

        const rawRows: { email: string; displayName: string; phone: string; tags: string[] }[] = [];
        if (req.file) {
          const nameLower = req.file.originalname.toLowerCase();
          if (nameLower.endsWith('.xlsx')) {
            const wb = new ExcelJS.Workbook();
            await wb.xlsx.load(req.file.buffer as unknown as ArrayBuffer);
            const ws = wb.worksheets[0];
            if (ws) {
              ws.eachRow((row, rowNumber) => {
                if (rowNumber === 1 && String(row.getCell(1).text).toLowerCase().includes('email')) return;
                rawRows.push({
                  email: String(row.getCell(1).text || '').trim().toLowerCase(),
                  displayName: String(row.getCell(2).text || '').trim(),
                  phone: String(row.getCell(3).text || '').trim(),
                  tags: String(row.getCell(4).text || '')
                    .split('|')
                    .map((t) => t.trim())
                    .filter(Boolean),
                });
              });
            }
          } else {
            const text = req.file.buffer.toString('utf8');
            const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
            lines.forEach((line, idx) => {
              const cols = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
              if (idx === 0 && cols[0]?.toLowerCase().includes('email')) return;
              rawRows.push({
                email: (cols[0] || '').toLowerCase(),
                displayName: cols[1] || '',
                phone: cols[2] || '',
                tags: (cols[3] || '')
                  .split('|')
                  .map((t) => t.trim())
                  .filter(Boolean),
              });
            });
          }
        } else if (typeof req.body?.csvText === 'string') {
          const lines = req.body.csvText.split(/\r?\n/).filter((l: string) => l.trim().length > 0);
          lines.forEach((line: string, idx: number) => {
            const cols = line.split(',').map((c: string) => c.trim());
            if (idx === 0 && cols[0]?.toLowerCase().includes('email')) return;
            rawRows.push({
              email: (cols[0] || '').toLowerCase(),
              displayName: cols[1] || '',
              phone: cols[2] || '',
              tags: (cols[3] || '')
                .split('|')
                .map((t: string) => t.trim())
                .filter(Boolean),
            });
          });
        }

        const seenInBatch = new Set<string>();
        const preview = rawRows.map((row, idx) => {
          let issue: string | null = null;
          if (!row.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email)) {
            issue = 'invalid_email';
          } else if (existingEmails.has(row.email)) {
            issue = 'already_member';
          } else if (seenInBatch.has(row.email)) {
            issue = 'duplicate_in_file';
          }
          seenInBatch.add(row.email);
          return { rowIndex: idx + 1, ...row, valid: issue === null, issue };
        });

        res.json({ preview });
      } catch (error) {
        console.error('Import preview error:', error);
        res.status(500).json({ error: 'Unable to parse spreadsheet.' });
      }
    },
  );

  app.post('/api/orgs/:orgId/members/import-commit', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || !hasCap(access.role.capabilities, CAPABILITIES.MEMBER_INVITE)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
      const roleId = String(req.body?.roleId || '');
      const [roleRow] = await db
        .select()
        .from(roles)
        .where(and(eq(roles.id, roleId), eq(roles.organizationId, access.org.id)));
      if (!roleRow) {
        res.status(400).json({ error: 'Valid roleId required' });
        return;
      }
      if (!canGrantCapabilities(access.role.capabilities, roleRow.capabilities)) {
        res.status(403).json({ error: 'You cannot assign a role with permissions you do not have.' });
        return;
      }

      let importedCount = 0;
      for (const r of rows) {
        const email = String(r.email || '').trim().toLowerCase();
        if (!email || !email.includes('@')) continue;
        const dup = await db
          .select({ id: organizationMemberships.id })
          .from(organizationMemberships)
          .where(
            and(
              eq(organizationMemberships.organizationId, access.org.id),
              eq(organizationMemberships.invitedEmail, email),
            ),
          );
        if (dup.length > 0) continue;
        const [u] = await db.select().from(users).where(eq(users.email, email));
        await db.insert(organizationMemberships).values({
          organizationId: access.org.id,
          userId: u?.id ?? null,
          invitedEmail: email,
          displayName: String(r.displayName || email.split('@')[0]).slice(0, 120),
          phone: r.phone ? String(r.phone).slice(0, 32) : null,
          roleId: roleRow.id,
          tags: Array.isArray(r.tags) ? r.tags.map(String) : [],
          status: u ? 'active' : 'invited',
        });
        importedCount += 1;
      }

      await recordAuditEvent({
        organizationId: access.org.id,
        actorUserId: user.id,
        actorEmail: user.email,
        action: 'members.bulk_imported',
        targetType: 'organization',
        targetId: access.org.id,
        metadata: { importedCount },
      });

      res.json({ importedCount });
    } catch (error) {
      console.error('Bulk import commit error:', error);
      res.status(500).json({ error: 'Failed to commit bulk import.' });
    }
  });

  app.patch('/api/orgs/:orgId/members/:memberId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || !hasCap(access.role.capabilities, CAPABILITIES.MEMBER_MANAGE)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const [existingMember] = await db
        .select()
        .from(organizationMemberships)
        .where(
          and(
            eq(organizationMemberships.id, req.params['memberId']),
            eq(organizationMemberships.organizationId, access.org.id),
          ),
        );
      if (!existingMember) {
        res.status(404).json({ error: 'Member not found.' });
        return;
      }
      const [currentRole] = await db.select().from(roles).where(eq(roles.id, existingMember.roleId));
      if (currentRole?.key === 'org_owner') {
        res.status(400).json({ error: 'نقش مالک سازمان قابل تغییر نیست.' });
        return;
      }

      const patch: Partial<typeof organizationMemberships.$inferInsert> = {};
      let resolvedRole = currentRole;
      if (req.body?.roleId) {
        const nextRoleId = String(req.body.roleId);
        const [roleRow] = await db
          .select()
          .from(roles)
          .where(and(eq(roles.id, nextRoleId), eq(roles.organizationId, access.org.id)));
        if (!roleRow) {
          res.status(400).json({ error: 'Selected role does not belong to this organization.' });
          return;
        }
        if (!canGrantCapabilities(access.role.capabilities, roleRow.capabilities)) {
          res.status(403).json({ error: 'You cannot assign a role with permissions you do not have.' });
          return;
        }
        patch.roleId = roleRow.id;
        resolvedRole = roleRow;
      }
      if (['active', 'deactivated', 'expired'].includes(req.body?.status)) patch.status = String(req.body.status);
      if (Array.isArray(req.body?.tags)) patch.tags = req.body.tags.map(String);

      const [updated] = await db
        .update(organizationMemberships)
        .set(patch)
        .where(
          and(
            eq(organizationMemberships.id, req.params['memberId']),
            eq(organizationMemberships.organizationId, access.org.id),
          ),
        )
        .returning();

      await recordAuditEvent({
        organizationId: access.org.id,
        actorUserId: user.id,
        actorEmail: user.email,
        action: 'member.updated',
        targetType: 'membership',
        targetId: req.params['memberId'],
        metadata: patch as Record<string, unknown>,
      });

      res.json({
        member: {
          ...updated,
          roleKey: resolvedRole?.key,
          roleNameFa: resolvedRole?.nameFa,
          roleNameEn: resolvedRole?.nameEn,
        },
      });
    } catch (error) {
      console.error('Update member error:', error);
      res.status(500).json({ error: 'Failed to update member.' });
    }
  });

  app.delete('/api/orgs/:orgId/members/:memberId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || !hasCap(access.role.capabilities, CAPABILITIES.MEMBER_MANAGE)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      await db
        .delete(organizationMemberships)
        .where(
          and(
            eq(organizationMemberships.id, req.params['memberId']),
            eq(organizationMemberships.organizationId, access.org.id),
          ),
        );
      await recordAuditEvent({
        organizationId: access.org.id,
        actorUserId: user.id,
        actorEmail: user.email,
        action: 'member.removed',
        targetType: 'membership',
        targetId: req.params['memberId'],
      });
      res.json({ ok: true });
    } catch (error) {
      console.error('Remove member error:', error);
      res.status(500).json({ error: 'Failed to remove member.' });
    }
  });

  // Sessions & Instant Creation
  app.get('/api/orgs/:orgId/sessions', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const list = await db
        .select()
        .from(sessions)
        .where(eq(sessions.organizationId, access.org.id))
        .orderBy(desc(sessions.startedAt));

      const enriched = await Promise.all(
        list.map(async (s) => {
          const parts = await db
            .select({ id: sessionParticipants.id })
            .from(sessionParticipants)
            .where(and(eq(sessionParticipants.sessionId, s.id), eq(sessionParticipants.status, 'joined')));
          const regs = await db
            .select({
              id: webinarRegistrations.id,
              quantity: webinarRegistrations.quantity,
              paymentStatus: webinarRegistrations.paymentStatus,
            })
            .from(webinarRegistrations)
            .where(eq(webinarRegistrations.sessionId, s.id));
          const registrationCount = regs
            .filter((r) => r.paymentStatus === 'paid' || r.paymentStatus === 'free')
            .reduce((acc, r) => acc + r.quantity, 0);
          return { ...s, participantCount: parts.length, registrationCount };
        }),
      );
      res.json({ sessions: enriched });
    } catch (error) {
      console.error('Fetch sessions error:', error);
      res.status(500).json({ error: 'Failed to load sessions.' });
    }
  });

  app.post('/api/orgs/:orgId/sessions', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || !hasCap(access.role.capabilities, CAPABILITIES.SESSION_CREATE)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      if (access.org.emergencyDisabled || access.org.status !== 'active') {
        res.status(403).json({ error: 'Organization is temporarily disabled.' });
        return;
      }
      const orgLimits = (access.org.customLimits || {}) as Record<string, unknown>;
      if (orgLimits['suspendSessionCreation']) {
        res.status(403).json({ error: 'امکان ایجاد جلسه جدید برای این سازمان موقتاً محدود شده است.' });
        return;
      }

      const settings = await ensurePlatformSettings();
      const { plan } = await getOrgPlanEntitlements(access.org.id);
      const title = String(req.body?.title || '').trim().slice(0, 140);
      if (!title) {
        res.status(400).json({ error: 'Session title is required.' });
        return;
      }
      const template: SessionTemplate = ['class', 'webinar', 'meeting', 'hybrid'].includes(req.body?.template)
        ? req.body.template
        : 'class';
      const customMaxPart = typeof orgLimits['maxParticipants'] === 'number' ? Number(orgLimits['maxParticipants']) : null;
      const planCap = Math.min(
        settings.limits.maxParticipantsPerEvent || 1000,
        Math.max(plan.maxParticipants || 250, 2),
        customMaxPart ? Math.max(2, customMaxPart) : 99999,
      );
      const requestedCap = Math.max(2, Number(req.body?.maxParticipants || planCap));
      const maxParticipants = Math.min(requestedCap, planCap);
      const joinPolicy = ['open_link', 'invite_only', 'password', 'authenticated', 'host_approval'].includes(
        req.body?.joinPolicy,
      )
        ? String(req.body.joinPolicy)
        : 'open_link';
      const password = String(req.body?.password || '').trim();
      if (joinPolicy === 'password' && password.length < 4) {
        res.status(400).json({ error: 'Password-protected sessions require a password of at least 4 characters.' });
        return;
      }

      const scheduledForRaw = req.body?.scheduledFor ? new Date(String(req.body.scheduledFor)) : null;
      const scheduledFor = scheduledForRaw && !Number.isNaN(scheduledForRaw.getTime()) ? scheduledForRaw : null;

      const defaultTools: Record<string, boolean> = {};
      for (const item of ROOM_TOOL_REGISTRY) {
        defaultTools[item.id] = item.defaultEnabledInModes.includes(template);
      }
      const enabledTools =
        req.body?.enabledTools && typeof req.body.enabledTools === 'object'
          ? { ...defaultTools, ...req.body.enabledTools }
          : defaultTools;

      const publicRegistrationEnabled = Boolean(req.body?.publicRegistrationEnabled);

      const [created] = await db
        .insert(sessions)
        .values({
          organizationId: access.org.id,
          hostUserId: user.id,
          title,
          description: String(req.body?.description || '').slice(0, 500),
          template,
          joinPolicy,
          passwordHash: joinPolicy === 'password' ? hashSecret(password) : null,
          maxParticipants,
          guestEnabled: req.body?.guestEnabled !== false,
          publicRegistrationEnabled,
          scheduledFor,
          waitingRoomEnabled: Boolean(req.body?.waitingRoomEnabled) || joinPolicy === 'host_approval',
          watermarkEnabled: Boolean(req.body?.watermarkEnabled),
          privateChatEnabled: Boolean(req.body?.privateChatEnabled),
          enabledTools,
          status: 'active',
        })
        .returning();

      if (publicRegistrationEnabled) {
        const initTitleFa = String(req.body?.initialTicketTitleFa || '').trim() || 'بلیط شرکت در وبینار';
        const initTitleEn = String(req.body?.initialTicketTitleEn || '').trim() || 'General Admission';
        const initPrice = Math.max(0, Math.round(Number(req.body?.initialTicketPriceToman || 0)));
        const initCapRaw = req.body?.initialTicketCapacity ? Math.max(1, Number(req.body.initialTicketCapacity)) : null;
        await db.insert(webinarTickets).values({
          organizationId: access.org.id,
          sessionId: created.id,
          titleFa: initTitleFa.slice(0, 100),
          titleEn: initTitleEn.slice(0, 100),
          descriptionFa:
            initPrice === 0 ? 'ثبت‌نام رایگان و دریافت کد ورود اختصاصی' : 'دسترسی کامل به وبینار زنده و فایل‌های جلسه',
          descriptionEn:
            initPrice === 0 ? 'Free pass with instant join code' : 'Full live webinar access and session materials',
          priceToman: initPrice,
          capacity: initCapRaw,
          isActive: true,
        });
      }

      await recordAuditEvent({
        organizationId: access.org.id,
        sessionId: created.id,
        actorUserId: user.id,
        actorEmail: user.email,
        action: 'session.created',
        targetType: 'session',
        targetId: created.id,
        metadata: { template, joinPolicy, maxParticipants },
      });

      void dispatchWebhookEvent(access.org.id, 'session.created', {
        sessionId: created.id,
        title: created.title,
        template: created.template,
      });

      res.status(201).json({ session: created });
    } catch (error) {
      console.error('Create session error:', error);
      res.status(500).json({ error: 'Unable to create session.' });
    }
  });

  app.post('/api/orgs/:orgId/sessions/:sessionId/close', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || !hasCap(access.role.capabilities, CAPABILITIES.SESSION_END)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }

      const [closed] = await db
        .update(sessions)
        .set({ status: 'closed', endedAt: new Date() })
        .where(and(eq(sessions.id, req.params['sessionId']), eq(sessions.organizationId, access.org.id)))
        .returning();

      if (!closed) {
        res.status(404).json({ error: 'Session not found' });
        return;
      }

      await db
        .update(invitations)
        .set({ revoked: true })
        .where(eq(invitations.sessionId, closed.id));

      await db
        .update(attendanceSegments)
        .set({ leftAt: new Date(), leaveReason: 'session_ended' })
        .where(and(eq(attendanceSegments.sessionId, closed.id), isNull(attendanceSegments.leftAt)));

      closeAllRoomSockets(closed.id);

      await recordAuditEvent({
        organizationId: access.org.id,
        sessionId: closed.id,
        actorUserId: user.id,
        actorEmail: user.email,
        action: 'session.closed',
        targetType: 'session',
        targetId: closed.id,
      });

      void dispatchWebhookEvent(access.org.id, 'session.ended', {
        sessionId: closed.id,
        endedAt: closed.endedAt,
      });

      res.json({ session: closed });
    } catch (error) {
      console.error('Close session error:', error);
      res.status(500).json({ error: 'Unable to close session.' });
    }
  });

  // Invitations
  app.get('/api/orgs/:orgId/sessions/:sessionId/invites', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const list = await db
        .select()
        .from(invitations)
        .where(and(eq(invitations.sessionId, req.params['sessionId']), eq(invitations.organizationId, access.org.id)))
        .orderBy(desc(invitations.createdAt));
      res.json({ invites: list });
    } catch (error) {
      console.error('List invites error:', error);
      res.status(500).json({ error: 'Failed to load invitations.' });
    }
  });

  app.post('/api/orgs/:orgId/sessions/:sessionId/invites', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || !hasCap(access.role.capabilities, CAPABILITIES.SESSION_MANAGE)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const [sessionRow] = await db
        .select({ id: sessions.id })
        .from(sessions)
        .where(and(eq(sessions.id, req.params['sessionId']), eq(sessions.organizationId, access.org.id)));
      if (!sessionRow) {
        res.status(404).json({ error: 'Session not found' });
        return;
      }
      const channel = ['link', 'email', 'sms', 'public_registration'].includes(req.body?.channel)
        ? String(req.body.channel)
        : 'email';
      const recipientEmail = req.body?.recipientEmail ? String(req.body.recipientEmail).trim().toLowerCase() : null;
      const recipientPhone = req.body?.recipientPhone ? String(req.body.recipientPhone).trim() : null;
      const recipientName = req.body?.recipientName ? String(req.body.recipientName).trim().slice(0, 120) : null;

      let deliveryStatus = 'ready';
      if (channel === 'sms') {
        deliveryStatus = process.env['SMS_PROVIDER_API_KEY'] ? 'dispatched' : 'adapter_unconfigured_link_issued';
      } else if (channel === 'email') {
        deliveryStatus = process.env['EMAIL_PROVIDER_API_KEY'] ? 'dispatched' : 'adapter_unconfigured_link_issued';
      }

      const [invite] = await db
        .insert(invitations)
        .values({
          organizationId: access.org.id,
          sessionId: req.params['sessionId'],
          token: crypto.randomBytes(18).toString('base64url'),
          recipientName,
          recipientEmail,
          recipientPhone,
          channel,
          deliveryStatus,
        })
        .returning();

      res.status(201).json({ invite });
    } catch (error) {
      console.error('Create invite error:', error);
      res.status(500).json({ error: 'Unable to create invitation.' });
    }
  });

  app.post('/api/orgs/:orgId/sessions/:sessionId/invites/:inviteId/revoke', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || !hasCap(access.role.capabilities, CAPABILITIES.SESSION_MANAGE)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      await db
        .update(invitations)
        .set({ revoked: true })
        .where(and(eq(invitations.id, req.params['inviteId']), eq(invitations.organizationId, access.org.id)));
      res.json({ ok: true });
    } catch (error) {
      console.error('Revoke invite error:', error);
      res.status(500).json({ error: 'Unable to revoke invitation.' });
    }
  });

  // Public / Authenticated Room Info & Join
  app.get('/api/rooms/:sessionId/info', async (req, res) => {
    try {
      const [sessionRow] = await db
        .select({
          id: sessions.id,
          title: sessions.title,
          description: sessions.description,
          template: sessions.template,
          joinPolicy: sessions.joinPolicy,
          maxParticipants: sessions.maxParticipants,
          guestEnabled: sessions.guestEnabled,
          publicRegistrationEnabled: sessions.publicRegistrationEnabled,
          waitingRoomEnabled: sessions.waitingRoomEnabled,
          status: sessions.status,
          orgName: organizations.name,
          orgLogoUrl: organizations.logoUrl,
          orgDisabled: organizations.emergencyDisabled,
        })
        .from(sessions)
        .innerJoin(organizations, eq(sessions.organizationId, organizations.id))
        .where(eq(sessions.id, req.params['sessionId']));

      if (!sessionRow) {
        res.status(404).json({ error: 'Session not found.' });
        return;
      }
      const ticketRows = await db
        .select({ id: webinarTickets.id, priceToman: webinarTickets.priceToman, isActive: webinarTickets.isActive })
        .from(webinarTickets)
        .where(and(eq(webinarTickets.sessionId, sessionRow.id), eq(webinarTickets.isActive, true)));
      res.json({
        room: {
          ...sessionRow,
          hasTickets: ticketRows.length > 0,
        },
      });
    } catch (error) {
      console.error('Room info error:', error);
      res.status(500).json({ error: 'Unable to inspect room.' });
    }
  });

  app.post('/api/rooms/:sessionId/join', rateLimit('room_join', 25, 60_000), optionalAuth, async (req: AuthRequest, res) => {
    try {
      const [sessionRow] = await db
        .select()
        .from(sessions)
        .where(eq(sessions.id, req.params['sessionId']));
      if (!sessionRow || sessionRow.status !== 'active') {
        res.status(404).json({ error: 'Session is closed or does not exist.' });
        return;
      }

      const [orgRow] = await db
        .select()
        .from(organizations)
        .where(eq(organizations.id, sessionRow.organizationId));
      if (!orgRow || orgRow.status !== 'active' || orgRow.emergencyDisabled) {
        res.status(403).json({ error: 'Workspace access is currently suspended.' });
        return;
      }

      const inviteToken = String(req.body?.inviteToken || '').trim();
      const ticketCode = String(req.body?.ticketCode || '').trim().toUpperCase();
      const password = String(req.body?.password || '').trim();
      const guestName = String(req.body?.displayName || '').trim().slice(0, 80);

      let userRecord = null;
      let access = null;
      if (req.user) {
        userRecord = await syncFirebaseUser({
          uid: req.user.uid,
          email: req.user.email || '',
          name: req.user.name,
          picture: req.user.picture,
        });
        access = await getOrgAccess(userRecord.id, sessionRow.organizationId);
      }

      // Check capacity
      const joinedList = await db
        .select({ id: sessionParticipants.id })
        .from(sessionParticipants)
        .where(and(eq(sessionParticipants.sessionId, sessionRow.id), eq(sessionParticipants.status, 'joined')));

      const isOrgHost = Boolean(
        userRecord &&
          (userRecord.id === sessionRow.hostUserId ||
            (access && hasCap(access.role.capabilities, CAPABILITIES.SESSION_MANAGE))),
      );

      if (!isOrgHost && joinedList.length >= sessionRow.maxParticipants) {
        res.status(403).json({ error: 'Room has reached its participant capacity.' });
        return;
      }

      // Validate webinar ticket code if provided
      let validRegistration: typeof webinarRegistrations.$inferSelect | null = null;
      if (ticketCode) {
        const [reg] = await db
          .select()
          .from(webinarRegistrations)
          .where(
            and(
              eq(webinarRegistrations.sessionId, sessionRow.id),
              eq(webinarRegistrations.ticketCode, ticketCode),
            ),
          );
        if (!reg || (reg.paymentStatus !== 'paid' && reg.paymentStatus !== 'free')) {
          res.status(403).json({ error: 'کد بلیط نامعتبر است یا پرداخت آن تایید نشده است.' });
          return;
        }
        validRegistration = reg;
        if (reg.checkinStatus !== 'checked_in') {
          await db
            .update(webinarRegistrations)
            .set({ checkinStatus: 'checked_in' })
            .where(eq(webinarRegistrations.id, reg.id));
        }
      }

      const isPermanentUser = Boolean(userRecord && !userRecord.isGuest);
      if (!isOrgHost) {
        if (sessionRow.joinPolicy === 'authenticated' && !isPermanentUser && !validRegistration) {
          res.status(401).json({ error: 'این جلسه نیاز به ورود با حساب کاربری دائمی دارد.' });
          return;
        }
        if (!isPermanentUser && !sessionRow.guestEnabled && !validRegistration) {
          res.status(401).json({ error: 'ورود مهمان برای این جلسه غیرفعال است.' });
          return;
        }
        if (sessionRow.joinPolicy === 'password' && !validRegistration) {
          if (!password || !sessionRow.passwordHash || !verifySecret(password, sessionRow.passwordHash)) {
            res.status(403).json({ error: 'Invalid room passcode.' });
            return;
          }
        }
        if (sessionRow.joinPolicy === 'invite_only') {
          let invited = Boolean(validRegistration);
          if (!invited && inviteToken) {
            const [inv] = await db
              .select()
              .from(invitations)
              .where(
                and(
                  eq(invitations.sessionId, sessionRow.id),
                  eq(invitations.token, inviteToken),
                  eq(invitations.revoked, false),
                ),
              );
            if (inv) invited = true;
          }
          if (!invited && access) invited = true;
          if (!invited) {
            res.status(403).json({ error: 'برای ورود به این جلسه کد دعوت یا بلیط معتبر لازم است.' });
            return;
          }
        }
      }

      const displayName = userRecord
        ? guestName || userRecord.displayName
        : guestName || validRegistration?.fullName || `مهمان ${Math.floor(100 + Math.random() * 900)}`;

      const role: 'host' | 'moderator' | 'participant' | 'guest' = isOrgHost
        ? 'host'
        : access?.role.key === 'moderator'
          ? 'moderator'
          : userRecord
            ? 'participant'
            : 'guest';

      const participantKey = userRecord ? `u_${userRecord.id}` : `g_${crypto.randomBytes(8).toString('hex')}`;
      const capabilities = isOrgHost
        ? Object.values(CAPABILITIES)
        : access?.role.capabilities ?? [];

      const initialStatus =
        !isOrgHost && (sessionRow.waitingRoomEnabled || sessionRow.joinPolicy === 'host_approval')
          ? 'waiting'
          : 'joined';

      // Reuse existing participant record if authenticated user re-enters
      let participantRow;
      if (userRecord) {
        const existing = await db
          .select()
          .from(sessionParticipants)
          .where(and(eq(sessionParticipants.sessionId, sessionRow.id), eq(sessionParticipants.userId, userRecord.id)));
        if (existing.length > 0) {
          if (existing[0].status === 'banned') {
            res.status(403).json({ error: 'You have been removed from this session.' });
            return;
          }
          const [updated] = await db
            .update(sessionParticipants)
            .set({
              displayName,
              role,
              roomCapabilities: capabilities,
              canDrawWhiteboard: isOrgHost || role === 'moderator' || existing[0].canDrawWhiteboard,
              // A participant the host removed must be admitted again, not re-enter straight away.
              status:
                existing[0].status === 'joined'
                  ? 'joined'
                  : existing[0].status === 'removed' && !isOrgHost
                    ? 'waiting'
                    : initialStatus,
            })
            .where(eq(sessionParticipants.id, existing[0].id))
            .returning();
          participantRow = updated;
        }
      }

      if (!participantRow) {
        const [inserted] = await db
          .insert(sessionParticipants)
          .values({
            sessionId: sessionRow.id,
            organizationId: sessionRow.organizationId,
            userId: userRecord?.id ?? null,
            guestId: userRecord ? null : participantKey,
            displayName,
            role,
            roomCapabilities: capabilities,
            status: initialStatus,
            canDrawWhiteboard: isOrgHost || role === 'moderator',
          })
          .returning();
        participantRow = inserted;
      }

      const resolvedParticipantKey = participantRow.userId
        ? `u_${participantRow.userId}`
        : participantRow.guestId || participantKey;
      const roomSessionId = crypto.randomUUID();
      registerActiveRoomSession(sessionRow.id, resolvedParticipantKey, roomSessionId);

      const roomToken = signRoomToken({
        sessionId: sessionRow.id,
        organizationId: sessionRow.organizationId,
        participantId: participantRow.id,
        participantKey: resolvedParticipantKey,
        roomSessionId,
        displayName: participantRow.displayName,
        role: participantRow.role as 'host' | 'moderator' | 'participant' | 'guest',
        capabilities: participantRow.roomCapabilities,
      });

      const participantWithKey = {
        ...participantRow,
        participantKey: resolvedParticipantKey,
        roomSessionId,
      };

      if (initialStatus === 'joined') {
        void dispatchWebhookEvent(sessionRow.organizationId, 'participant.joined', {
          sessionId: sessionRow.id,
          displayName: participantRow.displayName,
          role: participantRow.role,
        });
      }

      broadcastToRoom(sessionRow.id, 'participants:changed', {});

      res.json({
        roomToken,
        roomSessionId,
        participant: participantWithKey,
        session: {
          ...sessionRow,
          activeDocumentView: getRoomPresentationView(sessionRow.id, sessionRow),
        },
        organization: {
          id: orgRow.id,
          name: orgRow.name,
          logoUrl: orgRow.logoUrl,
        },
      });
    } catch (error) {
      console.error('Join room error:', error);
      res.status(500).json({ error: 'Failed to join session.' });
    }
  });

  // Explicit leave endpoint (supports standard fetch + navigator.sendBeacon keepalive)
  app.post('/api/rooms/:sessionId/leave', async (req, res) => {
    try {
      const headerToken = req.headers['x-room-token'];
      const bodyToken =
        req.body && typeof req.body === 'object' && typeof (req.body as Record<string, unknown>)['roomToken'] === 'string'
          ? String((req.body as Record<string, unknown>)['roomToken'])
          : '';
      const rawToken = Array.isArray(headerToken) ? headerToken[0] : headerToken || bodyToken;
      if (!rawToken) {
        res.status(401).json({ error: 'Missing room token' });
        return;
      }
      const verified = verifyRoomToken(rawToken);
      if (!verified || verified.sessionId !== req.params['sessionId']) {
        res.status(401).json({ error: 'Invalid or expired room token' });
        return;
      }
      await finalizeExplicitLeave(
        verified.sessionId,
        verified.participantId,
        verified.participantKey,
        verified.roomSessionId,
      );
      res.json({ ok: true });
    } catch (error) {
      console.error('Explicit room leave error:', error);
      res.status(500).json({ error: 'Unable to leave session.' });
    }
  });

  // ICE (STUN/TURN) servers for WebRTC. TURN credentials are only given to authenticated room members.
  app.get('/api/rooms/:sessionId/ice-servers', requireRoomToken, (req: RoomAuthedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const config = getIceConfiguration(req.roomUser!.participantKey);
    res.json({
      iceServers: config.iceServers,
      diagnostics: config.diagnostics,
      signaling: getSignalingArchitectureStatus(),
    });
  });

  // Live Room Full Snapshot
  app.get('/api/rooms/:sessionId/state', requireRoomToken, async (req: RoomAuthedRequest, res) => {
    try {
      const roomUser = req.roomUser!;
      const [sessionRow] = await db
        .select()
        .from(sessions)
        .where(eq(sessions.id, roomUser.sessionId));
      if (!sessionRow) {
        res.status(404).json({ error: 'Session not found' });
        return;
      }

      const [orgRow] = await db
        .select({ id: organizations.id, name: organizations.name, logoUrl: organizations.logoUrl })
        .from(organizations)
        .where(eq(organizations.id, sessionRow.organizationId));

      const participants = await db
        .select()
        .from(sessionParticipants)
        .where(eq(sessionParticipants.sessionId, sessionRow.id));

      const meRow = participants.find((p) => p.id === roomUser.participantId);
      if (!meRow || meRow.status === 'removed' || meRow.status === 'banned' || meRow.status === 'left') {
        res.status(403).json({ error: meRow?.status === 'left' ? 'Left session' : 'Access revoked' });
        return;
      }
      const me = {
        ...meRow,
        participantKey: meRow.userId ? `u_${meRow.userId}` : meRow.guestId || meRow.id,
        ...(roomUser.roomSessionId ? { roomSessionId: roomUser.roomSessionId } : {}),
      };

      const mediaStates = getOnlineMediaStates(sessionRow.id);
      const mappedParticipants = participants.map((p) => {
        const key = p.userId ? `u_${p.userId}` : p.guestId || p.id;
        const ms = mediaStates[key];
        return {
          ...p,
          participantKey: key,
          ...(ms ?? { isOnline: false, audioEnabled: false, videoEnabled: false, screenSharing: false }),
          connectionStatus: ms?.connectionStatus ?? (ms?.isOnline ? 'connected' : 'offline'),
        };
      });

      // If waiting in lobby, return minimal lobby state without leaking room content
      if (me.status === 'waiting') {
        res.json({
          session: {
            id: sessionRow.id,
            title: sessionRow.title,
            template: sessionRow.template,
            status: sessionRow.status,
          },
          organization: orgRow,
          me,
          waiting: true,
        });
        return;
      }

      const wbOps = await db
        .select()
        .from(whiteboardOperations)
        .where(eq(whiteboardOperations.sessionId, sessionRow.id))
        .orderBy(whiteboardOperations.seq, whiteboardOperations.createdAt, whiteboardOperations.id);

      const allChat = await db
        .select()
        .from(chatMessages)
        .where(eq(chatMessages.sessionId, sessionRow.id))
        .orderBy(chatMessages.createdAt);
      const visibleChat = allChat.filter(
        (m) =>
          !m.recipientKey ||
          m.recipientKey === roomUser.participantKey ||
          m.senderKey === roomUser.participantKey,
      );

      const qaList = await db
        .select()
        .from(qaQuestions)
        .where(eq(qaQuestions.sessionId, sessionRow.id))
        .orderBy(desc(qaQuestions.upvotes), qaQuestions.createdAt);

      const pollRows = await db
        .select()
        .from(polls)
        .where(eq(polls.sessionId, sessionRow.id))
        .orderBy(desc(polls.createdAt));
      const allResp = await db
        .select()
        .from(pollResponses)
        .where(eq(pollResponses.sessionId, sessionRow.id));

      const formattedPolls = pollRows.map((p) => {
        const resps = allResp.filter((r) => r.pollId === p.id);
        const counts = p.options.map((_, idx) =>
          resps.filter((r) => r.selectedIndexes.includes(idx)).length,
        );
        const myResp = resps.find((r) => r.respondentKey === roomUser.participantKey);
        return {
          ...p,
          counts,
          totalResponses: resps.length,
          mySelection: myResp?.selectedIndexes,
        };
      });

      const breakouts = await db
        .select()
        .from(breakoutRooms)
        .where(and(eq(breakoutRooms.sessionId, sessionRow.id), eq(breakoutRooms.status, 'open')));

      const assets = await db
        .select()
        .from(uploadedAssets)
        .where(
          and(
            eq(uploadedAssets.sessionId, sessionRow.id),
            roomUser.role === 'host'
              ? eq(uploadedAssets.organizationId, sessionRow.organizationId)
              : eq(uploadedAssets.visibility, 'room_shared'),
          ),
        )
        .orderBy(desc(uploadedAssets.createdAt));

      const activeRecs = await db
        .select()
        .from(recordings)
        .where(and(eq(recordings.sessionId, sessionRow.id), eq(recordings.status, 'recording')))
        .limit(1);

      const aiList = await db
        .select()
        .from(aiArtifacts)
        .where(and(eq(aiArtifacts.sessionId, sessionRow.id), eq(aiArtifacts.status, 'ready')))
        .orderBy(desc(aiArtifacts.createdAt));

      res.json({
        waiting: false,
        session: {
          ...sessionRow,
          activeDocumentView: getRoomPresentationView(sessionRow.id, sessionRow),
        },
        organization: orgRow,
        me,
        participants: mappedParticipants,
        whiteboardOps: wbOps,
        chat: visibleChat,
        qa: qaList,
        polls: formattedPolls,
        breakouts,
        assets,
        activeRecording: activeRecs[0] ?? null,
        aiArtifacts: roomUser.role === 'host' || roomUser.role === 'moderator' ? aiList : [],
      });
    } catch (error) {
      console.error('Room state error:', error);
      res.status(500).json({ error: 'Unable to fetch room state.' });
    }
  });

  // Live Room Moderation
  app.post('/api/rooms/:sessionId/moderate', requireRoomToken, async (req: RoomAuthedRequest, res) => {
    try {
      const roomUser = req.roomUser!;
      const isMod =
        roomUser.role === 'host' ||
        roomUser.role === 'moderator' ||
        roomUser.capabilities.includes(CAPABILITIES.ROOM_MUTE);
      if (!isMod) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }

      const action = String(req.body?.action || '');
      const targetParticipantId = String(req.body?.participantId || '');

      if (action === 'mute_all') {
        await db
          .update(sessionParticipants)
          .set({ micMutedByHost: true })
          .where(and(eq(sessionParticipants.sessionId, roomUser.sessionId), eq(sessionParticipants.role, 'participant')));
        broadcastToRoom(roomUser.sessionId, 'moderation:mute_all', {});
        broadcastToRoom(roomUser.sessionId, 'participants:changed', {});
        res.json({ ok: true });
        return;
      }

      if (action === 'switch_mode' && roomUser.role === 'host') {
        const mode = ['class', 'webinar', 'meeting', 'hybrid'].includes(String(req.body?.mode || ''))
          ? String(req.body.mode)
          : 'hybrid';
        await db.update(sessions).set({ template: mode }).where(eq(sessions.id, roomUser.sessionId));
        broadcastToRoom(roomUser.sessionId, 'session:updated', { template: mode });
        res.json({ ok: true, template: mode });
        return;
      }

      const [target] = await db
        .select()
        .from(sessionParticipants)
        .where(and(eq(sessionParticipants.id, targetParticipantId), eq(sessionParticipants.sessionId, roomUser.sessionId)));
      if (!target) {
        res.status(404).json({ error: 'Participant not found' });
        return;
      }
      const targetKey = target.userId ? `u_${target.userId}` : target.guestId || target.id;

      // Only the host may act on the host or on other moderators.
      if ((target.role === 'host' || target.role === 'moderator') && roomUser.role !== 'host') {
        res.status(403).json({ error: 'Only the host can moderate the host or other moderators.' });
        return;
      }

      if (action === 'admit') {
        await db.update(sessionParticipants).set({ status: 'joined' }).where(eq(sessionParticipants.id, target.id));
        broadcastToRoom(roomUser.sessionId, 'participants:changed', {});
      } else if (action === 'reject' || action === 'remove' || action === 'ban') {
        const nextStatus = action === 'ban' ? 'banned' : 'removed';
        await db.update(sessionParticipants).set({ status: nextStatus }).where(eq(sessionParticipants.id, target.id));
        await db
          .update(attendanceSegments)
          .set({ leftAt: new Date(), leaveReason: 'removed' })
          .where(
            and(
              eq(attendanceSegments.sessionId, roomUser.sessionId),
              eq(attendanceSegments.participantKey, targetKey),
              isNull(attendanceSegments.leftAt),
            ),
          );
        disconnectParticipant(roomUser.sessionId, targetKey, 'Removed by host');
        broadcastToRoom(roomUser.sessionId, 'participants:changed', {});
      } else if (action === 'toggle_mute') {
        await db
          .update(sessionParticipants)
          .set({ micMutedByHost: !target.micMutedByHost })
          .where(eq(sessionParticipants.id, target.id));
        sendToParticipant(roomUser.sessionId, targetKey, 'moderation:force_mute', { muted: !target.micMutedByHost });
        broadcastToRoom(roomUser.sessionId, 'participants:changed', {});
      } else if (action === 'toggle_cam') {
        await db
          .update(sessionParticipants)
          .set({ camDisabledByHost: !target.camDisabledByHost })
          .where(eq(sessionParticipants.id, target.id));
        sendToParticipant(roomUser.sessionId, targetKey, 'moderation:force_cam', { disabled: !target.camDisabledByHost });
        broadcastToRoom(roomUser.sessionId, 'participants:changed', {});
      } else if (action === 'lower_hand') {
        await db
          .update(sessionParticipants)
          .set({ handRaised: false, handRaisedAt: null })
          .where(eq(sessionParticipants.id, target.id));
        broadcastToRoom(roomUser.sessionId, 'participants:changed', {});
      } else if (action === 'toggle_whiteboard') {
        await db
          .update(sessionParticipants)
          .set({ canDrawWhiteboard: !target.canDrawWhiteboard })
          .where(eq(sessionParticipants.id, target.id));
        broadcastToRoom(roomUser.sessionId, 'participants:changed', {});
      }

      res.json({ ok: true });
    } catch (error) {
      console.error('Moderation error:', error);
      res.status(500).json({ error: 'Moderation action failed.' });
    }
  });

  // Room Files (MIME validated, private vs shared, short-lived signed download URLs)
  app.post('/api/rooms/:sessionId/files', requireRoomToken, upload.single('file'), async (req: RoomAuthedRequest, res) => {
    try {
      const roomUser = req.roomUser!;
      if (roomUser.role !== 'host' && !roomUser.capabilities.includes(CAPABILITIES.ROOM_UPLOAD_FILES)) {
        res.status(403).json({ error: 'Only authorized presenters can upload files.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'File missing' });
        return;
      }
      const check = detectAllowedMimeFromBuffer(req.file.buffer, req.file.mimetype);
      if (!check.valid) {
        res.status(400).json({ error: 'Unsupported or unsafe file signature. Upload PDF, PNG, JPEG, or WebP.' });
        return;
      }

      const [sessionRow] = await db.select().from(sessions).where(eq(sessions.id, roomUser.sessionId));
      if (!sessionRow) {
        res.status(404).json({ error: 'Session not found' });
        return;
      }

      ensureStorageDir('assets');
      const safeKey = path.join('assets', `${Date.now()}-${crypto.randomBytes(6).toString('hex')}-${path.basename(req.file.originalname).replace(/[^a-zA-Z0-9._-]/g, '_')}`);
      const fullPath = resolveSafeStoragePath(safeKey);
      await fs.promises.writeFile(fullPath, req.file.buffer, { flag: 'wx' });

      const visibility = req.body?.visibility === 'private' ? 'private' : 'room_shared';
      const allowDownload = req.body?.allowDownload === 'true' || req.body?.allowDownload === true;

      let asset: typeof uploadedAssets.$inferSelect | undefined;
      try {
        const inserted = await db
          .insert(uploadedAssets)
          .values({
            organizationId: roomUser.organizationId,
            sessionId: roomUser.sessionId,
            uploaderUserId: sessionRow.hostUserId,
            filename: req.file.originalname,
            mimeType: check.mime,
            sizeBytes: req.file.size,
            storageKey: safeKey,
            visibility,
            allowDownload,
          })
          .returning();
        asset = inserted[0];
      } catch (error) {
        // Do not leave an orphaned PDF in the storage volume when metadata fails.
        await fs.promises.unlink(fullPath).catch(() => undefined);
        throw error;
      }
      if (!asset) {
        await fs.promises.unlink(fullPath).catch(() => undefined);
        throw new Error('Uploaded file metadata was not returned by the database.');
      }

      broadcastToRoom(roomUser.sessionId, 'assets:changed', {});
      res.status(201).json({ asset });
    } catch (error) {
      console.error('Upload room file error:', error);
      res.status(500).json({ error: 'File upload failed.' });
    }
  });

  app.get('/api/rooms/:sessionId/files/:assetId/view-url', requireRoomToken, async (req: RoomAuthedRequest, res) => {
    try {
      const roomUser = req.roomUser!;
      const [asset] = await db
        .select()
        .from(uploadedAssets)
        .where(and(eq(uploadedAssets.id, req.params['assetId']), eq(uploadedAssets.sessionId, roomUser.sessionId)));
      if (!asset) {
        res.status(404).json({ error: 'Asset not found' });
        return;
      }
      if (asset.visibility === 'private' && roomUser.role !== 'host') {
        res.status(403).json({ error: 'Private asset' });
        return;
      }
      // Preview access is deliberately separate from the download permission.
      // The browser must be able to read a shared PDF to present it, even when
      // the host has disabled the normal Download button.
      const token = signDownloadToken('asset', asset.id, asset.organizationId, 14400, true);
      res.json({ url: `/api/downloads/${token}` });
    } catch (error) {
      console.error('Asset preview URL error:', error);
      res.status(500).json({ error: 'Unable to issue preview URL.' });
    }
  });

  app.get('/api/rooms/:sessionId/files/:assetId/signed-url', requireRoomToken, async (req: RoomAuthedRequest, res) => {
    try {
      const roomUser = req.roomUser!;
      const [asset] = await db
        .select()
        .from(uploadedAssets)
        .where(and(eq(uploadedAssets.id, req.params['assetId']), eq(uploadedAssets.sessionId, roomUser.sessionId)));
      if (!asset) {
        res.status(404).json({ error: 'Asset not found' });
        return;
      }
      if (asset.visibility === 'private' && roomUser.role !== 'host') {
        res.status(403).json({ error: 'Private asset' });
        return;
      }
      const isHost = roomUser.role === 'host';
      if (!asset.allowDownload && !isHost) {
        res.status(403).json({ error: 'Host has disabled downloads for this file.' });
        return;
      }
      const token = signDownloadToken('asset', asset.id, asset.organizationId, 600, isHost);
      res.json({ url: `/api/downloads/${token}` });
    } catch (error) {
      console.error('Signed URL error:', error);
      res.status(500).json({ error: 'Unable to issue download URL.' });
    }
  });

  app.get('/api/downloads/:token', async (req, res) => {
    try {
      const verified = verifyDownloadToken(req.params['token']);
      if (!verified) {
        res.status(403).json({ error: 'Download link expired or invalid.' });
        return;
      }
      if (verified.resourceType === 'asset') {
        const [asset] = await db
          .select()
          .from(uploadedAssets)
          .where(and(eq(uploadedAssets.id, verified.resourceId), eq(uploadedAssets.organizationId, verified.organizationId)));
        if (!asset) {
          res.status(404).end();
          return;
        }
        if (!asset.allowDownload && verified.allowDownloadOverride !== true) {
          res.status(403).json({ error: 'Host has disabled downloads for this file.' });
          return;
        }
        const full = resolveSafeStoragePath(asset.storageKey);
        if (!fs.existsSync(full)) {
          res.status(404).end();
          return;
        }
        res.setHeader('Content-Type', asset.mimeType);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
        res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(asset.filename)}`);
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('Accept-Ranges', 'bytes');
        res.sendFile(full);
        return;
      }

      const [rec] = await db
        .select()
        .from(recordings)
        .where(and(eq(recordings.id, verified.resourceId), eq(recordings.organizationId, verified.organizationId)));
      if (!rec || !rec.storageKey || rec.status !== 'ready') {
        res.status(404).end();
        return;
      }
      const full = resolveSafeStoragePath(rec.storageKey);
      if (!fs.existsSync(full)) {
        res.status(404).end();
        return;
      }
      const isMp4 = rec.mimeType.includes('mp4') || rec.storageKey.toLowerCase().endsWith('.mp4');
      const ext = isMp4 ? 'mp4' : 'webm';
      res.setHeader('Content-Type', isMp4 ? 'video/mp4' : rec.mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', `attachment; filename="recording-${rec.id}.${ext}"`);
      res.sendFile(full);
    } catch (error) {
      console.error('Download handler error:', error);
      res.status(500).end();
    }
  });

  // Q&A
  app.post('/api/rooms/:sessionId/qa', requireRoomToken, async (req: RoomAuthedRequest, res) => {
    try {
      const roomUser = req.roomUser!;
      const questionText = String(req.body?.questionText || '').trim().slice(0, 600);
      if (!questionText) {
        res.status(400).json({ error: 'Question cannot be empty' });
        return;
      }
      const isAnonymous = Boolean(req.body?.isAnonymous);
      const [created] = await db
        .insert(qaQuestions)
        .values({
          organizationId: roomUser.organizationId,
          sessionId: roomUser.sessionId,
          authorKey: roomUser.participantKey,
          authorName: isAnonymous ? 'ناشناس' : roomUser.displayName,
          isAnonymous,
          questionText,
          status: roomUser.role === 'host' ? 'approved' : 'pending',
        })
        .returning();
      broadcastToRoom(roomUser.sessionId, 'qa:changed', {});
      res.status(201).json({ item: created });
    } catch (error) {
      console.error('Q&A submit error:', error);
      res.status(500).json({ error: 'Unable to submit question.' });
    }
  });

  app.patch('/api/rooms/:sessionId/qa/:qaId', requireRoomToken, async (req: RoomAuthedRequest, res) => {
    try {
      const roomUser = req.roomUser!;
      if (req.body?.action === 'upvote') {
        await db
          .update(qaQuestions)
          .set({ upvotes: sql`${qaQuestions.upvotes} + 1` })
          .where(and(eq(qaQuestions.id, req.params['qaId']), eq(qaQuestions.sessionId, roomUser.sessionId)));
        broadcastToRoom(roomUser.sessionId, 'qa:changed', {});
        res.json({ ok: true });
        return;
      }

      if (roomUser.role !== 'host' && roomUser.role !== 'moderator') {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const patch: Partial<typeof qaQuestions.$inferInsert> = {};
      if (['approved', 'answered', 'dismissed'].includes(req.body?.status)) patch.status = String(req.body.status);
      if (typeof req.body?.answerText === 'string') patch.answerText = req.body.answerText.slice(0, 1000);
      await db
        .update(qaQuestions)
        .set(patch)
        .where(and(eq(qaQuestions.id, req.params['qaId']), eq(qaQuestions.sessionId, roomUser.sessionId)));
      broadcastToRoom(roomUser.sessionId, 'qa:changed', {});
      res.json({ ok: true });
    } catch (error) {
      console.error('Q&A update error:', error);
      res.status(500).json({ error: 'Unable to update question.' });
    }
  });

  // Polls & Quick Quizzes
  app.post('/api/rooms/:sessionId/polls', requireRoomToken, async (req: RoomAuthedRequest, res) => {
    try {
      const roomUser = req.roomUser!;
      if (roomUser.role !== 'host' && roomUser.role !== 'moderator') {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const question = String(req.body?.question || '').trim().slice(0, 400);
      const options = Array.isArray(req.body?.options)
        ? req.body.options.map((o: unknown) => String(o).trim()).filter(Boolean)
        : [];
      if (!question || options.length < 2) {
        res.status(400).json({ error: 'Question and at least 2 options are required.' });
        return;
      }
      const [created] = await db
        .insert(polls)
        .values({
          organizationId: roomUser.organizationId,
          sessionId: roomUser.sessionId,
          question,
          options,
          allowMultiple: Boolean(req.body?.allowMultiple),
          isQuiz: Boolean(req.body?.isQuiz),
          correctOptionIndex:
            typeof req.body?.correctOptionIndex === 'number' ? req.body.correctOptionIndex : null,
          timerSeconds: typeof req.body?.timerSeconds === 'number' ? req.body.timerSeconds : null,
        })
        .returning();
      broadcastToRoom(roomUser.sessionId, 'polls:changed', {});
      res.status(201).json({ poll: created });
    } catch (error) {
      console.error('Create poll error:', error);
      res.status(500).json({ error: 'Unable to create poll.' });
    }
  });

  app.post('/api/rooms/:sessionId/polls/:pollId/vote', requireRoomToken, async (req: RoomAuthedRequest, res) => {
    try {
      const roomUser = req.roomUser!;
      const [poll] = await db
        .select()
        .from(polls)
        .where(and(eq(polls.id, req.params['pollId']), eq(polls.sessionId, roomUser.sessionId)));
      if (!poll || poll.status !== 'open') {
        res.status(400).json({ error: 'Poll is closed.' });
        return;
      }
      const selectedIndexes = Array.isArray(req.body?.selectedIndexes)
        ? req.body.selectedIndexes.map(Number).filter((n: number) => n >= 0 && n < poll.options.length)
        : [];
      if (selectedIndexes.length === 0) {
        res.status(400).json({ error: 'Select at least one option.' });
        return;
      }

      const existing = await db
        .select()
        .from(pollResponses)
        .where(
          and(
            eq(pollResponses.pollId, poll.id),
            eq(pollResponses.respondentKey, roomUser.participantKey),
          ),
        );
      if (existing.length > 0) {
        await db
          .update(pollResponses)
          .set({ selectedIndexes })
          .where(eq(pollResponses.id, existing[0].id));
      } else {
        await db.insert(pollResponses).values({
          organizationId: roomUser.organizationId,
          sessionId: roomUser.sessionId,
          pollId: poll.id,
          respondentKey: roomUser.participantKey,
          respondentName: roomUser.displayName,
          selectedIndexes,
        });
      }
      broadcastToRoom(roomUser.sessionId, 'polls:changed', {});
      res.json({ ok: true });
    } catch (error) {
      console.error('Vote error:', error);
      res.status(500).json({ error: 'Vote failed.' });
    }
  });

  app.post('/api/rooms/:sessionId/polls/:pollId/close', requireRoomToken, async (req: RoomAuthedRequest, res) => {
    try {
      const roomUser = req.roomUser!;
      if (roomUser.role !== 'host' && roomUser.role !== 'moderator') {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      await db
        .update(polls)
        .set({ status: 'closed' })
        .where(and(eq(polls.id, req.params['pollId']), eq(polls.sessionId, roomUser.sessionId)));
      broadcastToRoom(roomUser.sessionId, 'polls:changed', {});
      res.json({ ok: true });
    } catch (error) {
      console.error('Close poll error:', error);
      res.status(500).json({ error: 'Unable to close poll.' });
    }
  });

  // Breakout Rooms
  app.post('/api/rooms/:sessionId/breakouts', requireRoomToken, async (req: RoomAuthedRequest, res) => {
    try {
      const roomUser = req.roomUser!;
      if (roomUser.role !== 'host' && !roomUser.capabilities.includes(CAPABILITIES.ROOM_MANAGE_BREAKOUTS)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const settings = await ensurePlatformSettings();
      if (!settings.featureFlags.breakoutRooms) {
        res.status(403).json({ error: 'اتاق‌های گروهی در تنظیمات پلتفرم غیرفعال شده است.' });
        return;
      }
      const { plan } = await getOrgPlanEntitlements(roomUser.organizationId);
      if (!plan.breakoutAllowed) {
        res.status(402).json({ error: 'Breakout rooms require Pro or Institute plan.', upgradeRequired: true });
        return;
      }
      const names = Array.isArray(req.body?.names) ? req.body.names.map(String) : ['اتاق گروهی ۱', 'اتاق گروهی ۲'];
      const created = await db
        .insert(breakoutRooms)
        .values(
          names.slice(0, 12).map((name: string) => ({
            organizationId: roomUser.organizationId,
            sessionId: roomUser.sessionId,
            name: name.trim().slice(0, 60) || 'Breakout',
            status: 'open',
          })),
        )
        .returning();

      if (req.body?.autoAssign) {
        const parts = await db
          .select()
          .from(sessionParticipants)
          .where(
            and(
              eq(sessionParticipants.sessionId, roomUser.sessionId),
              eq(sessionParticipants.status, 'joined'),
            ),
          );
        const learners = parts.filter((p) => p.role !== 'host');
        for (let i = 0; i < learners.length; i++) {
          const targetRoom = created[i % created.length];
          await db
            .update(sessionParticipants)
            .set({ breakoutRoomId: targetRoom.id })
            .where(eq(sessionParticipants.id, learners[i].id));
        }
      }

      broadcastToRoom(roomUser.sessionId, 'breakouts:changed', {});
      broadcastToRoom(roomUser.sessionId, 'breakout:sync', { action: 'created' });
      broadcastToRoom(roomUser.sessionId, 'participants:changed', {});
      res.status(201).json({ breakouts: created });
    } catch (error) {
      console.error('Create breakouts error:', error);
      res.status(500).json({ error: 'Unable to create breakout rooms.' });
    }
  });

  app.post('/api/rooms/:sessionId/breakouts/assign', requireRoomToken, async (req: RoomAuthedRequest, res) => {
    try {
      const roomUser = req.roomUser!;
      const participantId = String(req.body?.participantId || '');
      const breakoutRoomId = req.body?.breakoutRoomId ? String(req.body.breakoutRoomId) : null;
      const isSelfReturn = !breakoutRoomId && participantId === roomUser.participantId;
      if (!isSelfReturn && roomUser.role !== 'host' && roomUser.role !== 'moderator') {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      if (breakoutRoomId) {
        const [targetRoom] = await db
          .select({ id: breakoutRooms.id })
          .from(breakoutRooms)
          .where(and(eq(breakoutRooms.id, breakoutRoomId), eq(breakoutRooms.sessionId, roomUser.sessionId)));
        if (!targetRoom) {
          res.status(404).json({ error: 'Breakout room not found in this session' });
          return;
        }
      }
      const [updatedParticipant] = await db
        .update(sessionParticipants)
        .set({ breakoutRoomId })
        .where(and(eq(sessionParticipants.id, participantId), eq(sessionParticipants.sessionId, roomUser.sessionId)))
        .returning();
      if (updatedParticipant) {
        const targetKey = updatedParticipant.userId
          ? `u_${updatedParticipant.userId}`
          : updatedParticipant.guestId || updatedParticipant.id;
        broadcastToRoom(roomUser.sessionId, 'breakout:sync', {
          action: 'assigned',
          participantId,
          participantKey: targetKey,
          breakoutRoomId,
        });
      }
      broadcastToRoom(roomUser.sessionId, 'participants:changed', {});
      res.json({ ok: true });
    } catch (error) {
      console.error('Breakout assign error:', error);
      res.status(500).json({ error: 'Unable to move participant.' });
    }
  });

  app.post('/api/rooms/:sessionId/breakouts/broadcast', requireRoomToken, async (req: RoomAuthedRequest, res) => {
    try {
      const roomUser = req.roomUser!;
      if (roomUser.role !== 'host' && roomUser.role !== 'moderator') {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const message = String(req.body?.message || '').trim().slice(0, 400);
      if (!message) {
        res.status(400).json({ error: 'Broadcast message cannot be empty.' });
        return;
      }
      broadcastToRoom(roomUser.sessionId, 'breakout:announcement', { message });
      res.json({ ok: true });
    } catch (error) {
      console.error('Breakout broadcast error:', error);
      res.status(500).json({ error: 'Failed to broadcast message.' });
    }
  });

  app.post('/api/rooms/:sessionId/breakouts/help', requireRoomToken, async (req: RoomAuthedRequest, res) => {
    try {
      const roomUser = req.roomUser!;
      const breakoutRoomId = String(req.body?.breakoutRoomId || '');
      if (!breakoutRoomId) {
        res.status(400).json({ error: 'breakoutRoomId required' });
        return;
      }
      await db
        .update(breakoutRooms)
        .set({ helpRequested: true })
        .where(and(eq(breakoutRooms.id, breakoutRoomId), eq(breakoutRooms.sessionId, roomUser.sessionId)));
      broadcastToRoom(roomUser.sessionId, 'breakouts:changed', {});
      res.json({ ok: true });
    } catch (error) {
      console.error('Breakout help error:', error);
      res.status(500).json({ error: 'Unable to request help.' });
    }
  });

  app.post('/api/rooms/:sessionId/breakouts/close', requireRoomToken, async (req: RoomAuthedRequest, res) => {
    try {
      const roomUser = req.roomUser!;
      if (roomUser.role !== 'host' && roomUser.role !== 'moderator') {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      await db
        .update(breakoutRooms)
        .set({ status: 'closed', helpRequested: false })
        .where(eq(breakoutRooms.sessionId, roomUser.sessionId));
      await db
        .update(sessionParticipants)
        .set({ breakoutRoomId: null })
        .where(eq(sessionParticipants.sessionId, roomUser.sessionId));
      broadcastToRoom(roomUser.sessionId, 'breakouts:changed', {});
      broadcastToRoom(roomUser.sessionId, 'breakout:sync', { action: 'closed' });
      broadcastToRoom(roomUser.sessionId, 'participants:changed', {});
      res.json({ ok: true });
    } catch (error) {
      console.error('Close breakouts error:', error);
      res.status(500).json({ error: 'Unable to close breakout rooms.' });
    }
  });

  // Manual Recording
  app.post('/api/rooms/:sessionId/recording/start', requireRoomToken, async (req: RoomAuthedRequest, res) => {
    try {
      const roomUser = req.roomUser!;
      if (roomUser.role !== 'host' && !roomUser.capabilities.includes(CAPABILITIES.RECORDING_START_STOP)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const settings = await ensurePlatformSettings();
      if (!settings.featureFlags.recording) {
        res.status(403).json({ error: 'ضبط جلسات در تنظیمات پلتفرم غیرفعال شده است.' });
        return;
      }
      const { plan } = await getOrgPlanEntitlements(roomUser.organizationId);
      if (!plan.recordingAllowed) {
        res.status(402).json({ error: 'Manual recording requires Pro or Institute plan.', upgradeRequired: true });
        return;
      }

      const [sessionRow] = await db.select().from(sessions).where(eq(sessions.id, roomUser.sessionId));
      if (!sessionRow) {
        res.status(404).json({ error: 'Session not found' });
        return;
      }

      const retentionUntil = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);
      const [rec] = await db
        .insert(recordings)
        .values({
          organizationId: roomUser.organizationId,
          sessionId: roomUser.sessionId,
          startedByUserId: sessionRow.hostUserId,
          captureMode: String(req.body?.captureMode || 'stage_audio_video'),
          mimeType: 'video/mp4',
          status: 'recording',
          retentionUntil,
        })
        .returning();

      broadcastToRoom(roomUser.sessionId, 'recording:changed', { activeRecording: rec });
      res.status(201).json({ recording: rec });
    } catch (error) {
      console.error('Start recording error:', error);
      res.status(500).json({ error: 'Unable to start recording.' });
    }
  });

  app.post(
    '/api/rooms/:sessionId/recording/stop',
    requireRoomToken,
    recordingUpload.single('media'),
    async (req: RoomAuthedRequest, res) => {
      try {
        const roomUser = req.roomUser!;
        if (roomUser.role !== 'host' && !roomUser.capabilities.includes(CAPABILITIES.RECORDING_START_STOP)) {
          res.status(403).json({ error: 'Forbidden' });
          return;
        }
        const recordingId = String(req.body?.recordingId || '');
        if (!isUuidString(recordingId)) {
          res.status(400).json({ error: 'Invalid recordingId' });
          return;
        }
        const durationSeconds = Math.max(1, Number(req.body?.durationSeconds || 1));

        const [rec] = await db
          .select()
          .from(recordings)
          .where(and(eq(recordings.id, recordingId), eq(recordings.sessionId, roomUser.sessionId)));
        if (!rec) {
          res.status(404).json({ error: 'Recording not found' });
          return;
        }

        if (!req.file || req.file.size === 0) {
          const [failed] = await db
            .update(recordings)
            .set({
              status: 'failed',
              failureReason: 'No captured media stream received from browser capture pipeline.',
            })
            .where(eq(recordings.id, rec.id))
            .returning();
          broadcastToRoom(roomUser.sessionId, 'recording:changed', { activeRecording: null });
          res.json({ recording: failed });
          return;
        }

        ensureStorageDir('recordings');
        const storageKey = path.join('recordings', `${rec.id}.mp4`);
        const fullMp4Path = resolveSafeStoragePath(storageKey);

        const { sizeBytes } = await transcodeVideoBufferToMp4(req.file.buffer, rec.id, fullMp4Path);

        const [ready] = await db
          .update(recordings)
          .set({
            status: 'ready',
            storageKey,
            mimeType: 'video/mp4',
            durationSeconds,
            sizeBytes,
          })
          .where(eq(recordings.id, rec.id))
          .returning();

        broadcastToRoom(roomUser.sessionId, 'recording:changed', { activeRecording: null });
        void dispatchWebhookEvent(roomUser.organizationId, 'recording.ready', {
          recordingId: ready.id,
          sessionId: ready.sessionId,
          durationSeconds: ready.durationSeconds,
          mimeType: 'video/mp4',
        });

        res.json({ recording: ready });
      } catch (error) {
        console.error('Stop recording error:', error);
        res.status(500).json({ error: 'Failed to finalize MP4 recording.' });
      }
    },
  );

  // Organization Recordings Library
  app.get('/api/orgs/:orgId/recordings', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || !hasCap(access.role.capabilities, CAPABILITIES.RECORDING_DOWNLOAD)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const rows = await db
        .select({
          recording: recordings,
          sessionTitle: sessions.title,
        })
        .from(recordings)
        .innerJoin(sessions, eq(recordings.sessionId, sessions.id))
        .where(and(eq(recordings.organizationId, access.org.id)))
        .orderBy(desc(recordings.createdAt));

      res.json({
        recordings: rows
          .filter((r) => r.recording.status !== 'deleted')
          .map((r) => ({ ...r.recording, sessionTitle: r.sessionTitle })),
      });
    } catch (error) {
      console.error('Fetch recordings error:', error);
      res.status(500).json({ error: 'Unable to load recordings.' });
    }
  });

  app.get('/api/orgs/:orgId/recordings/:recId/download-url', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || !hasCap(access.role.capabilities, CAPABILITIES.RECORDING_DOWNLOAD)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const [rec] = await db
        .select()
        .from(recordings)
        .where(and(eq(recordings.id, req.params['recId']), eq(recordings.organizationId, access.org.id)));
      if (!rec || rec.status !== 'ready') {
        res.status(404).json({ error: 'Recording not ready' });
        return;
      }
      await recordAuditEvent({
        organizationId: access.org.id,
        sessionId: rec.sessionId,
        actorUserId: user.id,
        actorEmail: user.email,
        action: 'recording.downloaded',
        targetType: 'recording',
        targetId: rec.id,
      });
      const token = signDownloadToken('recording', rec.id, access.org.id, 300);
      res.json({ url: `/api/downloads/${token}` });
    } catch (error) {
      console.error('Recording signed URL error:', error);
      res.status(500).json({ error: 'Unable to issue signed download link.' });
    }
  });

  app.delete('/api/orgs/:orgId/recordings/:recId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || !hasCap(access.role.capabilities, CAPABILITIES.RECORDING_DOWNLOAD)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const [rec] = await db
        .select()
        .from(recordings)
        .where(and(eq(recordings.id, req.params['recId']), eq(recordings.organizationId, access.org.id)));
      if (rec?.storageKey) {
        const full = resolveSafeStoragePath(rec.storageKey);
        if (fs.existsSync(full)) fs.unlinkSync(full);
      }
      await db.update(recordings).set({ status: 'deleted', storageKey: null }).where(eq(recordings.id, req.params['recId']));
      await recordAuditEvent({
        organizationId: access.org.id,
        actorUserId: user.id,
        actorEmail: user.email,
        action: 'recording.deleted',
        targetType: 'recording',
        targetId: req.params['recId'],
      });
      res.json({ ok: true });
    } catch (error) {
      console.error('Delete recording error:', error);
      res.status(500).json({ error: 'Unable to delete recording.' });
    }
  });

  // Consent-based Gemini AI Capabilities
  app.post('/api/rooms/:sessionId/ai/consent', requireRoomToken, async (req: RoomAuthedRequest, res) => {
    try {
      const roomUser = req.roomUser!;
      if (roomUser.role !== 'host' && !roomUser.capabilities.includes(CAPABILITIES.AI_ENABLE)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const enabled = Boolean(req.body?.enabled);
      await db
        .update(sessions)
        .set({ aiConsentEnabled: enabled, aiConsentAt: enabled ? new Date() : null })
        .where(eq(sessions.id, roomUser.sessionId));
      broadcastToRoom(roomUser.sessionId, 'ai:consent_changed', { enabled });
      res.json({ enabled });
    } catch (error) {
      console.error('AI consent toggle error:', error);
      res.status(500).json({ error: 'Failed to update AI consent.' });
    }
  });

  app.post(
    '/api/rooms/:sessionId/ai/transcribe',
    requireRoomToken,
    upload.single('audio'),
    async (req: RoomAuthedRequest, res) => {
      try {
        const roomUser = req.roomUser!;
        if (roomUser.role !== 'host' && !roomUser.capabilities.includes(CAPABILITIES.AI_ENABLE)) {
          res.status(403).json({ error: 'Forbidden' });
          return;
        }
        const [sessionRow] = await db.select().from(sessions).where(eq(sessions.id, roomUser.sessionId));
        if (!sessionRow || !sessionRow.aiConsentEnabled) {
          res.status(403).json({ error: 'Explicit host AI consent must be enabled first.' });
          return;
        }
        if (!req.file) {
          res.status(400).json({ error: 'Audio recording file is required.' });
          return;
        }

        const locale = req.body?.locale === 'en' ? 'en' : 'fa';
        try {
          const result = await transcribeAudioWithGemini({
            base64Audio: req.file.buffer.toString('base64'),
            mimeType: req.file.mimetype || 'audio/webm',
            locale,
          });
          const [artifact] = await db
            .insert(aiArtifacts)
            .values({
              organizationId: roomUser.organizationId,
              sessionId: roomUser.sessionId,
              artifactType: 'transcript',
              provider: 'google_genai',
              modelId: result.modelId,
              status: 'ready',
              contentJson: { segments: result.segments, fullText: result.fullText, machineGenerated: true },
              createdByUserId: sessionRow.hostUserId,
            })
            .returning();
          res.json({ artifact });
        } catch (aiErr: unknown) {
          const message = aiErr instanceof Error ? aiErr.message : 'Transcription provider failed';
          await db.insert(aiArtifacts).values({
            organizationId: roomUser.organizationId,
            sessionId: roomUser.sessionId,
            artifactType: 'transcript',
            provider: 'google_genai',
            modelId: 'gemini-3.5-transcribe',
            status: 'failed',
            contentJson: {},
            errorMessage: message,
            createdByUserId: sessionRow.hostUserId,
          });
          res.status(502).json({ error: message });
        }
      } catch (error) {
        console.error('AI transcribe route error:', error);
        res.status(500).json({ error: 'Transcription request failed.' });
      }
    },
  );

  app.post('/api/rooms/:sessionId/ai/analyze', requireRoomToken, async (req: RoomAuthedRequest, res) => {
    try {
      const settings = await ensurePlatformSettings();
      if (!settings.featureFlags.aiFeatures) {
        res.status(403).json({ error: 'قابلیت‌های هوش مصنوعی در تنظیمات پلتفرم غیرفعال شده است.' });
        return;
      }
      const roomUser = req.roomUser!;
      if (roomUser.role !== 'host' && !roomUser.capabilities.includes(CAPABILITIES.AI_ENABLE)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const [sessionRow] = await db.select().from(sessions).where(eq(sessions.id, roomUser.sessionId));
      if (!sessionRow || !sessionRow.aiConsentEnabled) {
        res.status(403).json({ error: 'Explicit host AI consent must be enabled before analysis.' });
        return;
      }

      const transcriptRows = await db
        .select()
        .from(aiArtifacts)
        .where(
          and(
            eq(aiArtifacts.sessionId, roomUser.sessionId),
            eq(aiArtifacts.artifactType, 'transcript'),
            eq(aiArtifacts.status, 'ready'),
          ),
        )
        .orderBy(desc(aiArtifacts.createdAt))
        .limit(1);

      const manualNotes = String(req.body?.transcriptOverride || '');
      const transcriptText = manualNotes || String(transcriptRows[0]?.contentJson?.['fullText'] || '');

      const chatRows = await db
        .select()
        .from(chatMessages)
        .where(and(eq(chatMessages.sessionId, roomUser.sessionId), eq(chatMessages.deleted, false), isNull(chatMessages.recipientKey)));

      const qaRows = await db
        .select()
        .from(qaQuestions)
        .where(eq(qaQuestions.sessionId, roomUser.sessionId));

      const locale = req.body?.locale === 'en' ? 'en' : 'fa';

      try {
        const result = await analyzeSessionWithGemini({
          sessionTitle: sessionRow.title,
          sessionTemplate: sessionRow.template,
          transcriptText,
          chatLines: chatRows.map((c) => `${c.senderName}: ${c.body}`),
          qaItems: qaRows.map((q) => ({ question: q.questionText, status: q.status, answer: q.answerText })),
          locale,
        });

        const [artifact] = await db
          .insert(aiArtifacts)
          .values({
            organizationId: roomUser.organizationId,
            sessionId: roomUser.sessionId,
            artifactType: 'summary',
            provider: 'google_genai',
            modelId: result.modelId,
            status: 'ready',
            contentJson: { ...result.data, machineGenerated: true },
            createdByUserId: sessionRow.hostUserId,
          })
          .returning();

        res.json({ artifact });
      } catch (aiErr: unknown) {
        const message = aiErr instanceof Error ? aiErr.message : 'AI analysis provider error';
        await db.insert(aiArtifacts).values({
          organizationId: roomUser.organizationId,
          sessionId: roomUser.sessionId,
          artifactType: 'summary',
          provider: 'google_genai',
          modelId: 'gemini-4-hydrogen',
          status: 'failed',
          contentJson: {},
          errorMessage: message,
          createdByUserId: sessionRow.hostUserId,
        });
        res.status(502).json({ error: message });
      }
    } catch (error) {
      console.error('AI analyze route error:', error);
      res.status(500).json({ error: 'Unable to run AI analysis.' });
    }
  });

  app.get('/api/orgs/:orgId/ai/artifacts', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || !hasCap(access.role.capabilities, CAPABILITIES.AI_VIEW)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const q = String(req.query['q'] || '').trim().toLowerCase();
      const rows = await db
        .select({
          artifact: aiArtifacts,
          sessionTitle: sessions.title,
        })
        .from(aiArtifacts)
        .innerJoin(sessions, eq(aiArtifacts.sessionId, sessions.id))
        .where(and(eq(aiArtifacts.organizationId, access.org.id), eq(aiArtifacts.status, 'ready')))
        .orderBy(desc(aiArtifacts.createdAt));

      const filtered = q
        ? rows.filter(
            (r) =>
              r.sessionTitle.toLowerCase().includes(q) ||
              JSON.stringify(r.artifact.contentJson).toLowerCase().includes(q),
          )
        : rows;

      res.json({ artifacts: filtered.map((r) => ({ ...r.artifact, sessionTitle: r.sessionTitle })) });
    } catch (error) {
      console.error('AI search error:', error);
      res.status(500).json({ error: 'Failed to search AI artifacts.' });
    }
  });

  app.delete('/api/orgs/:orgId/ai/:artifactId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || !hasCap(access.role.capabilities, CAPABILITIES.AI_DELETE)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      await db
        .update(aiArtifacts)
        .set({ status: 'deleted', contentJson: {} })
        .where(and(eq(aiArtifacts.id, req.params['artifactId']), eq(aiArtifacts.organizationId, access.org.id)));
      res.json({ ok: true });
    } catch (error) {
      console.error('Delete AI artifact error:', error);
      res.status(500).json({ error: 'Unable to delete AI artifact.' });
    }
  });

  // Attendance & Reporting
  app.get('/api/orgs/:orgId/attendance/overview', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || !hasCap(access.role.capabilities, CAPABILITIES.ATTENDANCE_VIEW)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const orgSessions = await db
        .select()
        .from(sessions)
        .where(eq(sessions.organizationId, access.org.id))
        .orderBy(desc(sessions.startedAt));

      const summaries = await Promise.all(
        orgSessions.map(async (s) => {
          const rows = await computeSessionAttendance(access.org.id, s.id);
          const totalDurationSeconds = rows.reduce((sum, r) => sum + r.finalDurationSeconds, 0);
          return {
            sessionId: s.id,
            title: s.title,
            template: s.template,
            status: s.status,
            startedAt: s.startedAt,
            endedAt: s.endedAt,
            attendeeCount: rows.length,
            totalDurationSeconds,
          };
        }),
      );

      res.json({ sessions: summaries });
    } catch (error) {
      console.error('Attendance overview error:', error);
      res.status(500).json({ error: 'Unable to load attendance overview.' });
    }
  });

  app.get('/api/orgs/:orgId/sessions/:sessionId/attendance', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || !hasCap(access.role.capabilities, CAPABILITIES.ATTENDANCE_VIEW)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const [sessionRow] = await db
        .select()
        .from(sessions)
        .where(and(eq(sessions.id, req.params['sessionId']), eq(sessions.organizationId, access.org.id)));
      if (!sessionRow) {
        res.status(404).json({ error: 'Session not found' });
        return;
      }
      const rows = await computeSessionAttendance(access.org.id, sessionRow.id);
      res.json({ session: sessionRow, attendance: rows });
    } catch (error) {
      console.error('Session attendance error:', error);
      res.status(500).json({ error: 'Unable to load session attendance.' });
    }
  });

  app.post('/api/orgs/:orgId/sessions/:sessionId/attendance/correct', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || !hasCap(access.role.capabilities, CAPABILITIES.ATTENDANCE_CORRECT)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const [sessionRow] = await db
        .select({ id: sessions.id })
        .from(sessions)
        .where(and(eq(sessions.id, req.params['sessionId']), eq(sessions.organizationId, access.org.id)));
      if (!sessionRow) {
        res.status(404).json({ error: 'Session not found' });
        return;
      }
      const participantKey = String(req.body?.participantKey || '');
      const deltaMinutes = Number(req.body?.deltaMinutes || 0);
      const reason = String(req.body?.reason || '').trim().slice(0, 300);
      if (!participantKey || !deltaMinutes || !reason) {
        res.status(400).json({ error: 'participantKey, non-zero deltaMinutes, and audit reason are required.' });
        return;
      }

      const [corr] = await db
        .insert(attendanceCorrections)
        .values({
          organizationId: access.org.id,
          sessionId: req.params['sessionId'],
          participantKey,
          deltaSeconds: Math.round(deltaMinutes * 60),
          reason,
          correctedByUserId: user.id,
        })
        .returning();

      await recordAuditEvent({
        organizationId: access.org.id,
        sessionId: req.params['sessionId'],
        actorUserId: user.id,
        actorEmail: user.email,
        action: 'attendance.corrected',
        targetType: 'attendance',
        targetId: participantKey,
        metadata: { deltaMinutes, reason },
      });

      res.status(201).json({ correction: corr });
    } catch (error) {
      console.error('Attendance correction error:', error);
      res.status(500).json({ error: 'Unable to record attendance correction.' });
    }
  });

  app.get('/api/orgs/:orgId/sessions/:sessionId/attendance/export', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || !hasCap(access.role.capabilities, CAPABILITIES.ATTENDANCE_EXPORT)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const rows = await computeSessionAttendance(access.org.id, req.params['sessionId']);
      const format = req.query['format'] === 'xlsx' ? 'xlsx' : 'csv';

      if (format === 'xlsx') {
        const wb = new ExcelJS.Workbook();
        const ws = wb.addWorksheet('Attendance');
        ws.addRow([
          'Display Name',
          'Role',
          'Guest',
          'First Joined',
          'Last Left',
          'Raw Minutes',
          'Correction Minutes',
          'Final Minutes',
          'Reconnects',
        ]);
        for (const r of rows) {
          ws.addRow([
            r.displayName,
            r.role,
            r.isGuest ? 'Yes' : 'No',
            r.firstJoinedAt,
            r.lastLeftAt || 'Active',
            Math.round(r.rawDurationSeconds / 60),
            Math.round(r.correctionSeconds / 60),
            Math.round(r.finalDurationSeconds / 60),
            r.reconnectCount,
          ]);
        }
        const buffer = await wb.xlsx.writeBuffer();
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="attendance-${req.params['sessionId']}.xlsx"`);
        res.send(Buffer.from(buffer));
        return;
      }

      const csvLines = [
        'Display Name,Role,Guest,First Joined,Last Left,Final Duration (min),Reconnects',
        ...rows.map((r) =>
          [
            `"${r.displayName.replace(/"/g, '""')}"`,
            r.role,
            r.isGuest ? 'true' : 'false',
            r.firstJoinedAt,
            r.lastLeftAt || 'Active',
            Math.round(r.finalDurationSeconds / 60),
            r.reconnectCount,
          ].join(','),
        ),
      ];
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="attendance-${req.params['sessionId']}.csv"`);
      res.send('\uFEFF' + csvLines.join('\n'));
    } catch (error) {
      console.error('Export attendance error:', error);
      res.status(500).json({ error: 'Unable to export attendance.' });
    }
  });

  // Billing Sandbox (No fake silent activation)
  app.get('/api/orgs/:orgId/billing', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const entitlement = await getOrgPlanEntitlements(access.org.id);
      const allPlans = await db.select().from(plans).where(eq(plans.isActive, true));
      const invoices = await db
        .select()
        .from(payments)
        .where(eq(payments.organizationId, access.org.id))
        .orderBy(desc(payments.createdAt));

      res.json({
        currentPlan: entitlement.plan,
        subscription: entitlement.sub,
        plans: allPlans.filter((p) => !p.isArchived).sort((a, b) => a.monthlyToman - b.monthlyToman),
        payments: invoices,
      });
    } catch (error) {
      console.error('Billing fetch error:', error);
      res.status(500).json({ error: 'Unable to load billing information.' });
    }
  });

  app.post('/api/orgs/:orgId/billing/checkout-sandbox', requireAuth, async (req: AuthRequest, res) => {
    if (getPaymentMode() !== 'simulation') {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || !hasCap(access.role.capabilities, CAPABILITIES.BILLING_MANAGE)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const planId = Number(req.body?.planId);
      const billingPeriod = req.body?.billingPeriod === 'annual' ? 'annual' : 'monthly';
      const couponCodeRaw = String(req.body?.couponCode || '').trim().toUpperCase();
      const [planRow] = await db.select().from(plans).where(eq(plans.id, planId));
      if (!planRow || !planRow.isActive || planRow.isArchived) {
        res.status(404).json({ error: 'Plan not found or inactive' });
        return;
      }

      const baseAmount = billingPeriod === 'annual' ? planRow.annualToman : planRow.monthlyToman;
      let discountToman = 0;
      let appliedCouponCode: string | null = null;

      if (couponCodeRaw) {
        const [coupon] = await db
          .select()
          .from(platformCoupons)
          .where(eq(platformCoupons.code, couponCodeRaw))
          .limit(1);
        const now = Date.now();
        if (
          !coupon ||
          !coupon.active ||
          coupon.usedCount >= coupon.maxUses ||
          (coupon.startsAt && new Date(coupon.startsAt).getTime() > now) ||
          (coupon.expiresAt && new Date(coupon.expiresAt).getTime() <= now) ||
          (coupon.allowedPlanSlugs.length > 0 && !coupon.allowedPlanSlugs.includes(planRow.slug))
        ) {
          res.status(400).json({ error: 'کد تخفیف معتبر نیست یا برای این پلن قابل استفاده نمی‌باشد.' });
          return;
        }
        appliedCouponCode = coupon.code;
        discountToman =
          coupon.discountType === 'percent'
            ? Math.round((baseAmount * Math.min(100, coupon.discountValue)) / 100)
            : Math.min(baseAmount, coupon.discountValue);
      }

      const amountToman = Math.max(0, baseAmount - discountToman);
      const referenceCode = `SBX-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const invoiceNumber = `INV-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

      const [payment] = await db
        .insert(payments)
        .values({
          organizationId: access.org.id,
          userId: user.id,
          planId: planRow.id,
          billingPeriod,
          amountToman,
          discountToman,
          couponCode: appliedCouponCode,
          invoiceNumber,
          provider: 'sandbox',
          status: 'pending',
          referenceCode,
        })
        .returning();

      if (appliedCouponCode) {
        const [coupon] = await db.select().from(platformCoupons).where(eq(platformCoupons.code, appliedCouponCode)).limit(1);
        if (coupon) {
          await db
            .update(platformCoupons)
            .set({ usedCount: coupon.usedCount + 1 })
            .where(eq(platformCoupons.id, coupon.id));
          await db.insert(platformCouponRedemptions).values({
            couponId: coupon.id,
            organizationId: access.org.id,
            userId: user.id,
            paymentId: payment.id,
            discountToman,
          });
        }
      }

      res.status(201).json({ payment, sandbox: true });
    } catch (error) {
      console.error('Checkout sandbox error:', error);
      res.status(500).json({ error: 'Failed to initialize sandbox checkout.' });
    }
  });

  app.post('/api/orgs/:orgId/billing/verify-sandbox', requireAuth, async (req: AuthRequest, res) => {
    if (getPaymentMode() !== 'simulation') {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || !hasCap(access.role.capabilities, CAPABILITIES.BILLING_MANAGE)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const referenceCode = String(req.body?.referenceCode || '');
      const outcome = req.body?.outcome === 'verified' ? 'verified' : 'failed';

      const [payment] = await db
        .select()
        .from(payments)
        .where(and(eq(payments.referenceCode, referenceCode), eq(payments.organizationId, access.org.id)));
      if (!payment) {
        res.status(404).json({ error: 'Payment attempt not found' });
        return;
      }
      // Claim the attempt atomically: only a still-pending payment can be settled, so two
      // concurrent verifications cannot both create a subscription.
      const [claimed] = await db
        .update(payments)
        .set({ status: outcome })
        .where(and(eq(payments.id, payment.id), eq(payments.status, 'pending')))
        .returning();
      if (!claimed) {
        const [current] = await db.select().from(payments).where(eq(payments.id, payment.id)).limit(1);
        res.json({ payment: current ?? payment });
        return;
      }

      if (outcome === 'failed') {
        res.json({ payment: claimed });
        return;
      }

      const [planRow] = await db.select().from(plans).where(eq(plans.id, payment.planId)).limit(1);
      const periodDays = payment.billingPeriod === 'annual' ? 365 : 30;
      let sub: typeof subscriptions.$inferSelect;
      try {
        [sub] = await db
          .insert(subscriptions)
          .values({
            organizationId: access.org.id,
            planId: payment.planId,
            billingPeriod: payment.billingPeriod,
            status: 'active',
            priceSnapshotToman: payment.amountToman,
            planVersion: planRow?.version ?? 1,
            discountToman: payment.discountToman || 0,
            currentPeriodEnd: new Date(Date.now() + periodDays * 86400 * 1000),
          })
          .returning();
      } catch (err) {
        // Release the claim so the attempt can be verified again.
        await db.update(payments).set({ status: 'pending' }).where(eq(payments.id, payment.id));
        throw err;
      }

      const [updated] = await db
        .update(payments)
        .set({ subscriptionId: sub.id })
        .where(eq(payments.id, payment.id))
        .returning();

      await recordAuditEvent({
        organizationId: access.org.id,
        actorUserId: user.id,
        actorEmail: user.email,
        action: 'billing.sandbox_verified',
        targetType: 'subscription',
        targetId: sub.id,
        metadata: { referenceCode, amountToman: payment.amountToman },
      });

      res.json({ payment: updated, subscription: sub });
    } catch (error) {
      console.error('Verify sandbox error:', error);
      res.status(500).json({ error: 'Sandbox verification failed.' });
    }
  });

  /**
   * Real checkout for organization plans.
   * Returns a gateway redirect URL, or `{ simulation: true }` during local
   * development when no gateway is configured.
   */
  app.post('/api/orgs/:orgId/billing/checkout', requireAuth, async (req: AuthRequest, res) => {
    try {
      const mode = getPaymentMode();
      if (mode === 'unconfigured') {
        res.status(503).json({ error: 'درگاه پرداخت هنوز تنظیم نشده است.' });
        return;
      }
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || !hasCap(access.role.capabilities, CAPABILITIES.BILLING_MANAGE)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }

      const prep = await preparePlanCheckout(req.body);
      if (!prep.ok) {
        res.status(prep.status).json({ error: prep.error });
        return;
      }

      const invoiceNumber = `INV-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

      if (mode === 'simulation') {
        const [payment] = await db
          .insert(payments)
          .values({
            organizationId: access.org.id,
            userId: user.id,
            planId: prep.plan.id,
            billingPeriod: prep.billingPeriod,
            amountToman: prep.amountToman,
            discountToman: prep.discountToman,
            couponCode: prep.couponCode,
            invoiceNumber,
            provider: 'sandbox',
            status: 'pending',
            referenceCode: `SBX-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
          })
          .returning();
        if (prep.couponCode) {
          await redeemPlatformCoupon({
            couponCode: prep.couponCode,
            organizationId: access.org.id,
            userId: user.id,
            paymentId: payment.id,
            discountToman: prep.discountToman,
          });
        }
        res.status(201).json({ simulation: true, payment });
        return;
      }

      const config = getZarinpalConfig();
      if (!config) {
        res.status(503).json({ error: 'درگاه پرداخت هنوز تنظیم نشده است.' });
        return;
      }
      if (prep.amountToman <= 0) {
        res.status(400).json({ error: 'مبلغ قابل پرداخت باید بیشتر از صفر باشد.' });
        return;
      }

      const gateway = await requestPayment(config, {
        amountToman: prep.amountToman,
        description: `ارتقای پلن ${prep.plan.nameFa} (${prep.billingPeriod === 'annual' ? 'سالانه' : 'ماهانه'})`,
        callbackUrl: `${appBaseUrl(req)}/api/payments/zarinpal/org`,
        email: user.email || undefined,
      });
      if (!gateway.ok) {
        res.status(502).json({ error: gateway.error });
        return;
      }

      const [payment] = await db
        .insert(payments)
        .values({
          organizationId: access.org.id,
          userId: user.id,
          planId: prep.plan.id,
          billingPeriod: prep.billingPeriod,
          amountToman: prep.amountToman,
          discountToman: prep.discountToman,
          couponCode: prep.couponCode,
          invoiceNumber,
          provider: 'zarinpal',
          status: 'pending',
          referenceCode: gateway.authority,
        })
        .returning();

      res.status(201).json({
        redirectUrl: buildStartPayUrl(config, gateway.authority),
        payment: { id: payment.id, amountToman: payment.amountToman },
      });
    } catch (error) {
      console.error('Checkout error:', error);
      res.status(500).json({ error: 'Failed to initialize checkout.' });
    }
  });

  /**
   * Zarinpal return URL for plan upgrades. The gateway query string is never
   * trusted: settlement only happens after a server-side verify call.
   */
  app.get('/api/payments/zarinpal/org', async (req: Request, res: Response) => {
    const failed = () => res.redirect(302, '/dashboard?billing=failed');
    const success = () => res.redirect(302, '/dashboard?billing=success');

    try {
      if (getPaymentMode() !== 'zarinpal') {
        res.status(404).end();
        return;
      }

      const authority = String(req.query['Authority'] ?? req.query['authority'] ?? '');
      const status = String(req.query['Status'] ?? req.query['status'] ?? '').toUpperCase();
      if (!authority) {
        failed();
        return;
      }

      const [payment] = await db
        .select()
        .from(payments)
        .where(and(eq(payments.referenceCode, authority), eq(payments.provider, 'zarinpal')))
        .limit(1);
      if (!payment) {
        failed();
        return;
      }
      if (payment.status === 'verified') {
        success();
        return;
      }
      if (payment.status !== 'pending') {
        failed();
        return;
      }

      if (status !== 'OK') {
        await db
          .update(payments)
          .set({ status: 'cancelled' })
          .where(and(eq(payments.id, payment.id), eq(payments.status, 'pending')));
        failed();
        return;
      }

      const config = getZarinpalConfig();
      if (!config) {
        failed();
        return;
      }

      const verified = await verifyPayment(config, { amountToman: payment.amountToman, authority });
      if (!verified.ok) {
        await db
          .update(payments)
          .set({ status: 'failed' })
          .where(and(eq(payments.id, payment.id), eq(payments.status, 'pending')));
        failed();
        return;
      }

      // Atomic claim: a replayed callback can never create a second subscription.
      const [claimed] = await db
        .update(payments)
        .set({
          status: 'verified',
          metadata: {
            ...payment.metadata,
            zarinpalAuthority: authority,
            zarinpalRefId: verified.refId,
            verifiedAt: new Date().toISOString(),
          },
        })
        .where(and(eq(payments.id, payment.id), eq(payments.status, 'pending')))
        .returning();

      if (!claimed) {
        const [current] = await db.select().from(payments).where(eq(payments.id, payment.id)).limit(1);
        if (current?.status === 'verified') success();
        else failed();
        return;
      }

      const [planRow] = await db.select().from(plans).where(eq(plans.id, payment.planId)).limit(1);
      const periodDays = payment.billingPeriod === 'annual' ? 365 : 30;

      let sub: typeof subscriptions.$inferSelect;
      try {
        [sub] = await db
          .insert(subscriptions)
          .values({
            organizationId: payment.organizationId,
            planId: payment.planId,
            billingPeriod: payment.billingPeriod,
            status: 'active',
            priceSnapshotToman: payment.amountToman,
            planVersion: planRow?.version ?? 1,
            discountToman: payment.discountToman || 0,
            currentPeriodEnd: new Date(Date.now() + periodDays * 86400 * 1000),
          })
          .returning();
      } catch (err) {
        // Release the claim so a later replay can still settle this payment.
        await db.update(payments).set({ status: 'pending' }).where(eq(payments.id, payment.id));
        console.error('Zarinpal org settlement failed:', err);
        failed();
        return;
      }

      await db.update(payments).set({ subscriptionId: sub.id }).where(eq(payments.id, payment.id));

      try {
        await redeemPlatformCoupon({
          couponCode: payment.couponCode,
          organizationId: payment.organizationId,
          userId: payment.userId,
          paymentId: payment.id,
          discountToman: payment.discountToman,
        });
      } catch (err) {
        console.error('Coupon redemption failed after settlement:', err);
      }

      await recordAuditEvent({
        organizationId: payment.organizationId,
        actorUserId: payment.userId,
        actorEmail: null,
        action: 'billing.zarinpal_verified',
        targetType: 'subscription',
        targetId: sub.id,
        metadata: {
          authority,
          refId: verified.refId,
          amountToman: payment.amountToman,
          discountToman: payment.discountToman,
        },
      });

      success();
    } catch (error) {
      console.error('Zarinpal org callback error:', error);
      failed();
    }
  });

  // API Keys, Webhooks & Audit Events
  app.get('/api/orgs/:orgId/api-keys', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || !hasCap(access.role.capabilities, CAPABILITIES.API_MANAGE)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const keys = await db
        .select({
          id: apiKeys.id,
          name: apiKeys.name,
          keyPrefix: apiKeys.keyPrefix,
          scopes: apiKeys.scopes,
          revokedAt: apiKeys.revokedAt,
          createdAt: apiKeys.createdAt,
        })
        .from(apiKeys)
        .where(eq(apiKeys.organizationId, access.org.id))
        .orderBy(desc(apiKeys.createdAt));

      const hooks = await db
        .select({
          id: webhookEndpoints.id,
          url: webhookEndpoints.url,
          events: webhookEndpoints.events,
          active: webhookEndpoints.active,
          createdAt: webhookEndpoints.createdAt,
        })
        .from(webhookEndpoints)
        .where(eq(webhookEndpoints.organizationId, access.org.id));
      const deliveries = await db
        .select()
        .from(webhookDeliveries)
        .where(eq(webhookDeliveries.organizationId, access.org.id))
        .orderBy(desc(webhookDeliveries.createdAt))
        .limit(20);

      res.json({ apiKeys: keys, webhooks: hooks, deliveries });
    } catch (error) {
      console.error('API keys error:', error);
      res.status(500).json({ error: 'Failed to load integrations.' });
    }
  });

  app.post('/api/orgs/:orgId/api-keys', requireAuth, async (req: AuthRequest, res) => {
    try {
      const settings = await ensurePlatformSettings();
      if (!settings.featureFlags.apiAccess) {
        res.status(403).json({ error: 'دسترسی API در تنظیمات پلتفرم غیرفعال شده است.' });
        return;
      }
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || !hasCap(access.role.capabilities, CAPABILITIES.API_MANAGE)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const name = String(req.body?.name || 'Integration Key').trim().slice(0, 80);
      const allowedScopes = new Set(['sessions:read', 'attendance:read']);
      const requestedScopes: string[] = Array.isArray(req.body?.scopes)
        ? [...new Set<string>(req.body.scopes.map((s: unknown) => String(s)))]
        : ['sessions:read', 'attendance:read'];
      if (requestedScopes.some((scope) => !allowedScopes.has(scope))) {
        res.status(400).json({ error: 'One or more API scopes are unsupported.' });
        return;
      }
      const scopes = requestedScopes;
      const rawKey = `fv_live_${crypto.randomBytes(24).toString('base64url')}`;
      const [created] = await db
        .insert(apiKeys)
        .values({
          organizationId: access.org.id,
          name,
          keyPrefix: rawKey.slice(0, 14),
          keyHash: hashApiKey(rawKey),
          scopes,
        })
        .returning();

      res.status(201).json({
        apiKey: { id: created.id, name: created.name, keyPrefix: created.keyPrefix, scopes: created.scopes },
        secretOnce: rawKey,
      });
    } catch (error) {
      console.error('Create API key error:', error);
      res.status(500).json({ error: 'Unable to create API key.' });
    }
  });

  app.delete('/api/orgs/:orgId/api-keys/:keyId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || !hasCap(access.role.capabilities, CAPABILITIES.API_MANAGE)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      await db
        .update(apiKeys)
        .set({ revokedAt: new Date() })
        .where(and(eq(apiKeys.id, req.params['keyId']), eq(apiKeys.organizationId, access.org.id)));
      res.json({ ok: true });
    } catch (error) {
      console.error('Revoke key error:', error);
      res.status(500).json({ error: 'Unable to revoke API key.' });
    }
  });

  app.post('/api/orgs/:orgId/webhooks', requireAuth, async (req: AuthRequest, res) => {
    try {
      const settings = await ensurePlatformSettings();
      if (!settings.featureFlags.webhooks) {
        res.status(403).json({ error: 'وب‌هوک‌ها در تنظیمات پلتفرم غیرفعال شده‌اند.' });
        return;
      }
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || !hasCap(access.role.capabilities, CAPABILITIES.API_MANAGE)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const rawUrl = String(req.body?.url || '').trim();
      let safeUrl: URL;
      try {
        safeUrl = await assertSafeWebhookUrl(rawUrl);
      } catch (urlErr: unknown) {
        res.status(400).json({
          error: urlErr instanceof Error ? urlErr.message : 'Webhook URL must be a valid public HTTPS endpoint.',
        });
        return;
      }
      const events = Array.isArray(req.body?.events) ? req.body.events.map(String) : ['session.created', 'session.ended'];
      const secret = crypto.randomBytes(20).toString('hex');
      let encryptedSecret: string;
      try {
        encryptedSecret = encryptWebhookSecret(secret);
      } catch (keyError) {
        console.error('Webhook encryption is not configured:', keyError);
        res.status(503).json({ error: 'برای ساخت وب‌هوک، WEBHOOK_SECRET_KEY را در تنظیمات سرور قرار دهید.' });
        return;
      }
      const [hook] = await db
        .insert(webhookEndpoints)
        .values({
          organizationId: access.org.id,
          url: safeUrl.toString(),
          secretHash: encryptedSecret,
          events,
        })
        .returning();
      res.status(201).json({
        webhook: {
          id: hook.id,
          url: hook.url,
          events: hook.events,
          active: hook.active,
          createdAt: hook.createdAt,
        },
        signingSecretOnce: secret,
      });
    } catch (error) {
      console.error('Webhook create error:', error);
      res.status(500).json({ error: 'Unable to register webhook.' });
    }
  });

  app.get('/api/orgs/:orgId/audit', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const events = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.organizationId, access.org.id))
        .orderBy(desc(auditEvents.createdAt))
        .limit(50);
      res.json({ events });
    } catch (error) {
      console.error('Audit list error:', error);
      res.status(500).json({ error: 'Unable to load audit log.' });
    }
  });

  // Platform Super Admin routes are mounted via registerAdminRoutes(app) at startup.

  // Public Versioned API (/api/v1/*) using scoped API Key
  app.use('/api/v1', rateLimit('public_api', 60, 60_000), async (req: Request & { apiKeyOrgId?: string; apiScopes?: string[] }, res, next) => {
    const rawKey = String(req.headers['x-api-key'] || '');
    if (!rawKey) {
      res.status(401).json({ error: 'Missing X-API-Key header' });
      return;
    }
    try {
      const [keyRow] = await db
        .select()
        .from(apiKeys)
        .where(and(eq(apiKeys.keyHash, hashApiKey(rawKey)), isNull(apiKeys.revokedAt)));
      if (!keyRow) {
        res.status(401).json({ error: 'Invalid or revoked API key' });
        return;
      }
      const [orgRow] = await db
        .select({ status: organizations.status, emergencyDisabled: organizations.emergencyDisabled })
        .from(organizations)
        .where(eq(organizations.id, keyRow.organizationId))
        .limit(1);
      if (!orgRow || orgRow.status !== 'active' || orgRow.emergencyDisabled) {
        res.status(403).json({ error: 'Workspace access is currently suspended.' });
        return;
      }
      req.apiKeyOrgId = keyRow.organizationId;
      req.apiScopes = Array.isArray(keyRow.scopes) ? keyRow.scopes : [];
    } catch (error) {
      console.error('Public API key lookup error:', error);
      res.status(503).json({ error: 'Unable to verify API key.' });
      return;
    }
    next();
  });

  app.get('/api/v1/sessions', async (req: Request & { apiKeyOrgId?: string; apiScopes?: string[] }, res) => {
    if (!req.apiScopes?.includes('sessions:read')) {
      res.status(403).json({ error: 'API key does not have sessions:read scope.' });
      return;
    }
    try {
      const list = await db
        .select({
          id: sessions.id,
          title: sessions.title,
          template: sessions.template,
          status: sessions.status,
          startedAt: sessions.startedAt,
        })
        .from(sessions)
        .where(eq(sessions.organizationId, req.apiKeyOrgId!));
      res.json({ data: list });
    } catch (error) {
      console.error('Public API sessions error:', error);
      res.status(500).json({ error: 'Unable to load sessions.' });
    }
  });

  app.get('/api/v1/sessions/:sessionId/attendance', async (req: Request & { apiKeyOrgId?: string; apiScopes?: string[] }, res) => {
    if (!req.apiScopes?.includes('attendance:read')) {
      res.status(403).json({ error: 'API key does not have attendance:read scope.' });
      return;
    }
    try {
      const rows = await computeSessionAttendance(req.apiKeyOrgId!, req.params['sessionId']);
      res.json({ data: rows });
    } catch (error) {
      console.error('Public API attendance error:', error);
      res.status(500).json({ error: 'Unable to load attendance.' });
    }
  });

  // =========================================================================
  // WEBINAR REGISTRATION, TICKETING & TOMAN CHECKOUT (Iranian Institutes)
  // =========================================================================

  // Institute Ticketing Management
  app.get('/api/orgs/:orgId/sessions/:sessionId/ticketing', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || (!hasCap(access.role.capabilities, CAPABILITIES.SESSION_MANAGE) && !hasCap(access.role.capabilities, CAPABILITIES.SESSION_CREATE))) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const [sessionRow] = await db
        .select()
        .from(sessions)
        .where(and(eq(sessions.id, req.params['sessionId']), eq(sessions.organizationId, access.org.id)));
      if (!sessionRow) {
        res.status(404).json({ error: 'Session not found' });
        return;
      }

      const tickets = await db
        .select()
        .from(webinarTickets)
        .where(eq(webinarTickets.sessionId, sessionRow.id))
        .orderBy(webinarTickets.priceToman, webinarTickets.createdAt);

      const coupons = await db
        .select()
        .from(webinarCoupons)
        .where(eq(webinarCoupons.sessionId, sessionRow.id))
        .orderBy(desc(webinarCoupons.createdAt));

      const regs = await db
        .select()
        .from(webinarRegistrations)
        .where(eq(webinarRegistrations.sessionId, sessionRow.id))
        .orderBy(desc(webinarRegistrations.registeredAt));

      const ticketMap = new Map<string, typeof webinarTickets.$inferSelect>();
      for (const tk of tickets) ticketMap.set(tk.id, tk);

      const enrichedRegs = regs.map((r) => ({
        ...r,
        ticketTitleFa: ticketMap.get(r.ticketId)?.titleFa || 'بلیط',
        ticketTitleEn: ticketMap.get(r.ticketId)?.titleEn || 'Ticket',
      }));

      const totalRevenueToman = regs
        .filter((r) => r.paymentStatus === 'paid')
        .reduce((sum, r) => sum + r.totalPaidToman, 0);
      const soldTickets = regs
        .filter((r) => r.paymentStatus === 'paid' || r.paymentStatus === 'free')
        .reduce((sum, r) => sum + r.quantity, 0);
      const checkedInCount = regs.filter((r) => r.checkinStatus === 'checked_in').length;
      const pendingCount = regs.filter((r) => r.paymentStatus === 'pending').length;

      res.json({
        session: sessionRow,
        tickets,
        coupons,
        registrations: enrichedRegs,
        stats: { totalRevenueToman, soldTickets, checkedInCount, pendingCount },
      });
    } catch (error) {
      console.error('Ticketing fetch error:', error);
      res.status(500).json({ error: 'Failed to load webinar ticketing details.' });
    }
  });

  app.patch('/api/orgs/:orgId/sessions/:sessionId/public-registration', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || (!hasCap(access.role.capabilities, CAPABILITIES.SESSION_MANAGE) && !hasCap(access.role.capabilities, CAPABILITIES.SESSION_CREATE))) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const patch: Partial<typeof sessions.$inferInsert> = {};
      if (typeof req.body?.publicRegistrationEnabled === 'boolean') {
        patch.publicRegistrationEnabled = req.body.publicRegistrationEnabled;
      }
      if (req.body?.scheduledFor !== undefined) {
        if (!req.body.scheduledFor) {
          patch.scheduledFor = null;
        } else {
          const dt = new Date(String(req.body.scheduledFor));
          if (!Number.isNaN(dt.getTime())) patch.scheduledFor = dt;
        }
      }
      const [updated] = await db
        .update(sessions)
        .set(patch)
        .where(and(eq(sessions.id, req.params['sessionId']), eq(sessions.organizationId, access.org.id)))
        .returning();
      res.json({ session: updated });
    } catch (error) {
      console.error('Public registration toggle error:', error);
      res.status(500).json({ error: 'Unable to update registration settings.' });
    }
  });

  app.post('/api/orgs/:orgId/sessions/:sessionId/tickets', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || (!hasCap(access.role.capabilities, CAPABILITIES.SESSION_MANAGE) && !hasCap(access.role.capabilities, CAPABILITIES.SESSION_CREATE))) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const [sessionRow] = await db
        .select()
        .from(sessions)
        .where(and(eq(sessions.id, req.params['sessionId']), eq(sessions.organizationId, access.org.id)));
      if (!sessionRow) {
        res.status(404).json({ error: 'Session not found' });
        return;
      }

      const titleFa = String(req.body?.titleFa || '').trim().slice(0, 120);
      if (!titleFa) {
        res.status(400).json({ error: 'عنوان بلیط الزامی است.' });
        return;
      }
      const titleEn = String(req.body?.titleEn || titleFa).trim().slice(0, 120);
      const priceToman = Math.max(0, Math.round(Number(req.body?.priceToman || 0)));
      const capacity = req.body?.capacity ? Math.max(1, Math.round(Number(req.body.capacity))) : null;

      const [ticket] = await db
        .insert(webinarTickets)
        .values({
          organizationId: access.org.id,
          sessionId: sessionRow.id,
          titleFa,
          titleEn,
          descriptionFa: String(req.body?.descriptionFa || '').trim().slice(0, 300),
          descriptionEn: String(req.body?.descriptionEn || '').trim().slice(0, 300),
          priceToman,
          capacity,
          isActive: req.body?.isActive !== false,
        })
        .returning();

      if (!sessionRow.publicRegistrationEnabled) {
        await db.update(sessions).set({ publicRegistrationEnabled: true }).where(eq(sessions.id, sessionRow.id));
      }

      res.status(201).json({ ticket });
    } catch (error) {
      console.error('Create ticket tier error:', error);
      res.status(500).json({ error: 'Unable to create ticket tier.' });
    }
  });

  app.patch('/api/orgs/:orgId/sessions/:sessionId/tickets/:ticketId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || (!hasCap(access.role.capabilities, CAPABILITIES.SESSION_MANAGE) && !hasCap(access.role.capabilities, CAPABILITIES.SESSION_CREATE))) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const patch: Partial<typeof webinarTickets.$inferInsert> = {};
      if (typeof req.body?.titleFa === 'string' && req.body.titleFa.trim()) patch.titleFa = req.body.titleFa.trim().slice(0, 120);
      if (typeof req.body?.titleEn === 'string') patch.titleEn = req.body.titleEn.trim().slice(0, 120);
      if (typeof req.body?.descriptionFa === 'string') patch.descriptionFa = req.body.descriptionFa.trim().slice(0, 300);
      if (req.body?.priceToman !== undefined) patch.priceToman = Math.max(0, Math.round(Number(req.body.priceToman)));
      if (req.body?.capacity !== undefined) {
        patch.capacity = req.body.capacity ? Math.max(1, Math.round(Number(req.body.capacity))) : null;
      }
      if (typeof req.body?.isActive === 'boolean') patch.isActive = req.body.isActive;

      const [updated] = await db
        .update(webinarTickets)
        .set(patch)
        .where(
          and(
            eq(webinarTickets.id, req.params['ticketId']),
            eq(webinarTickets.sessionId, req.params['sessionId']),
            eq(webinarTickets.organizationId, access.org.id),
          ),
        )
        .returning();
      res.json({ ticket: updated });
    } catch (error) {
      console.error('Update ticket error:', error);
      res.status(500).json({ error: 'Unable to update ticket tier.' });
    }
  });

  app.delete('/api/orgs/:orgId/sessions/:sessionId/tickets/:ticketId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || (!hasCap(access.role.capabilities, CAPABILITIES.SESSION_MANAGE) && !hasCap(access.role.capabilities, CAPABILITIES.SESSION_CREATE))) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const existingRegs = await db
        .select({ id: webinarRegistrations.id, paymentStatus: webinarRegistrations.paymentStatus })
        .from(webinarRegistrations)
        .where(eq(webinarRegistrations.ticketId, req.params['ticketId']));
      if (existingRegs.some((r) => r.paymentStatus === 'paid' || r.paymentStatus === 'free')) {
        res.status(400).json({ error: 'این نوع بلیط دارای ثبت‌نام قطعی است و فقط می‌توانید آن را غیرفعال کنید.' });
        return;
      }
      await db
        .delete(webinarTickets)
        .where(
          and(
            eq(webinarTickets.id, req.params['ticketId']),
            eq(webinarTickets.sessionId, req.params['sessionId']),
            eq(webinarTickets.organizationId, access.org.id),
          ),
        );
      res.json({ ok: true });
    } catch (error) {
      console.error('Delete ticket error:', error);
      res.status(500).json({ error: 'Unable to delete ticket tier.' });
    }
  });

  app.post('/api/orgs/:orgId/sessions/:sessionId/coupons', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || (!hasCap(access.role.capabilities, CAPABILITIES.SESSION_MANAGE) && !hasCap(access.role.capabilities, CAPABILITIES.SESSION_CREATE))) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const [sessionRow] = await db
        .select({ id: sessions.id })
        .from(sessions)
        .where(and(eq(sessions.id, req.params['sessionId']), eq(sessions.organizationId, access.org.id)));
      if (!sessionRow) {
        res.status(404).json({ error: 'Session not found' });
        return;
      }
      const code = String(req.body?.code || '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '')
        .slice(0, 32);
      if (code.length < 3) {
        res.status(400).json({ error: 'کد تخفیف باید حداقل ۳ کاراکتر انگلیسی/عدد باشد.' });
        return;
      }
      const discountType = req.body?.discountType === 'fixed_toman' ? 'fixed_toman' : 'percent';
      const rawVal = Math.max(1, Math.round(Number(req.body?.discountValue || 0)));
      const discountValue = discountType === 'percent' ? Math.min(100, rawVal) : rawVal;
      const maxUses = Math.max(1, Math.round(Number(req.body?.maxUses || 100)));

      const existing = await db
        .select()
        .from(webinarCoupons)
        .where(and(eq(webinarCoupons.sessionId, req.params['sessionId']), eq(webinarCoupons.code, code)));
      if (existing.length > 0) {
        res.status(409).json({ error: 'این کد تخفیف قبلاً ثبت شده است.' });
        return;
      }

      const [coupon] = await db
        .insert(webinarCoupons)
        .values({
          organizationId: access.org.id,
          sessionId: req.params['sessionId'],
          code,
          discountType,
          discountValue,
          maxUses,
          active: true,
        })
        .returning();
      res.status(201).json({ coupon });
    } catch (error) {
      console.error('Create coupon error:', error);
      res.status(500).json({ error: 'Unable to create coupon.' });
    }
  });

  app.patch('/api/orgs/:orgId/sessions/:sessionId/coupons/:couponId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || (!hasCap(access.role.capabilities, CAPABILITIES.SESSION_MANAGE) && !hasCap(access.role.capabilities, CAPABILITIES.SESSION_CREATE))) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const [existing] = await db
        .select()
        .from(webinarCoupons)
        .where(
          and(
            eq(webinarCoupons.id, req.params['couponId']),
            eq(webinarCoupons.sessionId, req.params['sessionId']),
            eq(webinarCoupons.organizationId, access.org.id),
          ),
        );
      if (!existing) {
        res.status(404).json({ error: 'Coupon not found' });
        return;
      }
      const [updated] = await db
        .update(webinarCoupons)
        .set({ active: typeof req.body?.active === 'boolean' ? req.body.active : !existing.active })
        .where(eq(webinarCoupons.id, existing.id))
        .returning();
      res.json({ coupon: updated });
    } catch (error) {
      console.error('Toggle coupon error:', error);
      res.status(500).json({ error: 'Unable to update coupon.' });
    }
  });

  app.post('/api/orgs/:orgId/sessions/:sessionId/registrations/:regId/status', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || (!hasCap(access.role.capabilities, CAPABILITIES.SESSION_MANAGE) && !hasCap(access.role.capabilities, CAPABILITIES.SESSION_CREATE))) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const [reg] = await db
        .select()
        .from(webinarRegistrations)
        .where(
          and(
            eq(webinarRegistrations.id, req.params['regId']),
            eq(webinarRegistrations.sessionId, req.params['sessionId']),
            eq(webinarRegistrations.organizationId, access.org.id),
          ),
        );
      if (!reg) {
        res.status(404).json({ error: 'Registration not found' });
        return;
      }

      const patch: Partial<typeof webinarRegistrations.$inferInsert> = {};
      if (req.body?.checkinStatus === 'checked_in' || req.body?.checkinStatus === 'registered') {
        patch.checkinStatus = req.body.checkinStatus;
      }
      const nextPay = req.body?.paymentStatus;
      if (['paid', 'refunded', 'cancelled'].includes(nextPay) && nextPay !== reg.paymentStatus) {
        const wasConfirmed = reg.paymentStatus === 'paid' || reg.paymentStatus === 'free';
        const willConfirm = nextPay === 'paid';
        patch.paymentStatus = nextPay;
        if (willConfirm && !reg.paidAt) patch.paidAt = new Date();

        if (!wasConfirmed && willConfirm) {
          await db
            .update(webinarTickets)
            .set({ soldCount: sql`${webinarTickets.soldCount} + ${reg.quantity}` })
            .where(eq(webinarTickets.id, reg.ticketId));
        } else if (wasConfirmed && !willConfirm) {
          await db
            .update(webinarTickets)
            .set({ soldCount: sql`GREATEST(0, ${webinarTickets.soldCount} - ${reg.quantity})` })
            .where(eq(webinarTickets.id, reg.ticketId));
        }
      }

      const [updated] = await db
        .update(webinarRegistrations)
        .set(patch)
        .where(eq(webinarRegistrations.id, reg.id))
        .returning();
      res.json({ registration: updated });
    } catch (error) {
      console.error('Update registration status error:', error);
      res.status(500).json({ error: 'Unable to update registration.' });
    }
  });

  app.get('/api/orgs/:orgId/sessions/:sessionId/registrations/export', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = await syncFirebaseUser({ uid: req.user!.uid, email: req.user!.email || '' });
      const access = await getOrgAccess(user.id, req.params['orgId']);
      if (!access || (!hasCap(access.role.capabilities, CAPABILITIES.SESSION_MANAGE) && !hasCap(access.role.capabilities, CAPABILITIES.ATTENDANCE_EXPORT))) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }

      const tickets = await db
        .select()
        .from(webinarTickets)
        .where(eq(webinarTickets.sessionId, req.params['sessionId']));
      const tkMap = new Map(tickets.map((t) => [t.id, t.titleFa]));

      const regs = await db
        .select()
        .from(webinarRegistrations)
        .where(and(eq(webinarRegistrations.sessionId, req.params['sessionId']), eq(webinarRegistrations.organizationId, access.org.id)))
        .orderBy(desc(webinarRegistrations.registeredAt));

      const esc = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const header = [
        'Full Name',
        'Phone',
        'Email',
        'Institute/Organization',
        'Ticket Tier',
        'Quantity',
        'Unit Price (Toman)',
        'Discount (Toman)',
        'Total Paid (Toman)',
        'Payment Status',
        'Payment Ref',
        'Ticket Code',
        'Check-in Status',
        'Registered At',
      ]
        .map(esc)
        .join(',');

      const lines = regs.map((r) =>
        [
          r.fullName,
          r.phone,
          r.email,
          r.organizationName,
          tkMap.get(r.ticketId) || 'Ticket',
          r.quantity,
          r.unitPriceToman,
          r.discountToman,
          r.totalPaidToman,
          r.paymentStatus,
          r.paymentRef,
          r.ticketCode,
          r.checkinStatus,
          new Date(r.registeredAt).toISOString(),
        ]
          .map(esc)
          .join(','),
      );

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="webinar-registrations-${req.params['sessionId']}.csv"`);
      res.send(`\uFEFF${header}\n${lines.join('\n')}`);
    } catch (error) {
      console.error('Export registrations error:', error);
      res.status(500).json({ error: 'Unable to export registrations.' });
    }
  });

  // Public Webinar Catalog, Promo Calculation, Checkout & Ticket Lookup
  async function computeWebinarPricing(params: {
    sessionId: string;
    ticketId: string;
    quantity: number;
    couponCode?: string;
  }) {
    const [sessionRow] = await db
      .select()
      .from(sessions)
      .where(and(eq(sessions.id, params.sessionId), eq(sessions.status, 'active')));
    if (!sessionRow) return { error: 'رویداد مورد نظر یافت نشد یا بسته شده است.', status: 404 as const };

    const [orgRow] = await db
      .select()
      .from(organizations)
      .where(eq(organizations.id, sessionRow.organizationId));
    if (!orgRow || orgRow.emergencyDisabled) {
      return { error: 'دسترسی آموزشگاه غیرفعال است.', status: 403 as const };
    }

    const [ticket] = await db
      .select()
      .from(webinarTickets)
      .where(and(eq(webinarTickets.id, params.ticketId), eq(webinarTickets.sessionId, sessionRow.id)));
    if (!ticket || !ticket.isActive) {
      return { error: 'بلیط انتخاب‌شده فعال نیست.', status: 404 as const };
    }

    const qty = Math.min(20, Math.max(1, Math.round(params.quantity || 1)));
    if (ticket.capacity !== null && ticket.soldCount + qty > ticket.capacity) {
      return { error: 'ظرفیت این بلیط تکمیل شده است.', status: 409 as const };
    }

    const subtotalToman = ticket.priceToman * qty;
    let discountToman = 0;
    let appliedCoupon: typeof webinarCoupons.$inferSelect | null = null;

    const cleanCode = String(params.couponCode || '').trim().toUpperCase();
    if (cleanCode) {
      const [coupon] = await db
        .select()
        .from(webinarCoupons)
        .where(and(eq(webinarCoupons.sessionId, sessionRow.id), eq(webinarCoupons.code, cleanCode)));
      if (!coupon || !coupon.active || coupon.usedCount >= coupon.maxUses) {
        return { error: 'کد تخفیف نامعتبر است یا سقف استفاده آن تمام شده.', status: 400 as const };
      }
      appliedCoupon = coupon;
      if (coupon.discountType === 'percent') {
        discountToman = Math.round((subtotalToman * Math.min(100, coupon.discountValue)) / 100);
      } else {
        discountToman = Math.min(subtotalToman, coupon.discountValue);
      }
    }

    const totalPaidToman = Math.max(0, subtotalToman - discountToman);
    return {
      sessionRow,
      orgRow,
      ticket,
      quantity: qty,
      unitPriceToman: ticket.priceToman,
      subtotalToman,
      discountToman,
      totalPaidToman,
      appliedCoupon,
    };
  }

  app.get('/api/public/webinars', async (_req, res) => {
    try {
      const rows = await db
        .select({
          session: sessions,
          orgName: organizations.name,
          orgLogoUrl: organizations.logoUrl,
          orgDisabled: organizations.emergencyDisabled,
        })
        .from(sessions)
        .innerJoin(organizations, eq(sessions.organizationId, organizations.id))
        .where(and(eq(sessions.status, 'active'), eq(sessions.publicRegistrationEnabled, true)))
        .orderBy(desc(sessions.startedAt))
        .limit(40);

      const items = await Promise.all(
        rows
          .filter((r) => !r.orgDisabled)
          .map(async (r) => {
            const tickets = await db
              .select()
              .from(webinarTickets)
              .where(and(eq(webinarTickets.sessionId, r.session.id), eq(webinarTickets.isActive, true)))
              .orderBy(webinarTickets.priceToman);
            const regs = await db
              .select({ quantity: webinarRegistrations.quantity, paymentStatus: webinarRegistrations.paymentStatus })
              .from(webinarRegistrations)
              .where(eq(webinarRegistrations.sessionId, r.session.id));
            const registeredCount = regs
              .filter((x) => x.paymentStatus === 'paid' || x.paymentStatus === 'free')
              .reduce((acc, x) => acc + x.quantity, 0);

            return {
              id: r.session.id,
              title: r.session.title,
              description: r.session.description,
              template: r.session.template,
              joinPolicy: r.session.joinPolicy,
              maxParticipants: r.session.maxParticipants,
              status: r.session.status,
              startedAt: r.session.startedAt,
              scheduledFor: r.session.scheduledFor,
              orgName: r.orgName,
              orgLogoUrl: r.orgLogoUrl,
              registeredCount,
              tickets: tickets.map((t) => ({
                ...t,
                remainingSeats: t.capacity !== null ? Math.max(0, t.capacity - t.soldCount) : null,
              })),
            };
          }),
      );

      res.json({ webinars: items });
    } catch (error) {
      console.error('Public webinars error:', error);
      res.status(500).json({ error: 'Unable to load public webinars.' });
    }
  });

  app.get('/api/public/webinars/:sessionId', async (req, res) => {
    try {
      const [row] = await db
        .select({
          session: sessions,
          orgName: organizations.name,
          orgLogoUrl: organizations.logoUrl,
          orgDisabled: organizations.emergencyDisabled,
        })
        .from(sessions)
        .innerJoin(organizations, eq(sessions.organizationId, organizations.id))
        .where(eq(sessions.id, req.params['sessionId']));
      if (!row || row.orgDisabled || row.session.status !== 'active') {
        res.status(404).json({ error: 'وبینار یافت نشد.' });
        return;
      }

      const tickets = await db
        .select()
        .from(webinarTickets)
        .where(and(eq(webinarTickets.sessionId, row.session.id), eq(webinarTickets.isActive, true)))
        .orderBy(webinarTickets.priceToman);
      const regs = await db
        .select({ quantity: webinarRegistrations.quantity, paymentStatus: webinarRegistrations.paymentStatus })
        .from(webinarRegistrations)
        .where(eq(webinarRegistrations.sessionId, row.session.id));
      const registeredCount = regs
        .filter((x) => x.paymentStatus === 'paid' || x.paymentStatus === 'free')
        .reduce((acc, x) => acc + x.quantity, 0);

      res.json({
        webinar: {
          id: row.session.id,
          title: row.session.title,
          description: row.session.description,
          template: row.session.template,
          joinPolicy: row.session.joinPolicy,
          maxParticipants: row.session.maxParticipants,
          status: row.session.status,
          startedAt: row.session.startedAt,
          scheduledFor: row.session.scheduledFor,
          orgName: row.orgName,
          orgLogoUrl: row.orgLogoUrl,
          registeredCount,
          tickets: tickets.map((t) => ({
            ...t,
            remainingSeats: t.capacity !== null ? Math.max(0, t.capacity - t.soldCount) : null,
          })),
        },
      });
    } catch (error) {
      console.error('Public webinar detail error:', error);
      res.status(500).json({ error: 'Unable to load webinar details.' });
    }
  });

  app.post('/api/public/webinars/:sessionId/validate-coupon', rateLimit('webinar_coupon', 30, 60_000), async (req, res) => {
    try {
      const calc = await computeWebinarPricing({
        sessionId: req.params['sessionId'],
        ticketId: String(req.body?.ticketId || ''),
        quantity: Number(req.body?.quantity || 1),
        couponCode: String(req.body?.couponCode || ''),
      });
      if ('error' in calc) {
        res.status(calc.status ?? 400).json({ error: calc.error });
        return;
      }
      res.json({
        valid: Boolean(calc.appliedCoupon),
        unitPriceToman: calc.unitPriceToman,
        subtotalToman: calc.subtotalToman,
        discountToman: calc.discountToman,
        totalPaidToman: calc.totalPaidToman,
        couponCode: calc.appliedCoupon?.code || null,
      });
    } catch (error) {
      console.error('Coupon validate error:', error);
      res.status(500).json({ error: 'Coupon verification failed.' });
    }
  });

  app.post('/api/public/webinars/:sessionId/register', rateLimit('webinar_register', 20, 60_000), async (req, res) => {
    try {
      const fullName = String(req.body?.fullName || '').trim().slice(0, 100);
      const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 120);
      const phone = String(req.body?.phone || '').trim().slice(0, 24);
      const organizationName = String(req.body?.organizationName || '').trim().slice(0, 100);

      if (!fullName || (!phone && !email)) {
        res.status(400).json({ error: 'نام کامل و شماره موبایل یا ایمیل الزامی است.' });
        return;
      }

      const calc = await computeWebinarPricing({
        sessionId: req.params['sessionId'],
        ticketId: String(req.body?.ticketId || ''),
        quantity: Number(req.body?.quantity || 1),
        couponCode: String(req.body?.couponCode || ''),
      });
      if ('error' in calc) {
        res.status(calc.status ?? 400).json({ error: calc.error });
        return;
      }

      const isFree = calc.totalPaidToman === 0;
      if (!isFree) {
        const mode = getPaymentMode();
        if (mode === 'unconfigured') {
          res.status(503).json({ error: 'درگاه پرداخت هنوز تنظیم نشده است.' });
          return;
        }
      }

      const ticketCode = `VR-${crypto.randomBytes(16).toString('hex').toUpperCase()}`;
      const paymentRef = isFree
        ? `ZRN-${crypto.randomBytes(5).toString('hex').toUpperCase()}`
        : `PEND-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;

      const [registration] = await db
        .insert(webinarRegistrations)
        .values({
          organizationId: calc.sessionRow.organizationId,
          sessionId: calc.sessionRow.id,
          ticketId: calc.ticket.id,
          couponCode: calc.appliedCoupon?.code || null,
          fullName,
          email,
          phone,
          organizationName,
          quantity: calc.quantity,
          unitPriceToman: calc.unitPriceToman,
          discountToman: calc.discountToman,
          totalPaidToman: calc.totalPaidToman,
          paymentStatus: isFree ? 'free' : 'pending',
          paymentRef,
          ticketCode,
          checkinStatus: 'registered',
          paidAt: isFree ? new Date() : null,
        })
        .returning();

      if (isFree) {
        // Reserve the seats atomically: two people grabbing the last free ticket at the same
        // moment must not both succeed (the capacity check above is not enough on its own).
        const reserved = await db
          .update(webinarTickets)
          .set({ soldCount: sql`${webinarTickets.soldCount} + ${calc.quantity}` })
          .where(
            and(
              eq(webinarTickets.id, calc.ticket.id),
              sql`(${webinarTickets.capacity} IS NULL OR ${webinarTickets.soldCount} + ${calc.quantity} <= ${webinarTickets.capacity})`,
            ),
          )
          .returning({ id: webinarTickets.id });
        if (reserved.length === 0) {
          await db.delete(webinarRegistrations).where(eq(webinarRegistrations.id, registration.id));
          res.status(409).json({ error: 'ظرفیت این بلیط همین الان تموم شد.' });
          return;
        }
        if (calc.appliedCoupon) {
          await db
            .update(webinarCoupons)
            .set({ usedCount: sql`${webinarCoupons.usedCount} + 1` })
            .where(eq(webinarCoupons.id, calc.appliedCoupon.id));
        }
        void dispatchWebhookEvent(calc.sessionRow.organizationId, 'ticket.registered', {
          sessionId: calc.sessionRow.id,
          ticketCode: registration.ticketCode,
          totalPaidToman: 0,
        });
      }

      if (!isFree) {
        const mode = getPaymentMode();
        const config = mode === 'zarinpal' ? getZarinpalConfig() : null;
        if (mode === 'zarinpal' && config) {
          const gateway = await requestPayment(config, {
            amountToman: calc.totalPaidToman,
            description: `بلیط ${calc.ticket.titleFa} — ${calc.sessionRow.title}`,
            callbackUrl: `${appBaseUrl(req)}/api/payments/zarinpal/webinar`,
            mobile: phone || undefined,
            email: email || undefined,
          });
          if (!gateway.ok) {
            await db
              .update(webinarRegistrations)
              .set({ paymentStatus: 'failed' })
              .where(eq(webinarRegistrations.id, registration.id));
            res.status(502).json({ error: gateway.error });
            return;
          }
          const [updated] = await db
            .update(webinarRegistrations)
            .set({ paymentRef: gateway.authority })
            .where(eq(webinarRegistrations.id, registration.id))
            .returning();
          res.status(201).json({
            registration: {
              ...updated,
              ticketTitleFa: calc.ticket.titleFa,
              ticketTitleEn: calc.ticket.titleEn,
            },
            gatewayRequired: true,
            gateway: {
              provider: 'zarinpal',
              redirectUrl: buildStartPayUrl(config, gateway.authority),
            },
            joinUrl: null,
          });
          return;
        }
      }

      res.status(201).json({
        registration: {
          ...registration,
          ticketTitleFa: calc.ticket.titleFa,
          ticketTitleEn: calc.ticket.titleEn,
        },
        gatewayRequired: !isFree,
        gateway: isFree
          ? null
          : {
              provider: 'zarinpal_sandbox',
              paymentRef,
              amountToman: calc.totalPaidToman,
              simulation: true,
            },
        simulation: !isFree,
        joinUrl: isFree ? `/room/${calc.sessionRow.id}?ticket=${registration.ticketCode}` : null,
      });
    } catch (error) {
      console.error('Webinar registration error:', error);
      res.status(500).json({ error: 'ثبت‌نام با خطا مواجه شد.' });
    }
  });

  app.post('/api/public/webinars/payments/:paymentRef/verify', rateLimit('webinar_verify', 30, 60_000), async (req, res) => {
    if (getPaymentMode() !== 'simulation') {
      res.status(404).json({ error: 'تراکنش بلیط یافت نشد.' });
      return;
    }
    try {
      const outcome = req.body?.outcome === 'failed' ? 'failed' : 'verified';
      const [reg] = await db
        .select()
        .from(webinarRegistrations)
        .where(eq(webinarRegistrations.paymentRef, req.params['paymentRef']));
      if (!reg) {
        res.status(404).json({ error: 'تراکنش بلیط یافت نشد.' });
        return;
      }

      if (reg.paymentStatus === 'paid' || reg.paymentStatus === 'free') {
        res.json({
          registration: reg,
          joinUrl: `/room/${reg.sessionId}?ticket=${reg.ticketCode}`,
        });
        return;
      }

      if (outcome === 'failed') {
        const [updated] = await db
          .update(webinarRegistrations)
          .set({ paymentStatus: 'failed' })
          .where(eq(webinarRegistrations.id, reg.id))
          .returning();
        res.json({ registration: updated, joinUrl: null });
        return;
      }

      const [ticket] = await db.select().from(webinarTickets).where(eq(webinarTickets.id, reg.ticketId));
      if (ticket && ticket.capacity !== null && ticket.soldCount + reg.quantity > ticket.capacity) {
        res.status(409).json({ error: 'متأسفانه ظرفیت بلیط پیش از تایید پرداخت تکمیل شد.' });
        return;
      }

      // Claim the registration only if its status is still the one we read, so two concurrent
      // verifications cannot both count the seats.
      const [updated] = await db
        .update(webinarRegistrations)
        .set({ paymentStatus: 'paid', paidAt: new Date() })
        .where(and(eq(webinarRegistrations.id, reg.id), eq(webinarRegistrations.paymentStatus, reg.paymentStatus)))
        .returning();
      if (!updated) {
        res.status(409).json({ error: 'پرداخت این بلیط در حال پردازش است. لطفاً صفحه را تازه کنید.' });
        return;
      }

      await db
        .update(webinarTickets)
        .set({ soldCount: sql`${webinarTickets.soldCount} + ${reg.quantity}` })
        .where(eq(webinarTickets.id, reg.ticketId));

      if (reg.couponCode) {
        await db
          .update(webinarCoupons)
          .set({ usedCount: sql`${webinarCoupons.usedCount} + 1` })
          .where(and(eq(webinarCoupons.sessionId, reg.sessionId), eq(webinarCoupons.code, reg.couponCode)));
      }

      await recordAuditEvent({
        organizationId: reg.organizationId,
        sessionId: reg.sessionId,
        actorEmail: reg.email || reg.phone,
        action: 'webinar.ticket_paid',
        targetType: 'webinar_registration',
        targetId: reg.id,
        metadata: { paymentRef: reg.paymentRef, totalPaidToman: reg.totalPaidToman, ticketCode: reg.ticketCode },
      });

      void dispatchWebhookEvent(reg.organizationId, 'ticket.paid', {
        sessionId: reg.sessionId,
        ticketCode: reg.ticketCode,
        amountToman: reg.totalPaidToman,
      });

      res.json({
        registration: {
          ...updated,
          ticketTitleFa: ticket?.titleFa || 'بلیط',
          ticketTitleEn: ticket?.titleEn || 'Ticket',
        },
        joinUrl: `/room/${reg.sessionId}?ticket=${reg.ticketCode}`,
      });
    } catch (error) {
      console.error('Webinar payment verify error:', error);
      res.status(500).json({ error: 'تایید پرداخت ناموفق بود.' });
    }
  });

  /**
   * Zarinpal return URL for public webinar tickets. Settlement happens only
   * after a server-side verify; the query string alone is never trusted.
   */
  app.get('/api/payments/zarinpal/webinar', async (req: Request, res: Response) => {
    const failed = () => res.redirect(302, '/webinars?payment=failed');
    const toTicket = (code: string) => res.redirect(302, `/webinars?ticket=${encodeURIComponent(code)}`);

    try {
      if (getPaymentMode() !== 'zarinpal') {
        res.status(404).end();
        return;
      }

      const authority = String(req.query['Authority'] ?? req.query['authority'] ?? '');
      const status = String(req.query['Status'] ?? req.query['status'] ?? '').toUpperCase();
      if (!authority) {
        failed();
        return;
      }

      const [reg] = await db
        .select()
        .from(webinarRegistrations)
        .where(eq(webinarRegistrations.paymentRef, authority));
      if (!reg) {
        failed();
        return;
      }
      if (reg.paymentStatus === 'paid' || reg.paymentStatus === 'free') {
        toTicket(reg.ticketCode);
        return;
      }
      if (reg.paymentStatus !== 'pending') {
        failed();
        return;
      }

      if (status !== 'OK') {
        await db
          .update(webinarRegistrations)
          .set({ paymentStatus: 'failed' })
          .where(and(eq(webinarRegistrations.id, reg.id), eq(webinarRegistrations.paymentStatus, 'pending')));
        failed();
        return;
      }

      const config = getZarinpalConfig();
      if (!config) {
        failed();
        return;
      }

      const verified = await verifyPayment(config, { amountToman: reg.totalPaidToman, authority });
      if (!verified.ok) {
        await db
          .update(webinarRegistrations)
          .set({ paymentStatus: 'failed' })
          .where(and(eq(webinarRegistrations.id, reg.id), eq(webinarRegistrations.paymentStatus, 'pending')));
        failed();
        return;
      }

      const [ticket] = await db.select().from(webinarTickets).where(eq(webinarTickets.id, reg.ticketId));
      if (ticket && ticket.capacity !== null && ticket.soldCount + reg.quantity > ticket.capacity) {
        await db
          .update(webinarRegistrations)
          .set({ paymentStatus: 'failed' })
          .where(and(eq(webinarRegistrations.id, reg.id), eq(webinarRegistrations.paymentStatus, 'pending')));
        console.error('Zarinpal webinar settlement: capacity exceeded after payment', {
          registrationId: reg.id,
          ticketId: reg.ticketId,
        });
        failed();
        return;
      }

      // Atomic claim: a replayed callback cannot sell the same seat twice.
      const [updated] = await db
        .update(webinarRegistrations)
        .set({ paymentStatus: 'paid', paidAt: new Date() })
        .where(and(eq(webinarRegistrations.id, reg.id), eq(webinarRegistrations.paymentStatus, 'pending')))
        .returning();
      if (!updated) {
        const [current] = await db
          .select()
          .from(webinarRegistrations)
          .where(eq(webinarRegistrations.id, reg.id))
          .limit(1);
        if (current?.paymentStatus === 'paid') toTicket(current.ticketCode);
        else failed();
        return;
      }

      await db
        .update(webinarTickets)
        .set({ soldCount: sql`${webinarTickets.soldCount} + ${reg.quantity}` })
        .where(eq(webinarTickets.id, reg.ticketId));

      if (reg.couponCode) {
        await db
          .update(webinarCoupons)
          .set({ usedCount: sql`${webinarCoupons.usedCount} + 1` })
          .where(and(eq(webinarCoupons.sessionId, reg.sessionId), eq(webinarCoupons.code, reg.couponCode)));
      }

      await recordAuditEvent({
        organizationId: reg.organizationId,
        sessionId: reg.sessionId,
        actorEmail: reg.email || reg.phone,
        action: 'webinar.ticket_paid',
        targetType: 'webinar_registration',
        targetId: reg.id,
        metadata: {
          paymentRef: authority,
          zarinpalRefId: verified.refId,
          totalPaidToman: reg.totalPaidToman,
          ticketCode: reg.ticketCode,
        },
      });

      void dispatchWebhookEvent(reg.organizationId, 'ticket.paid', {
        sessionId: reg.sessionId,
        ticketCode: reg.ticketCode,
        amountToman: reg.totalPaidToman,
      });

      toTicket(reg.ticketCode);
    } catch (error) {
      console.error('Zarinpal webinar callback error:', error);
      failed();
    }
  });

  app.get('/api/public/tickets/:ticketCode', rateLimit('ticket_lookup', 30, 60_000), async (req, res) => {
    try {
      const code = String(req.params['ticketCode'] || '').trim().toUpperCase();
      if (!code) {
        res.status(400).json({ error: 'Ticket code required' });
        return;
      }
      const [reg] = await db
        .select()
        .from(webinarRegistrations)
        .where(eq(webinarRegistrations.ticketCode, code));
      if (!reg) {
        res.status(404).json({ error: 'بلیط با این کد پیدا نشد.' });
        return;
      }
      const [sessionRow] = await db.select().from(sessions).where(eq(sessions.id, reg.sessionId));
      const [orgRow] = await db.select().from(organizations).where(eq(organizations.id, reg.organizationId));
      const [ticket] = await db.select().from(webinarTickets).where(eq(webinarTickets.id, reg.ticketId));

      res.json({
        ticketPass: {
          registration: {
            ticketCode: reg.ticketCode,
            fullName: reg.fullName,
            quantity: reg.quantity,
            totalPaidToman: reg.totalPaidToman,
            paymentStatus: reg.paymentStatus,
            ticketTitleFa: ticket?.titleFa || 'بلیط',
            ticketTitleEn: ticket?.titleEn || 'Ticket',
          },
          webinarTitle: sessionRow?.title || '',
          webinarStatus: sessionRow?.status || 'closed',
          scheduledFor: sessionRow?.scheduledFor || null,
          orgName: orgRow?.name || '',
          orgLogoUrl: orgRow?.logoUrl || null,
          joinUrl:
            reg.paymentStatus === 'paid' || reg.paymentStatus === 'free'
              ? `/room/${reg.sessionId}?ticket=${reg.ticketCode}`
              : null,
        },
      });
    } catch (error) {
      console.error('Ticket lookup error:', error);
      res.status(500).json({ error: 'Unable to verify ticket.' });
    }
  });
}
