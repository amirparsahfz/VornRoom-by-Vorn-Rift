import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Building2,
  CreditCard,
  FileText,
  Layers,
  LayoutDashboard,
  LifeBuoy,
  Lock,
  Megaphone,
  Radio,
  RefreshCw,
  Settings,
  Shield,
  ShieldAlert,
  Tag,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { authFetch, setMemorySessionToken } from '../lib/authClient.ts';
import { isPlatformAdminRole, PLATFORM_PERMISSIONS } from '../shared/capabilities.ts';
import type { PlatformSettingsRecord } from '../shared/types.ts';
import { SuperAdminBootstrapCard } from './AuthAndOnboarding.tsx';
import { WorkspaceShell } from './layout/WorkspaceShell.tsx';
import type { NavGroup } from './navigation/SidebarNav.tsx';
import { VornLogoIcon } from './VornLogoIcon.tsx';
import {
  AlertBanner,
  Button,
  Card,
  FormField,
  Input,
  SearchInput,
  Skeleton,
} from './ui/index.ts';

const OverviewModule = lazy(() =>
  import('./admin/AdminTelemetryModules.tsx').then((m) => ({ default: m.OverviewModule })),
);
const AnalyticsModule = lazy(() =>
  import('./admin/AdminTelemetryModules.tsx').then((m) => ({ default: m.AnalyticsModule })),
);
const HealthModule = lazy(() =>
  import('./admin/AdminTelemetryModules.tsx').then((m) => ({ default: m.HealthModule })),
);
const UsersModule = lazy(() =>
  import('./admin/AdminIdentityModules.tsx').then((m) => ({ default: m.UsersModule })),
);
const OrganizationsModule = lazy(() =>
  import('./admin/AdminIdentityModules.tsx').then((m) => ({ default: m.OrganizationsModule })),
);
const RolesModule = lazy(() =>
  import('./admin/AdminIdentityModules.tsx').then((m) => ({ default: m.RolesModule })),
);
const EventsModule = lazy(() =>
  import('./admin/AdminIdentityModules.tsx').then((m) => ({ default: m.EventsModule })),
);
const SubscriptionsModule = lazy(() =>
  import('./admin/AdminBillingModules.tsx').then((m) => ({ default: m.SubscriptionsModule })),
);
const PlansModule = lazy(() =>
  import('./admin/AdminBillingModules.tsx').then((m) => ({ default: m.PlansModule })),
);
const PaymentsModule = lazy(() =>
  import('./admin/AdminBillingModules.tsx').then((m) => ({ default: m.PaymentsModule })),
);
const CouponsModule = lazy(() =>
  import('./admin/AdminBillingModules.tsx').then((m) => ({ default: m.CouponsModule })),
);
const AnnouncementsModule = lazy(() =>
  import('./admin/AdminOpsModules.tsx').then((m) => ({ default: m.AnnouncementsModule })),
);
const SupportModule = lazy(() =>
  import('./admin/AdminOpsModules.tsx').then((m) => ({ default: m.SupportModule })),
);
const AuditModule = lazy(() =>
  import('./admin/AdminOpsModules.tsx').then((m) => ({ default: m.AuditModule })),
);
const SecurityModule = lazy(() =>
  import('./admin/AdminOpsModules.tsx').then((m) => ({ default: m.SecurityModule })),
);
const SettingsModule = lazy(() =>
  import('./admin/AdminOpsModules.tsx').then((m) => ({ default: m.SettingsModule })),
);
const AccountSettingsModal = lazy(() =>
  import('./AccountSettingsModal.tsx').then((m) => ({ default: m.AccountSettingsModal })),
);

type AdminModuleId =
  | 'overview'
  | 'users'
  | 'organizations'
  | 'roles'
  | 'subscriptions'
  | 'plans'
  | 'payments'
  | 'coupons'
  | 'events'
  | 'analytics'
  | 'announcements'
  | 'support'
  | 'audit'
  | 'security'
  | 'settings'
  | 'health';

const VALID_MODULES: AdminModuleId[] = [
  'overview',
  'users',
  'organizations',
  'roles',
  'subscriptions',
  'plans',
  'payments',
  'coupons',
  'events',
  'analytics',
  'announcements',
  'support',
  'audit',
  'security',
  'settings',
  'health',
];

function getModuleFromUrl(): AdminModuleId {
  try {
    const m = new URLSearchParams(window.location.search).get('module');
    if (m && (VALID_MODULES as string[]).includes(m)) return m as AdminModuleId;
  } catch {
    /* ignore */
  }
  return 'overview';
}

export const SuperAdminConsole: React.FC = () => {
  const {
    locale,
    profile,
    isGuest,
    authLoading,
    needsBootstrap,
    loginLocal,
    navigate,
    refreshMe,
    refreshBootstrapStatus,
  } = useApp();
  const isFa = locale === 'fa';

  const [activeModule, setActiveModuleState] = useState<AdminModuleId>(getModuleFromUrl);
  const [accountOpen, setAccountOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Super Admin login gate
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginMfa, setLoginMfa] = useState('');
  const [mfaPrompt, setMfaPrompt] = useState(false);
  const [loginErr, setLoginErr] = useState('');

  // Filters
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [globalSearch, setGlobalSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState('');
  const [includeGuests, setIncludeGuests] = useState(false);
  const [paymentStatusFilter, setPaymentStatusFilter] = useState('');
  const [analyticsDays, setAnalyticsDays] = useState(30);

  // Module data
  const [overview, setOverview] = useState<any>(null);
  const [usersList, setUsersList] = useState<any[]>([]);
  const [orgsList, setOrgsList] = useState<any[]>([]);
  const [rolesData, setRolesData] = useState<any>(null);
  const [subsData, setSubsData] = useState<any>(null);
  const [plansData, setPlansData] = useState<any>(null);
  const [paymentsData, setPaymentsData] = useState<any>(null);
  const [couponsData, setCouponsData] = useState<any>(null);
  const [eventsData, setEventsData] = useState<any>(null);
  const [analyticsData, setAnalyticsData] = useState<any>(null);
  const [announcementsList, setAnnouncementsList] = useState<any[]>([]);
  const [supportData, setSupportData] = useState<any>(null);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [securityData, setSecurityData] = useState<any>(null);
  const [platformSettingsState, setPlatformSettingsState] = useState<PlatformSettingsRecord | null>(null);
  const [healthData, setHealthData] = useState<any>(null);

  const setActiveModule = useCallback((nextMod: AdminModuleId) => {
    setActiveModuleState(nextMod);
    try {
      const url = new URL(window.location.href);
      if (nextMod === 'overview') url.searchParams.delete('module');
      else url.searchParams.set('module', nextMod);
      window.history.pushState({}, '', `${url.pathname}${url.search}`);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const onPopState = () => setActiveModuleState(getModuleFromUrl());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const hasPerm = useCallback(
    (perm: string) => {
      if (!profile || isGuest || !isPlatformAdminRole(profile.platformRole, profile.isSuperAdmin)) return false;
      if (profile.isSuperAdmin || profile.platformRole === 'SUPER_ADMIN') return true;
      return profile.platformPermissions?.includes(perm as never) ?? false;
    },
    [profile, isGuest],
  );

  const hasAnyAdminAccess = Boolean(
    profile && !isGuest && isPlatformAdminRole(profile.platformRole, profile.isSuperAdmin),
  );

  const clearAdminState = useCallback(() => {
    setOverview(null);
    setUsersList([]);
    setOrgsList([]);
    setRolesData(null);
    setSubsData(null);
    setPlansData(null);
    setPaymentsData(null);
    setCouponsData(null);
    setEventsData(null);
    setAnalyticsData(null);
    setAnnouncementsList([]);
    setSupportData(null);
    setAuditLogs([]);
    setSecurityData(null);
    setPlatformSettingsState(null);
    setHealthData(null);
  }, []);

  useEffect(() => {
    if (!hasAnyAdminAccess) {
      clearAdminState();
    }
  }, [hasAnyAdminAccess, clearAdminState]);

  const assertAdminResponse = useCallback(
    async (r: Response): Promise<Response> => {
      if (r.status === 401 || r.status === 403) {
        clearAdminState();
        if (r.status === 401) {
          setMemorySessionToken(null);
        }
        await refreshMe();
        const body = await r.json().catch(() => ({}));
        throw new Error(body.error || (r.status === 401 ? 'Session expired.' : 'Access denied.'));
      }
      if (!r.ok) {
        const body = await r.json().catch(() => ({}));
        throw new Error(body.error || 'Failed');
      }
      return r;
    },
    [clearAdminState, refreshMe],
  );

  const navGroups: NavGroup[] = useMemo(() => {
    const groups: NavGroup[] = [
      {
        id: 'telemetry',
        label: isFa ? 'دید کلی و تحلیل' : 'Overview & Telemetry',
        items: [
          ...(hasPerm(PLATFORM_PERMISSIONS.ANALYTICS_VIEW)
            ? [
                { id: 'overview', icon: Layers, label: isFa ? 'نمای کلی' : 'Overview' },
                { id: 'analytics', icon: BarChart3, label: isFa ? 'تحلیل پلتفرم' : 'Analytics' },
                { id: 'health', icon: Activity, label: isFa ? 'سلامت سیستم' : 'System Health' },
              ]
            : []),
        ],
      },
      {
        id: 'tenants',
        label: isFa ? 'کاربران و سازمان‌ها' : 'Identity & Organizations',
        items: [
          ...(hasPerm(PLATFORM_PERMISSIONS.USERS_VIEW)
            ? [
                {
                  id: 'users',
                  icon: Users,
                  label: isFa ? 'کاربران' : 'Users',
                  badge: usersList.length || undefined,
                },
              ]
            : []),
          ...(hasPerm(PLATFORM_PERMISSIONS.ORGANIZATIONS_VIEW)
            ? [
                {
                  id: 'organizations',
                  icon: Building2,
                  label: isFa ? 'سازمان‌ها' : 'Organizations',
                  badge: orgsList.length || undefined,
                },
              ]
            : []),
          ...(hasPerm(PLATFORM_PERMISSIONS.USERS_VIEW)
            ? [{ id: 'roles', icon: Shield, label: isFa ? 'نقش‌ها و دسترسی' : 'Roles & RBAC' }]
            : []),
          ...(hasPerm(PLATFORM_PERMISSIONS.MEETINGS_MANAGE)
            ? [
                {
                  id: 'events',
                  icon: Radio,
                  label: isFa ? 'رویدادهای زنده' : 'Live Events',
                  badge: overview?.metrics?.activeWsRooms || undefined,
                },
              ]
            : []),
        ],
      },
      {
        id: 'billing',
        label: isFa ? 'مالی و پلن‌ها' : 'Billing & Plans',
        items: [
          ...(hasPerm(PLATFORM_PERMISSIONS.SUBSCRIPTIONS_VIEW)
            ? [{ id: 'subscriptions', icon: RefreshCw, label: isFa ? 'اشتراک‌ها' : 'Subscriptions' }]
            : []),
          ...(hasPerm(PLATFORM_PERMISSIONS.PRICING_MANAGE)
            ? [{ id: 'plans', icon: Layers, label: isFa ? 'قیمت‌گذاری و پلن‌ها' : 'Pricing & Plans' }]
            : []),
          ...(hasPerm(PLATFORM_PERMISSIONS.PAYMENTS_VIEW)
            ? [{ id: 'payments', icon: CreditCard, label: isFa ? 'تراکنش‌ها' : 'Payments' }]
            : []),
          ...(hasPerm(PLATFORM_PERMISSIONS.PRICING_MANAGE)
            ? [{ id: 'coupons', icon: Tag, label: isFa ? 'کدهای تخفیف' : 'Coupons' }]
            : []),
        ],
      },
      {
        id: 'ops',
        label: isFa ? 'عملیات و امنیت' : 'Operations & Security',
        items: [
          ...(hasPerm(PLATFORM_PERMISSIONS.SETTINGS_MANAGE)
            ? [{ id: 'announcements', icon: Megaphone, label: isFa ? 'اطلاعیه‌ها' : 'Announcements' }]
            : []),
          ...(hasPerm(PLATFORM_PERMISSIONS.USERS_VIEW)
            ? [{ id: 'support', icon: LifeBuoy, label: isFa ? 'پشتیبانی و رخدادها' : 'Support' }]
            : []),
          ...(hasPerm(PLATFORM_PERMISSIONS.SECURITY_AUDIT)
            ? [
                { id: 'security', icon: ShieldAlert, label: isFa ? 'امنیت و نشست‌ها' : 'Security & Sessions' },
                { id: 'audit', icon: FileText, label: isFa ? 'گزارش‌های ممیزی' : 'Audit Logs' },
              ]
            : []),
          ...(hasPerm(PLATFORM_PERMISSIONS.SETTINGS_MANAGE)
            ? [{ id: 'settings', icon: Settings, label: isFa ? 'تنظیمات پلتفرم' : 'Platform Settings' }]
            : []),
        ],
      },
    ];
    return groups.filter((g) => g.items.length > 0);
  }, [isFa, hasPerm, usersList.length, orgsList.length, overview]);

  const loadModule = useCallback(
    async (mod: AdminModuleId) => {
      if (!hasAnyAdminAccess) return;
      setError('');
      setBusy(true);
      try {
        if (mod === 'overview') {
          const qs = new URLSearchParams();
          if (dateFrom) qs.set('from', dateFrom);
          if (dateTo) qs.set('to', dateTo);
          const r = await assertAdminResponse(await authFetch(`/api/admin/overview?${qs.toString()}`));
          setOverview(await r.json());
        } else if (mod === 'users') {
          const qs = new URLSearchParams();
          if (globalSearch) qs.set('search', globalSearch);
          if (userRoleFilter) qs.set('role', userRoleFilter);
          if (userStatusFilter) qs.set('status', userStatusFilter);
          if (includeGuests) qs.set('includeGuests', 'true');
          const r = await assertAdminResponse(await authFetch(`/api/admin/users?${qs.toString()}`));
          setUsersList((await r.json()).users || []);
        } else if (mod === 'organizations') {
          const qs = globalSearch ? `?search=${encodeURIComponent(globalSearch)}` : '';
          const r = await assertAdminResponse(await authFetch(`/api/admin/organizations${qs}`));
          setOrgsList((await r.json()).organizations || []);
        } else if (mod === 'roles') {
          const r = await assertAdminResponse(await authFetch('/api/admin/roles'));
          setRolesData(await r.json());
        } else if (mod === 'subscriptions') {
          const [sr, or, pr] = await Promise.all([
            authFetch('/api/admin/subscriptions'),
            authFetch('/api/admin/organizations'),
            authFetch('/api/public/plans'),
          ]);
          await assertAdminResponse(sr);
          await assertAdminResponse(or);
          setSubsData(await sr.json());
          setOrgsList((await or.json()).organizations || []);
          if (pr.ok) setPlansData({ plans: (await pr.json()).plans || [] });
        } else if (mod === 'plans') {
          const r = await assertAdminResponse(await authFetch('/api/admin/plans'));
          setPlansData(await r.json());
        } else if (mod === 'payments') {
          const qs = new URLSearchParams();
          if (globalSearch) qs.set('search', globalSearch);
          if (paymentStatusFilter) qs.set('status', paymentStatusFilter);
          const r = await assertAdminResponse(await authFetch(`/api/admin/payments?${qs.toString()}`));
          setPaymentsData(await r.json());
        } else if (mod === 'coupons') {
          const r = await assertAdminResponse(await authFetch('/api/admin/coupons'));
          setCouponsData(await r.json());
        } else if (mod === 'events') {
          const qs = globalSearch ? `?search=${encodeURIComponent(globalSearch)}` : '';
          const r = await assertAdminResponse(await authFetch(`/api/admin/events${qs}`));
          setEventsData(await r.json());
        } else if (mod === 'analytics') {
          const r = await assertAdminResponse(await authFetch(`/api/admin/analytics?days=${analyticsDays}`));
          setAnalyticsData(await r.json());
        } else if (mod === 'announcements') {
          const r = await assertAdminResponse(await authFetch('/api/admin/announcements'));
          setAnnouncementsList((await r.json()).announcements || []);
        } else if (mod === 'support') {
          const r = await assertAdminResponse(await authFetch('/api/admin/support'));
          setSupportData(await r.json());
        } else if (mod === 'audit') {
          const qs = globalSearch ? `?search=${encodeURIComponent(globalSearch)}` : '';
          const r = await assertAdminResponse(await authFetch(`/api/admin/audit-logs${qs}`));
          setAuditLogs((await r.json()).events || []);
        } else if (mod === 'security') {
          const r = await assertAdminResponse(await authFetch('/api/admin/security'));
          setSecurityData(await r.json());
        } else if (mod === 'settings') {
          const r = await assertAdminResponse(await authFetch('/api/admin/settings'));
          setPlatformSettingsState((await r.json()).settings);
        } else if (mod === 'health') {
          const r = await assertAdminResponse(await authFetch('/api/admin/health'));
          setHealthData((await r.json()).health);
        }
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Unable to load module data.');
      } finally {
        setBusy(false);
      }
    },
    [
      hasAnyAdminAccess,
      assertAdminResponse,
      dateFrom,
      dateTo,
      globalSearch,
      userRoleFilter,
      userStatusFilter,
      includeGuests,
      paymentStatusFilter,
      analyticsDays,
    ],
  );

  useEffect(() => {
    if (hasAnyAdminAccess) {
      void loadModule(activeModule);
    }
  }, [hasAnyAdminAccess, activeModule, loadModule]);

  const showSuccess = useCallback((text: string) => {
    setNotice(text);
    window.setTimeout(() => setNotice((curr) => (curr === text ? '' : curr)), 4000);
  }, []);

  const downloadCsv = useCallback(
    async (url: string, filename: string) => {
      try {
        const resp = await assertAdminResponse(await authFetch(url));
        const blob = await resp.blob();
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(blobUrl);
      } catch (err: unknown) {
        setError(
          err instanceof Error ? err.message : isFa ? 'خطا در دریافت فایل CSV.' : 'Failed to export CSV.',
        );
      }
    },
    [assertAdminResponse, isFa],
  );

  if (authLoading) {
    return (
      <div className="entry-view min-h-[100dvh] bg-[var(--vr-bg)] flex items-center justify-center p-6">
        <Card padding="md" className="text-sm text-[var(--vr-muted)]">
          {isFa ? 'در حال بررسی سطح دسترسی…' : 'Verifying administrator session...'}
        </Card>
      </div>
    );
  }

  if (needsBootstrap) {
    return (
      <div className="entry-view min-h-[100dvh] bg-[var(--vr-bg)] flex flex-col items-center justify-center p-4 gap-5">
        <SuperAdminBootstrapCard onCompleted={() => void refreshBootstrapStatus()} />
        <Button variant="ghost" size="sm" onClick={() => navigate('/')}>
          {isFa ? 'بازگشت به صفحه اصلی' : 'Return Home'}
        </Button>
      </div>
    );
  }

  if (!profile || isGuest) {
    const handleAdminLogin = async (e: React.FormEvent) => {
      e.preventDefault();
      setLoginErr('');
      const res = await loginLocal({
        username: loginUsername.trim(),
        password: loginPassword,
        mfaCode: mfaPrompt ? loginMfa.trim() : undefined,
      });
      if (res.mfaRequired) {
        setMfaPrompt(true);
        if (res.error) setLoginErr(res.error);
        return;
      }
      if (!res.ok) setLoginErr(res.error || 'Authentication failed');
    };

    return (
      <div className="entry-view min-h-[100dvh] bg-[var(--vr-bg)] flex items-center justify-center p-4">
        <Card variant="elevated" padding="lg" className="w-full max-w-md space-y-5">
          <div className="flex items-center gap-3">
            <VornLogoIcon size="sm" />
            <div>
              <h1 className="text-lg font-bold text-[var(--vr-ink)]">
                {isFa ? 'ورود به مرکز کنترل مدیر ارشد' : 'Super Admin Control Center'}
              </h1>
              <p className="text-xs text-[var(--vr-muted)]">
                {isFa ? 'دسترسی ویژه مدیران پلتفرم' : 'Platform administrator authentication required'}
              </p>
            </div>
          </div>

          {isGuest && (
            <AlertBanner tone="warning">
              {isFa
                ? 'حساب مهمان اجازه دسترسی به پنل مدیریت را ندارد.'
                : 'Guest sessions cannot access the Super Admin console.'}
            </AlertBanner>
          )}

          {loginErr && <AlertBanner tone="danger">{loginErr}</AlertBanner>}

          <form onSubmit={handleAdminLogin} className="space-y-3">
            <FormField label={isFa ? 'نام کاربری مدیر' : 'Admin username'} required>
              <Input
                required
                dir="ltr"
                value={loginUsername}
                onChange={(e) => setLoginUsername(e.target.value)}
                placeholder="superadmin"
              />
            </FormField>
            <FormField label={isFa ? 'رمز عبور' : 'Password'} required>
              <Input
                required
                type="password"
                dir="ltr"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="••••••••"
              />
            </FormField>
            {mfaPrompt && (
              <FormField label={isFa ? 'کد ۶ رقمی تایید دومرحله‌ای' : '6-digit MFA code'} required>
                <Input
                  required
                  dir="ltr"
                  maxLength={6}
                  value={loginMfa}
                  onChange={(e) => setLoginMfa(e.target.value)}
                  placeholder="000000"
                  className="font-mono-tabular text-center"
                />
              </FormField>
            )}
            <Button type="submit" variant="primary" size="lg" className="w-full">
              {isFa ? 'ورود امن' : 'Sign In'}
            </Button>
          </form>

          <Button variant="ghost" size="sm" className="w-full" onClick={() => navigate('/')}>
            {isFa ? 'بازگشت به خانه' : 'Back to Home'}
          </Button>
        </Card>
      </div>
    );
  }

  if (!hasAnyAdminAccess) {
    return (
      <div className="entry-view min-h-[100dvh] bg-[var(--vr-bg)] flex items-center justify-center p-4">
        <Card variant="elevated" padding="lg" className="w-full max-w-md text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-[var(--vr-radius-lg)] bg-[var(--vr-danger-soft)] text-[var(--vr-danger)] flex items-center justify-center">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-[var(--vr-ink)]">
            {isFa ? 'دسترسی غیرمجاز (403)' : 'Access Denied (403)'}
          </h1>
          <p className="text-sm text-[var(--vr-muted)]">
            {isFa
              ? `حساب کاربری @${profile.username || profile.uid} دارای نقش مدیریت پلتفرم نیست.`
              : `Account @${profile.username || profile.uid} does not have platform administrator permissions.`}
          </p>
          <div className="flex justify-center gap-2">
            <Button variant="primary" size="sm" onClick={() => navigate('/dashboard')}>
              {isFa ? 'داشبورد سازمان' : 'Workspace Dashboard'}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => navigate('/')}>
              {isFa ? 'صفحه اصلی' : 'Home'}
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  const moduleFallback = (
    <div className="space-y-4">
      <Skeleton className="h-16" />
      <Skeleton className="h-64" />
    </div>
  );

  return (
    <WorkspaceShell
      title="VornRoom"
      subtitle={isFa ? 'مرکز کنترل مدیر ارشد' : 'Super Admin Console'}
      groups={navGroups}
      activeId={activeModule}
      onSelect={(id) => setActiveModule(id as AdminModuleId)}
      mobilePrimaryIds={['overview', 'users', 'plans', 'roles']}
      onOpenSettings={() => setAccountOpen(true)}
      onNavigateHome={() => navigate('/')}
      workspaceHeaderSlot={(mini) => (
        <Button
          variant="secondary"
          size="sm"
          onClick={() => navigate('/dashboard')}
          title={isFa ? 'پنل فضای کاری' : 'Workspace Dashboard'}
          leftIcon={<LayoutDashboard className="w-3.5 h-3.5 text-[var(--vr-accent)]" />}
          iconOnly={mini}
          className={mini ? 'w-full' : 'w-full justify-start'}
        >
          {!mini && <span>{isFa ? 'پنل فضای کاری' : 'Workspace Dashboard'}</span>}
        </Button>
      )}
      topBarActions={
        <div className="flex items-center gap-2">
          <div className="hidden sm:block w-52 md:w-64">
            <SearchInput
              inputSize="sm"
              value={globalSearch}
              onChange={(e) => setGlobalSearch(e.target.value)}
              onClear={() => setGlobalSearch('')}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void loadModule(activeModule);
              }}
              placeholder={isFa ? 'جستجو و Enter…' : 'Search & Enter...'}
            />
          </div>
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />}
            onClick={() => void loadModule(activeModule)}
          >
            <span className="hidden md:inline">{isFa ? 'بروزرسانی' : 'Refresh'}</span>
          </Button>
        </div>
      }
    >
      {error && (
        <AlertBanner tone="danger" onDismiss={() => setError('')}>
          {error}
        </AlertBanner>
      )}
      {notice && (
        <AlertBanner tone="success" onDismiss={() => setNotice('')}>
          {notice}
        </AlertBanner>
      )}

      <Suspense fallback={moduleFallback}>
        {activeModule === 'overview' && (
          <OverviewModule
            overview={overview}
            locale={locale}
            dateFrom={dateFrom}
            dateTo={dateTo}
            onDateFromChange={setDateFrom}
            onDateToChange={setDateTo}
          />
        )}

        {activeModule === 'analytics' && (
          <AnalyticsModule
            analyticsData={analyticsData}
            analyticsDays={analyticsDays}
            onDaysChange={setAnalyticsDays}
            locale={locale}
          />
        )}

        {activeModule === 'health' && <HealthModule healthData={healthData} locale={locale} />}

        {activeModule === 'users' && (
          <UsersModule
            usersList={usersList}
            currentUserId={profile.id}
            locale={locale}
            hasPerm={hasPerm}
            userRoleFilter={userRoleFilter}
            onUserRoleFilterChange={setUserRoleFilter}
            userStatusFilter={userStatusFilter}
            onUserStatusFilterChange={setUserStatusFilter}
            includeGuests={includeGuests}
            onIncludeGuestsChange={setIncludeGuests}
            onReload={() => loadModule('users')}
            onSuccess={showSuccess}
            onError={setError}
          />
        )}

        {activeModule === 'organizations' && (
          <OrganizationsModule
            orgsList={orgsList}
            locale={locale}
            canCreate={hasPerm(PLATFORM_PERMISSIONS.ORGANIZATIONS_CREATE)}
            onReload={() => loadModule('organizations')}
            onError={setError}
          />
        )}

        {activeModule === 'roles' && (
          <RolesModule
            rolesData={rolesData}
            locale={locale}
            hasPerm={hasPerm}
            onReload={() => loadModule('roles')}
            onSuccess={showSuccess}
            onError={setError}
          />
        )}

        {activeModule === 'events' && (
          <EventsModule eventsData={eventsData} locale={locale} onReload={() => loadModule('events')} />
        )}

        {activeModule === 'subscriptions' && (
          <SubscriptionsModule
            subsData={subsData}
            orgsList={orgsList}
            plansList={plansData?.plans || []}
            canManage={hasPerm(PLATFORM_PERMISSIONS.SUBSCRIPTIONS_MANAGE)}
            locale={locale}
            onReload={() => loadModule('subscriptions')}
            onSuccess={showSuccess}
            onError={setError}
          />
        )}

        {activeModule === 'plans' && (
          <PlansModule
            plansData={plansData}
            locale={locale}
            onReload={() => loadModule('plans')}
            onSuccess={showSuccess}
            onError={setError}
          />
        )}

        {activeModule === 'payments' && (
          <PaymentsModule
            paymentsData={paymentsData}
            paymentStatusFilter={paymentStatusFilter}
            onStatusFilterChange={setPaymentStatusFilter}
            hasPerm={hasPerm}
            locale={locale}
            onReload={() => loadModule('payments')}
            onDownloadCsv={(url, file) => void downloadCsv(url, file)}
          />
        )}

        {activeModule === 'coupons' && (
          <CouponsModule
            couponsData={couponsData}
            locale={locale}
            onReload={() => loadModule('coupons')}
            onError={setError}
          />
        )}

        {activeModule === 'announcements' && (
          <AnnouncementsModule
            announcementsList={announcementsList}
            locale={locale}
            onReload={() => loadModule('announcements')}
            onSuccess={showSuccess}
            onError={setError}
          />
        )}

        {activeModule === 'support' && (
          <SupportModule supportData={supportData} locale={locale} onReload={() => loadModule('support')} />
        )}

        {activeModule === 'audit' && (
          <AuditModule
            auditLogs={auditLogs}
            locale={locale}
            onDownloadCsv={(url, file) => void downloadCsv(url, file)}
          />
        )}

        {activeModule === 'security' && (
          <SecurityModule securityData={securityData} locale={locale} onReload={() => loadModule('security')} />
        )}

        {activeModule === 'settings' && (
          <SettingsModule
            settings={platformSettingsState}
            onChange={setPlatformSettingsState}
            locale={locale}
            onSaved={async (next) => {
              setPlatformSettingsState(next);
              await refreshBootstrapStatus();
              showSuccess(isFa ? 'تنظیمات سراسری پلتفرم ذخیره و اعمال شد.' : 'Platform settings saved.');
            }}
            onError={setError}
          />
        )}
      </Suspense>

      <Suspense fallback={null}>
        {accountOpen && <AccountSettingsModal open={accountOpen} onClose={() => setAccountOpen(false)} />}
      </Suspense>
    </WorkspaceShell>
  );
};
