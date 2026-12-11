import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  identityProviderAccounts,
  organizationMemberships,
  organizations,
  planPriceVersions,
  plans,
  platformSettings,
  roles,
  subscriptions,
  users,
} from '../db/schema.ts';
import { BUILTIN_ROLE_TEMPLATES, PLATFORM_ROLES } from '../shared/capabilities.ts';
import type { PlatformSettingsRecord } from '../shared/types.ts';

let plansSeeded = false;
let settingsSeeded = false;

export const DEFAULT_PLATFORM_SETTINGS: PlatformSettingsRecord = {
  identity: {
    productName: 'VornRoom',
    descriptionFa: 'پلتفرم کلاس آنلاین، وبینار و فروش بلیط آموزشی با طراحی شیشه‌ای و تسویه تومانی',
    descriptionEn: 'Persian-first online learning, webinar, and live meeting platform by Vorn-Rift',
    supportEmail: 'support@vornroom.ir',
    supportPhone: '',
    defaultTheme: 'system',
    defaultLocale: 'fa',
  },
  registration: {
    allowRegistration: true,
    allowGuestMode: true,
    allowOptionalGoogleOAuth: true,
    minUsernameLength: 3,
    minPasswordLength: 8,
    requireStrongPassword: true,
    sessionTtlHours: 24,
    rememberMeDays: 14,
    maxFailedLogins: 5,
    lockoutMinutes: 15,
  },
  limits: {
    maxParticipantsPerEvent: 1000,
    defaultEventMaxParticipants: 250,
    maxOrgsPerUser: 10,
    defaultStorageQuotaMb: 250,
    maxConcurrentSessions: 100,
    apiRateLimitPerMin: 60,
  },
  featureFlags: {
    registration: true,
    guestMode: true,
    aiFeatures: true,
    recording: true,
    breakoutRooms: true,
    advancedAnalytics: true,
    apiAccess: true,
    webhooks: true,
    organizations: true,
    promotions: true,
  },
  paymentGateways: {
    activeProvider: 'sandbox',
    currency: 'TOMAN',
    refundsSupported: true,
    merchantLabel: 'VornRoom Sandbox Gateway',
  },
  bootstrapCompleted: false,
};

export async function ensurePlatformSettings(): Promise<typeof platformSettings.$inferSelect> {
  const existing = await db.select().from(platformSettings).where(eq(platformSettings.id, 1)).limit(1);
  if (existing.length > 0) {
    settingsSeeded = true;
    return existing[0];
  }
  const [inserted] = await db
    .insert(platformSettings)
    .values({
      id: 1,
      ...DEFAULT_PLATFORM_SETTINGS,
    })
    .onConflictDoNothing()
    .returning();
  if (inserted) {
    settingsSeeded = true;
    return inserted;
  }
  const fallback = await db.select().from(platformSettings).where(eq(platformSettings.id, 1)).limit(1);
  settingsSeeded = true;
  return fallback[0] ?? ({ id: 1, ...DEFAULT_PLATFORM_SETTINGS, updatedByUserId: null, updatedAt: new Date() } as typeof platformSettings.$inferSelect);
}

export function resetSettingsSeedCache() {
  settingsSeeded = false;
  void settingsSeeded;
}

export async function ensureBaselinePlans() {
  if (plansSeeded) return;
  try {
    await ensurePlatformSettings();
    const existing = await db.select().from(plans);
    if (existing.length === 0) {
      const inserted = await db
        .insert(plans)
        .values([
          {
            slug: 'free',
            nameFa: 'رایگان',
            nameEn: 'Free Starter',
            targetFa: 'مناسب کلاس‌های کوچک و شروع سریع',
            targetEn: 'For independent educators starting small classrooms',
            descriptionFa: 'امکانات پایه برای کلاس‌های کوچک، گفتگوی متنی و تخته سفید',
            descriptionEn: 'Starter tier for small classes and core meeting tools',
            monthlyToman: 0,
            annualToman: 0,
            currency: 'TOMAN',
            trialDays: 0,
            maxParticipants: 25,
            maxDurationMinutes: 45,
            maxConcurrentEvents: 1,
            maxRooms: 1,
            maxMembers: 3,
            recordingAllowed: false,
            storageQuotaMb: 250,
            aiMonthlyCredits: 2,
            breakoutAllowed: false,
            whiteboardProAllowed: true,
            apiAllowed: false,
            webhooksAllowed: false,
            featureFlags: { recording: false, breakouts: false, api: false, webhooks: false, ai: true },
            addons: [],
            version: 1,
            isActive: true,
            isArchived: false,
          },
          {
            slug: 'pro_educator',
            nameFa: 'مدرس حرفه‌ای',
            nameEn: 'Pro Educator',
            targetFa: 'مناسب دوره‌ها، کارگاه‌ها و وبینارهای تخصصی',
            targetEn: 'For active educators hosting live classes and ticketed webinars',
            descriptionFa: 'ظرفیت بالاتر، ضبط جلسات، اتاق‌های گروهی و بلیط‌فروشی وبینار',
            descriptionEn: 'Higher capacity, recording, breakout rooms, and webinar ticketing',
            monthlyToman: 490000,
            annualToman: 4704000,
            currency: 'TOMAN',
            trialDays: 7,
            maxParticipants: 250,
            maxDurationMinutes: 240,
            maxConcurrentEvents: 3,
            maxRooms: 5,
            maxMembers: 15,
            recordingAllowed: true,
            storageQuotaMb: 5120,
            aiMonthlyCredits: 25,
            breakoutAllowed: true,
            whiteboardProAllowed: true,
            apiAllowed: false,
            webhooksAllowed: false,
            featureFlags: { recording: true, breakouts: true, api: false, webhooks: false, ai: true },
            addons: ['extra_storage'],
            version: 1,
            isActive: true,
            isArchived: false,
          },
          {
            slug: 'business',
            nameFa: 'کسب‌وکار و تیم',
            nameEn: 'Business',
            targetFa: 'مناسب تیم‌های آموزشی و مدیریت دسترسی پیشرفته',
            targetEn: 'For growing teams needing organization permissions and analytics',
            descriptionFa: 'گزارش‌های تحلیلی پیشرفته، نقش‌های سفارشی و کلیدهای API',
            descriptionEn: 'Advanced analytics, custom roles, API keys, and webhooks',
            monthlyToman: 990000,
            annualToman: 9504000,
            currency: 'TOMAN',
            trialDays: 14,
            maxParticipants: 500,
            maxDurationMinutes: 480,
            maxConcurrentEvents: 10,
            maxRooms: 15,
            maxMembers: 50,
            recordingAllowed: true,
            storageQuotaMb: 12288,
            aiMonthlyCredits: 60,
            breakoutAllowed: true,
            whiteboardProAllowed: true,
            apiAllowed: true,
            webhooksAllowed: true,
            featureFlags: { recording: true, breakouts: true, api: true, webhooks: true, ai: true },
            addons: ['extra_storage', 'api_pack'],
            version: 1,
            isActive: true,
            isArchived: false,
          },
          {
            slug: 'institute',
            nameFa: 'آموزشگاه و سازمان',
            nameEn: 'Training Institute',
            targetFa: 'مناسب آموزشگاه‌ها، بلیط‌فروشی وبینار و تیم‌های چندمدرسی',
            targetEn: 'For training institutes with ticketing, custom RBAC, and API integrations',
            descriptionFa: 'مدیریت کامل آموزشگاه، ظرفیت بالا، API اختصاصی و فضای ذخیره‌سازی گسترده',
            descriptionEn: 'Enterprise-grade multi-instructor institute workspace',
            monthlyToman: 1490000,
            annualToman: 14304000,
            currency: 'TOMAN',
            trialDays: 14,
            maxParticipants: 1000,
            maxDurationMinutes: 720,
            maxConcurrentEvents: 25,
            maxRooms: 50,
            maxMembers: 150,
            recordingAllowed: true,
            storageQuotaMb: 25600,
            aiMonthlyCredits: 120,
            breakoutAllowed: true,
            whiteboardProAllowed: true,
            apiAllowed: true,
            webhooksAllowed: true,
            featureFlags: { recording: true, breakouts: true, api: true, webhooks: true, ai: true },
            addons: ['extra_storage', 'api_pack', 'custom_branding'],
            version: 1,
            isActive: true,
            isArchived: false,
          },
        ])
        .onConflictDoNothing()
        .returning();

      for (const p of inserted) {
        await db.insert(planPriceVersions).values({
          planId: p.id,
          version: p.version,
          monthlyToman: p.monthlyToman,
          annualToman: p.annualToman,
          currency: p.currency,
        });
      }
    }
    plansSeeded = true;
  } catch (err) {
    console.error('Failed to ensure baseline plans:', err);
    throw new Error('Database initialization failed.', { cause: err });
  }
}

export async function syncFirebaseUser(params: {
  uid: string;
  email: string;
  name?: string;
  picture?: string;
  provider?: string;
}) {
  try {
    const existing = await db.select().from(users).where(eq(users.uid, params.uid));
    const displayName =
      params.name?.trim() || (params.email ? params.email.split('@')[0] : '') || 'کاربر VornRoom';

    if (existing.length > 0) {
      const current = existing[0];
      const patch: Partial<typeof users.$inferInsert> = {};
      if (params.email && params.email !== current.email && !params.email.endsWith('@oauth.local')) {
        patch.email = params.email;
      }
      if (params.picture && params.picture !== current.avatarUrl) {
        patch.avatarUrl = params.picture;
      }
      if (Object.keys(patch).length > 0) {
        const updated = await db
          .update(users)
          .set(patch)
          .where(eq(users.uid, params.uid))
          .returning();
        return updated[0];
      }
      return current;
    }

    const inserted = await db
      .insert(users)
      .values({
        uid: params.uid,
        email: params.email,
        displayName,
        avatarUrl: params.picture ?? null,
        isSuperAdmin: false,
        platformRole: PLATFORM_ROLES.PARTICIPANT,
        status: 'active',
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email: params.email },
      })
      .returning();

    const user = inserted[0];
    await db
      .insert(identityProviderAccounts)
      .values({
        userId: user.id,
        provider: params.provider || 'google',
        providerSubject: params.uid,
        email: params.email,
      })
      .onConflictDoNothing();

    if (params.email) {
      await db
        .update(organizationMemberships)
        .set({ userId: user.id, status: 'active' })
        .where(
          and(
            eq(organizationMemberships.invitedEmail, params.email.toLowerCase()),
            eq(organizationMemberships.status, 'invited'),
          ),
        );
    }

    return user;
  } catch (err) {
    console.error('User sync failed:', err);
    throw new Error('Failed to synchronize user account.', { cause: err });
  }
}

export async function createOrganizationWithDefaults(params: {
  ownerUser: { id: number; email: string; displayName: string };
  name: string;
  workspaceType: 'personal' | 'institute';
  description?: string;
}) {
  await ensureBaselinePlans();
  const freePlanRows = await db.select().from(plans).where(eq(plans.slug, 'free'));
  const freePlan = freePlanRows[0];
  if (!freePlan) throw new Error('Default plan missing');

  const slugBase =
    params.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'workspace';
  const slug = `${slugBase}-${Math.random().toString(36).slice(2, 7)}`;

  const [org] = await db
    .insert(organizations)
    .values({
      name: params.name.trim(),
      slug,
      description: (params.description || '').trim().slice(0, 500),
      workspaceType: params.workspaceType,
      ownerUserId: params.ownerUser.id,
      currencyDisplay: 'toman',
      status: 'active',
    })
    .returning();

  const createdRoles = await db
    .insert(roles)
    .values(
      BUILTIN_ROLE_TEMPLATES.map((tpl) => ({
        organizationId: org.id,
        key: tpl.key,
        nameFa: tpl.nameFa,
        nameEn: tpl.nameEn,
        isSystem: true,
        capabilities: [...tpl.capabilities],
      })),
    )
    .returning();

  const ownerRole = createdRoles.find((r) => r.key === 'org_owner') ?? createdRoles[0];

  await db.insert(organizationMemberships).values({
    organizationId: org.id,
    userId: params.ownerUser.id,
    invitedEmail: (params.ownerUser.email || `user-${params.ownerUser.id}@vornroom.local`).toLowerCase(),
    displayName: params.ownerUser.displayName,
    roleId: ownerRole.id,
    status: 'active',
  });

  await db.insert(subscriptions).values({
    organizationId: org.id,
    planId: freePlan.id,
    billingPeriod: 'monthly',
    status: 'active',
    priceSnapshotToman: freePlan.monthlyToman,
    planVersion: freePlan.version,
  });

  return org;
}

