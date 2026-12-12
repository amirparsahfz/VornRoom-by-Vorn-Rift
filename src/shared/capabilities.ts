export const CAPABILITIES = {
  SESSION_CREATE: 'session.create',
  SESSION_MANAGE: 'session.manage',
  SESSION_END: 'session.end',
  MEMBER_INVITE: 'member.invite',
  MEMBER_MANAGE: 'member.manage',
  ROLE_MANAGE: 'role.manage',
  ROOM_MUTE: 'room.mute',
  ROOM_MODERATE_CHAT: 'room.moderate_chat',
  ROOM_ADMIT_LOBBY: 'room.admit_lobby',
  ROOM_MANAGE_BREAKOUTS: 'room.manage_breakouts',
  ROOM_DRAW_WHITEBOARD: 'room.draw_whiteboard',
  ROOM_GRANT_WHITEBOARD: 'room.grant_whiteboard',
  ROOM_SHARE_SCREEN: 'room.share_screen',
  ROOM_UPLOAD_FILES: 'room.upload_files',
  RECORDING_START_STOP: 'recording.start_stop',
  RECORDING_DOWNLOAD: 'recording.download',
  ATTENDANCE_VIEW: 'attendance.view',
  ATTENDANCE_CORRECT: 'attendance.correct',
  ATTENDANCE_EXPORT: 'attendance.export',
  BILLING_MANAGE: 'billing.manage',
  AI_ENABLE: 'ai.enable',
  AI_VIEW: 'ai.view',
  AI_DELETE: 'ai.delete',
  API_MANAGE: 'api.manage',
  ORG_SETTINGS: 'org.settings',
} as const;

export type Capability = (typeof CAPABILITIES)[keyof typeof CAPABILITIES];

export const PLATFORM_ROLES = {
  SUPER_ADMIN: 'SUPER_ADMIN',
  PLATFORM_ADMIN: 'PLATFORM_ADMIN',
  SUPPORT_ADMIN: 'SUPPORT_ADMIN',
  ORGANIZATION_OWNER: 'ORGANIZATION_OWNER',
  ORGANIZATION_ADMIN: 'ORGANIZATION_ADMIN',
  ORGANIZATION_MANAGER: 'ORGANIZATION_MANAGER',
  INSTRUCTOR: 'INSTRUCTOR',
  ASSISTANT: 'ASSISTANT',
  PARTICIPANT: 'PARTICIPANT',
  GUEST: 'GUEST',
} as const;

export type PlatformRole = (typeof PLATFORM_ROLES)[keyof typeof PLATFORM_ROLES];

export const PLATFORM_PERMISSIONS = {
  USERS_VIEW: 'users.view',
  USERS_CREATE: 'users.create',
  USERS_UPDATE: 'users.update',
  USERS_SUSPEND: 'users.suspend',
  USERS_DELETE: 'users.delete',
  ORGANIZATIONS_VIEW: 'organizations.view',
  ORGANIZATIONS_CREATE: 'organizations.create',
  ORGANIZATIONS_UPDATE: 'organizations.update',
  ORGANIZATIONS_SUSPEND: 'organizations.suspend',
  SUBSCRIPTIONS_VIEW: 'subscriptions.view',
  SUBSCRIPTIONS_MANAGE: 'subscriptions.manage',
  PRICING_MANAGE: 'pricing.manage',
  PAYMENTS_VIEW: 'payments.view',
  PAYMENTS_REFUND: 'payments.refund',
  MEETINGS_MANAGE: 'meetings.manage',
  WEBINARS_MANAGE: 'webinars.manage',
  CLASSROOMS_MANAGE: 'classrooms.manage',
  ANALYTICS_VIEW: 'analytics.view',
  SETTINGS_MANAGE: 'settings.manage',
  SECURITY_AUDIT: 'security.audit',
  ADMIN_MANAGE: 'admin.manage',
} as const;

export type PlatformPermission = (typeof PLATFORM_PERMISSIONS)[keyof typeof PLATFORM_PERMISSIONS];

export const ALL_PLATFORM_PERMISSIONS: PlatformPermission[] = Object.values(PLATFORM_PERMISSIONS);

export const PLATFORM_ROLE_DEFINITIONS: {
  key: PlatformRole;
  nameFa: string;
  nameEn: string;
  scope: 'platform' | 'organization' | 'session';
  permissions: PlatformPermission[];
}[] = [
  {
    key: PLATFORM_ROLES.SUPER_ADMIN,
    nameFa: 'مدیر کل پلتفرم',
    nameEn: 'Super Admin',
    scope: 'platform',
    permissions: ALL_PLATFORM_PERMISSIONS,
  },
  {
    key: PLATFORM_ROLES.PLATFORM_ADMIN,
    nameFa: 'مدیر عملیات پلتفرم',
    nameEn: 'Platform Admin',
    scope: 'platform',
    permissions: ALL_PLATFORM_PERMISSIONS.filter((p) => p !== PLATFORM_PERMISSIONS.ADMIN_MANAGE),
  },
  {
    key: PLATFORM_ROLES.SUPPORT_ADMIN,
    nameFa: 'مدیر پشتیبانی',
    nameEn: 'Support Admin',
    scope: 'platform',
    permissions: [
      PLATFORM_PERMISSIONS.USERS_VIEW,
      PLATFORM_PERMISSIONS.USERS_UPDATE,
      PLATFORM_PERMISSIONS.ORGANIZATIONS_VIEW,
      PLATFORM_PERMISSIONS.SUBSCRIPTIONS_VIEW,
      PLATFORM_PERMISSIONS.PAYMENTS_VIEW,
      PLATFORM_PERMISSIONS.ANALYTICS_VIEW,
      PLATFORM_PERMISSIONS.SECURITY_AUDIT,
    ],
  },
  {
    key: PLATFORM_ROLES.ORGANIZATION_OWNER,
    nameFa: 'مالک سازمان',
    nameEn: 'Organization Owner',
    scope: 'organization',
    permissions: [
      PLATFORM_PERMISSIONS.MEETINGS_MANAGE,
      PLATFORM_PERMISSIONS.WEBINARS_MANAGE,
      PLATFORM_PERMISSIONS.CLASSROOMS_MANAGE,
    ],
  },
  {
    key: PLATFORM_ROLES.ORGANIZATION_ADMIN,
    nameFa: 'مدیر سازمان',
    nameEn: 'Organization Admin',
    scope: 'organization',
    permissions: [
      PLATFORM_PERMISSIONS.MEETINGS_MANAGE,
      PLATFORM_PERMISSIONS.WEBINARS_MANAGE,
      PLATFORM_PERMISSIONS.CLASSROOMS_MANAGE,
    ],
  },
  {
    key: PLATFORM_ROLES.ORGANIZATION_MANAGER,
    nameFa: 'سرپرست سازمان',
    nameEn: 'Organization Manager',
    scope: 'organization',
    permissions: [PLATFORM_PERMISSIONS.MEETINGS_MANAGE, PLATFORM_PERMISSIONS.CLASSROOMS_MANAGE],
  },
  {
    key: PLATFORM_ROLES.INSTRUCTOR,
    nameFa: 'مدرس',
    nameEn: 'Instructor',
    scope: 'session',
    permissions: [PLATFORM_PERMISSIONS.CLASSROOMS_MANAGE, PLATFORM_PERMISSIONS.WEBINARS_MANAGE],
  },
  {
    key: PLATFORM_ROLES.ASSISTANT,
    nameFa: 'دستیار مدرس',
    nameEn: 'Assistant',
    scope: 'session',
    permissions: [],
  },
  {
    key: PLATFORM_ROLES.PARTICIPANT,
    nameFa: 'فراگیر / شرکت‌کننده',
    nameEn: 'Participant',
    scope: 'session',
    permissions: [],
  },
  {
    key: PLATFORM_ROLES.GUEST,
    nameFa: 'مهمان',
    nameEn: 'Guest',
    scope: 'session',
    permissions: [],
  },
];

export const PLATFORM_CUSTOM_PERMISSIONS_MARKER = '__custom__';

export function resolveEffectivePlatformPermissions(
  platformRole: string | null | undefined,
  explicitPermissions: string[] | null | undefined,
  isSuperAdmin?: boolean,
): PlatformPermission[] {
  if (isSuperAdmin || platformRole === PLATFORM_ROLES.SUPER_ADMIN) {
    return ALL_PLATFORM_PERMISSIONS;
  }
  if (!isPlatformAdminRole(platformRole, isSuperAdmin)) {
    return [];
  }
  const valid = new Set<string>(ALL_PLATFORM_PERMISSIONS);
  if (Array.isArray(explicitPermissions) && explicitPermissions.includes(PLATFORM_CUSTOM_PERMISSIONS_MARKER)) {
    const narrowed = new Set<PlatformPermission>();
    for (const p of explicitPermissions) {
      if (valid.has(p)) narrowed.add(p as PlatformPermission);
    }
    return Array.from(narrowed);
  }
  const roleDef = PLATFORM_ROLE_DEFINITIONS.find((r) => r.key === platformRole);
  const merged = new Set<PlatformPermission>(roleDef?.permissions ?? []);
  if (Array.isArray(explicitPermissions)) {
    for (const p of explicitPermissions) {
      if (valid.has(p)) merged.add(p as PlatformPermission);
    }
  }
  return Array.from(merged);
}

export function isPlatformAdminRole(platformRole: string | null | undefined, isSuperAdmin?: boolean): boolean {
  if (isSuperAdmin) return true;
  return (
    platformRole === PLATFORM_ROLES.SUPER_ADMIN ||
    platformRole === PLATFORM_ROLES.PLATFORM_ADMIN ||
    platformRole === PLATFORM_ROLES.SUPPORT_ADMIN
  );
}

export interface PermissionGroup {
  id: string;
  labelFa: string;
  labelEn: string;
  items: { key: Capability; labelFa: string; labelEn: string }[];
}

export const PERMISSION_GROUPS: PermissionGroup[] = [
  {
    id: 'sessions',
    labelFa: 'جلسات و اتاق زنده',
    labelEn: 'Sessions & Room Lifecycle',
    items: [
      { key: CAPABILITIES.SESSION_CREATE, labelFa: 'ایجاد جلسه فوری', labelEn: 'Create instant session' },
      { key: CAPABILITIES.SESSION_MANAGE, labelFa: 'مدیریت تنظیمات و دعوت‌نامه‌ها', labelEn: 'Manage session & invites' },
      { key: CAPABILITIES.SESSION_END, labelFa: 'پایان جلسه برای همه', labelEn: 'End session for all' },
    ],
  },
  {
    id: 'moderation',
    labelFa: 'مدیریت شرکت‌کنندگان و محتوا',
    labelEn: 'Moderation & Collaboration',
    items: [
      { key: CAPABILITIES.ROOM_MUTE, labelFa: 'قطع صدا و دوربین شرکت‌کنندگان', labelEn: 'Mute/disable participant media' },
      { key: CAPABILITIES.ROOM_MODERATE_CHAT, labelFa: 'حذف پیام و مدیریت گفتگو/پرسش', labelEn: 'Moderate chat & Q&A' },
      { key: CAPABILITIES.ROOM_ADMIT_LOBBY, labelFa: 'پذیرش افراد از اتاق انتظار', labelEn: 'Admit lobby participants' },
      { key: CAPABILITIES.ROOM_MANAGE_BREAKOUTS, labelFa: 'مدیریت اتاق‌های گروهی', labelEn: 'Manage breakout rooms' },
      { key: CAPABILITIES.ROOM_DRAW_WHITEBOARD, labelFa: 'طراحی روی تخته سفید', labelEn: 'Draw on whiteboard' },
      { key: CAPABILITIES.ROOM_GRANT_WHITEBOARD, labelFa: 'اعطای دسترسی تخته سفید به فراگیران', labelEn: 'Grant whiteboard access' },
      { key: CAPABILITIES.ROOM_SHARE_SCREEN, labelFa: 'اشتراک‌گذاری صفحه نمایش', labelEn: 'Share screen' },
      { key: CAPABILITIES.ROOM_UPLOAD_FILES, labelFa: 'بارگذاری جزوه و ارائه', labelEn: 'Upload presentation files' },
    ],
  },
  {
    id: 'operations',
    labelFa: 'ضبط، حضور و غیاب و هوش مصنوعی',
    labelEn: 'Recording, Attendance & AI',
    items: [
      { key: CAPABILITIES.RECORDING_START_STOP, labelFa: 'شروع و توقف دستی ضبط', labelEn: 'Start/stop manual recording' },
      { key: CAPABILITIES.RECORDING_DOWNLOAD, labelFa: 'مشاهده و دانلود فایل ضبط', labelEn: 'View & download recordings' },
      { key: CAPABILITIES.ATTENDANCE_VIEW, labelFa: 'مشاهده گزارش حضور و غیاب', labelEn: 'View attendance reports' },
      { key: CAPABILITIES.ATTENDANCE_CORRECT, labelFa: 'ثبت اصلاح ممیزی‌شده حضور', labelEn: 'Apply audited attendance corrections' },
      { key: CAPABILITIES.ATTENDANCE_EXPORT, labelFa: 'خروجی CSV و XLSX', labelEn: 'Export CSV/XLSX' },
      { key: CAPABILITIES.AI_ENABLE, labelFa: 'فعال‌سازی هوش مصنوعی با رضایت', labelEn: 'Enable consent-based AI' },
      { key: CAPABILITIES.AI_VIEW, labelFa: 'مشاهده رونوشت و خلاصه هوشمند', labelEn: 'View AI summaries' },
      { key: CAPABILITIES.AI_DELETE, labelFa: 'حذف خروجی‌های هوش مصنوعی', labelEn: 'Delete AI artifacts' },
    ],
  },
  {
    id: 'organization',
    labelFa: 'سازمان، نقش‌ها و صورتحساب',
    labelEn: 'Organization, Billing & API',
    items: [
      { key: CAPABILITIES.MEMBER_INVITE, labelFa: 'دعوت و ورود گروهی اعضا', labelEn: 'Invite & bulk import members' },
      { key: CAPABILITIES.MEMBER_MANAGE, labelFa: 'ویرایش و غیرفعال‌سازی اعضا', labelEn: 'Edit & deactivate members' },
      { key: CAPABILITIES.ROLE_MANAGE, labelFa: 'تعریف نقش سفارشی و سطح دسترسی', labelEn: 'Manage custom roles' },
      { key: CAPABILITIES.ORG_SETTINGS, labelFa: 'تنظیمات و لوگوی سازمان', labelEn: 'Organization profile & logo' },
      { key: CAPABILITIES.BILLING_MANAGE, labelFa: 'مدیریت اشتراک و پرداخت', labelEn: 'Billing & subscription' },
      { key: CAPABILITIES.API_MANAGE, labelFa: 'کلیدهای API و وب‌هوک‌ها', labelEn: 'API keys & webhooks' },
    ],
  },
];

export const BUILTIN_ROLE_TEMPLATES: {
  key: string;
  nameFa: string;
  nameEn: string;
  capabilities: Capability[];
}[] = [
  {
    key: 'org_owner',
    nameFa: 'مالک سازمان',
    nameEn: 'Organization Owner',
    capabilities: Object.values(CAPABILITIES),
  },
  {
    key: 'org_admin',
    nameFa: 'مدیر سازمان',
    nameEn: 'Organization Admin',
    capabilities: Object.values(CAPABILITIES).filter((c) => c !== CAPABILITIES.BILLING_MANAGE),
  },
  {
    key: 'instructor',
    nameFa: 'مدرس / برگزارکننده',
    nameEn: 'Instructor / Organizer',
    capabilities: [
      CAPABILITIES.SESSION_CREATE,
      CAPABILITIES.SESSION_MANAGE,
      CAPABILITIES.SESSION_END,
      CAPABILITIES.MEMBER_INVITE,
      CAPABILITIES.ROOM_MUTE,
      CAPABILITIES.ROOM_MODERATE_CHAT,
      CAPABILITIES.ROOM_ADMIT_LOBBY,
      CAPABILITIES.ROOM_MANAGE_BREAKOUTS,
      CAPABILITIES.ROOM_DRAW_WHITEBOARD,
      CAPABILITIES.ROOM_GRANT_WHITEBOARD,
      CAPABILITIES.ROOM_SHARE_SCREEN,
      CAPABILITIES.ROOM_UPLOAD_FILES,
      CAPABILITIES.RECORDING_START_STOP,
      CAPABILITIES.RECORDING_DOWNLOAD,
      CAPABILITIES.ATTENDANCE_VIEW,
      CAPABILITIES.ATTENDANCE_CORRECT,
      CAPABILITIES.ATTENDANCE_EXPORT,
      CAPABILITIES.AI_ENABLE,
      CAPABILITIES.AI_VIEW,
    ],
  },
  {
    key: 'moderator',
    nameFa: 'ناظر / دستیار',
    nameEn: 'Moderator / Assistant',
    capabilities: [
      CAPABILITIES.ROOM_MUTE,
      CAPABILITIES.ROOM_MODERATE_CHAT,
      CAPABILITIES.ROOM_ADMIT_LOBBY,
      CAPABILITIES.ROOM_MANAGE_BREAKOUTS,
      CAPABILITIES.ROOM_DRAW_WHITEBOARD,
      CAPABILITIES.ATTENDANCE_VIEW,
    ],
  },
  {
    key: 'participant',
    nameFa: 'فراگیر / شرکت‌کننده',
    nameEn: 'Participant',
    capabilities: [CAPABILITIES.ROOM_SHARE_SCREEN],
  },
];

export type SessionTemplate = 'class' | 'webinar' | 'meeting' | 'hybrid';

export interface RoomToolRegistryItem {
  id: string;
  labelFa: string;
  labelEn: string;
  requiredCapability?: Capability;
  supportedModes: SessionTemplate[];
  defaultEnabledInModes: SessionTemplate[];
}

export const ROOM_TOOL_REGISTRY: RoomToolRegistryItem[] = [
  {
    id: 'whiteboard',
    labelFa: 'تخته سفید تعاملی',
    labelEn: 'Whiteboard',
    supportedModes: ['class', 'webinar', 'meeting', 'hybrid'],
    defaultEnabledInModes: ['class', 'hybrid'],
  },
  {
    id: 'files',
    labelFa: 'جزوات و فایل‌ها',
    labelEn: 'Presentations & Files',
    supportedModes: ['class', 'webinar', 'meeting', 'hybrid'],
    defaultEnabledInModes: ['class', 'webinar', 'hybrid'],
  },
  {
    id: 'chat',
    labelFa: 'گفتگوی متنی',
    labelEn: 'Chat',
    supportedModes: ['class', 'webinar', 'meeting', 'hybrid'],
    defaultEnabledInModes: ['class', 'webinar', 'meeting', 'hybrid'],
  },
  {
    id: 'qa',
    labelFa: 'پرسش و پاسخ',
    labelEn: 'Q&A',
    supportedModes: ['class', 'webinar', 'meeting', 'hybrid'],
    defaultEnabledInModes: ['class', 'webinar', 'hybrid'],
  },
  {
    id: 'polls',
    labelFa: 'نظرسنجی و آزمونک',
    labelEn: 'Polls & Quick Quiz',
    supportedModes: ['class', 'webinar', 'meeting', 'hybrid'],
    defaultEnabledInModes: ['class', 'webinar', 'hybrid'],
  },
  {
    id: 'breakouts',
    labelFa: 'اتاق‌های گروهی',
    labelEn: 'Breakout Rooms',
    requiredCapability: CAPABILITIES.ROOM_MANAGE_BREAKOUTS,
    supportedModes: ['class', 'meeting', 'hybrid'],
    defaultEnabledInModes: ['class', 'meeting', 'hybrid'],
  },
  {
    id: 'ai',
    labelFa: 'دستیار هوشمند',
    labelEn: 'AI Assistant',
    requiredCapability: CAPABILITIES.AI_ENABLE,
    supportedModes: ['class', 'webinar', 'meeting', 'hybrid'],
    defaultEnabledInModes: ['class', 'webinar', 'meeting', 'hybrid'],
  },
];
