import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  Building2,
  CheckCircle2,
  CreditCard,
  Download,
  FileText,
  Globe,
  KeyRound,
  Layers,
  LifeBuoy,
  Lock,
  LogOut,
  Megaphone,
  Menu,
  Moon,
  Pencil,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  Sun,
  Tag,
  Trash2,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/authClient.ts';
import {
  ALL_PLATFORM_PERMISSIONS,
  PERMISSION_GROUPS,
  PLATFORM_PERMISSIONS,
  PLATFORM_ROLE_DEFINITIONS,
} from '../shared/capabilities.ts';
import { formatDateTime, formatNumber } from '../shared/i18n.ts';
import type { PlatformSettingsRecord } from '../shared/types.ts';
import { AccountSettingsModal } from './AccountSettingsModal.tsx';
import { SuperAdminBootstrapCard } from './AuthAndOnboarding.tsx';
import { PaletteScrollMenu, type ScrollMenuGroup, type ScrollMenuItem } from './PaletteScrollMenu.tsx';
import { VornLogoIcon } from './VornLogoIcon.tsx';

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

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function formatToman(amount: number, locale: 'fa' | 'en'): string {
  const formatted = new Intl.NumberFormat(locale === 'fa' ? 'fa-IR' : 'en-US').format(amount || 0);
  return locale === 'fa' ? `${formatted} تومان` : `${formatted} Toman`;
}

export const SuperAdminConsole: React.FC = () => {
  const {
    locale,
    setLocale,
    resolvedDark,
    setTheme,
    profile,
    isGuest,
    authLoading,
    needsBootstrap,
    loginLocal,
    signOut,
    navigate,
    refreshBootstrapStatus,
  } = useApp();
  const isFa = locale === 'fa';

  const [activeModule, setActiveModule] = useState<AdminModuleId>('overview');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Super Admin login gate state (when unauthenticated)
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginMfa, setLoginMfa] = useState('');
  const [mfaPrompt, setMfaPrompt] = useState(false);
  const [loginErr, setLoginErr] = useState('');

  // Date filters & search
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [globalSearch, setGlobalSearch] = useState('');

  // Module data states
  const [overview, setOverview] = useState<any>(null);
  const [usersList, setUsersList] = useState<any[]>([]);
  const [selectedUserIds, setSelectedUserIds] = useState<number[]>([]);
  const [userRoleFilter, setUserRoleFilter] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState('');
  const [includeGuests, setIncludeGuests] = useState(false);
  const [recoveryTokenResult, setRecoveryTokenResult] = useState<{ username: string; token: string } | null>(null);

  // User create/edit modals
  const [showCreateUser, setShowCreateUser] = useState(false);
  const [newUserForm, setNewUserForm] = useState({ username: '', password: '', displayName: '', email: '', platformRole: 'PARTICIPANT' });
  const [editingUser, setEditingUser] = useState<any | null>(null);

  const [orgsList, setOrgsList] = useState<any[]>([]);
  const [showCreateOrg, setShowCreateOrg] = useState(false);
  const [newOrgForm, setNewOrgForm] = useState({ name: '', workspaceType: 'institute', ownerUserId: '' });
  const [editingOrg, setEditingOrg] = useState<any | null>(null);

  const [rolesData, setRolesData] = useState<any>(null);
  const [roleSearch, setRoleSearch] = useState('');
  const [selectedRoleFilter, setSelectedRoleFilter] = useState<string>('');
  const [editingRoleUser, setEditingRoleUser] = useState<any | null>(null);
  const [editingOrgRole, setEditingOrgRole] = useState<any | null>(null);
  const [roleSaving, setRoleSaving] = useState(false);

  const [subsData, setSubsData] = useState<any>(null);
  const [subForm, setSubForm] = useState({ orgId: '', planId: '', billingPeriod: 'monthly', status: 'active', durationDays: '30', promoLabel: '' });

  const [plansData, setPlansData] = useState<any>(null);
  const [showCreatePlan, setShowCreatePlan] = useState(false);
  const [editingPlan, setEditingPlan] = useState<any | null>(null);
  const [planSaving, setPlanSaving] = useState(false);
  const [newPlanForm, setNewPlanForm] = useState({
    slug: '',
    nameFa: '',
    nameEn: '',
    monthlyToman: '0',
    annualToman: '0',
    maxParticipants: '100',
    trialDays: '7',
    storageQuotaMb: '1024',
    recordingAllowed: true,
    breakoutAllowed: true,
  });

  const [paymentsData, setPaymentsData] = useState<any>(null);
  const [paymentStatusFilter, setPaymentStatusFilter] = useState('');

  const [couponsData, setCouponsData] = useState<any>(null);
  const [newCouponForm, setNewCouponForm] = useState({ code: '', discountType: 'percent', discountValue: '20', maxRedemptions: '100', description: '' });

  const [eventsData, setEventsData] = useState<any>(null);
  const [analyticsData, setAnalyticsData] = useState<any>(null);
  const [analyticsDays, setAnalyticsDays] = useState(30);

  const [announcementsList, setAnnouncementsList] = useState<any[]>([]);
  const [newAnnouncement, setNewAnnouncement] = useState({ title: '', message: '', severity: 'info', targetAudience: 'all' });

  const [supportData, setSupportData] = useState<any>(null);
  const [newTicketForm, setNewTicketForm] = useState({ subject: '', description: '', category: 'incident', priority: 'medium' });

  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [securityData, setSecurityData] = useState<any>(null);
  const [platformSettingsState, setPlatformSettingsState] = useState<PlatformSettingsRecord | null>(null);
  const [healthData, setHealthData] = useState<any>(null);

  const hasPerm = useCallback(
    (perm: string) => {
      if (!profile || isGuest) return false;
      if (profile.isSuperAdmin || profile.platformRole === 'SUPER_ADMIN') return true;
      return profile.platformPermissions?.includes(perm as never) ?? false;
    },
    [profile, isGuest],
  );

  const hasAnyAdminAccess = Boolean(
    profile &&
      !isGuest &&
      (profile.isSuperAdmin ||
        ['SUPER_ADMIN', 'PLATFORM_ADMIN', 'SUPPORT_ADMIN'].includes(profile.platformRole) ||
        (profile.platformPermissions && profile.platformPermissions.length > 0)),
  );

  const scrollMenuGroups: ScrollMenuGroup[] = useMemo(
    () => [
      { id: 'telemetry', label: isFa ? 'دید کلی و تحلیل' : 'Overview & Telemetry' },
      { id: 'tenants', label: isFa ? 'کاربران و سازمان‌ها' : 'Identity & Tenants' },
      { id: 'billing', label: isFa ? 'مالی و پلن‌ها' : 'Billing & Plans' },
      { id: 'ops', label: isFa ? 'عملیات و امنیت' : 'Operations & Security' },
    ],
    [isFa],
  );

  const scrollMenuItems: ScrollMenuItem[] = useMemo(() => {
    const raw: (ScrollMenuItem & { show: boolean })[] = [
      { id: 'overview', groupId: 'telemetry', icon: Layers, label: isFa ? 'نمای کلی' : 'Overview', accent: 'plum', show: hasPerm(PLATFORM_PERMISSIONS.ANALYTICS_VIEW) },
      { id: 'analytics', groupId: 'telemetry', icon: BarChart3, label: isFa ? 'تحلیل پلتفرم' : 'Analytics', accent: 'rose', show: hasPerm(PLATFORM_PERMISSIONS.ANALYTICS_VIEW) },
      { id: 'health', groupId: 'telemetry', icon: Activity, label: isFa ? 'سلامت سیستم' : 'System Health', accent: 'emerald', show: hasPerm(PLATFORM_PERMISSIONS.ANALYTICS_VIEW) },
      { id: 'users', groupId: 'tenants', icon: Users, label: isFa ? 'کاربران' : 'Users', badge: usersList.length || undefined, accent: 'plum', show: hasPerm(PLATFORM_PERMISSIONS.USERS_VIEW) },
      { id: 'organizations', groupId: 'tenants', icon: Building2, label: isFa ? 'سازمان‌ها' : 'Organizations', badge: orgsList.length || undefined, accent: 'rose', show: hasPerm(PLATFORM_PERMISSIONS.ORGANIZATIONS_VIEW) },
      { id: 'roles', groupId: 'tenants', icon: Shield, label: isFa ? 'نقش‌ها و دسترسی' : 'Roles & RBAC', accent: 'peach', show: hasPerm(PLATFORM_PERMISSIONS.USERS_VIEW) },
      { id: 'events', groupId: 'tenants', icon: Radio, label: isFa ? 'رویدادهای زنده' : 'Live Events', badge: overview?.metrics?.activeWsRooms || undefined, accent: 'rose', show: hasPerm(PLATFORM_PERMISSIONS.MEETINGS_MANAGE) },
      { id: 'subscriptions', groupId: 'billing', icon: RefreshCw, label: isFa ? 'اشتراک‌ها' : 'Subscriptions', accent: 'plum', show: hasPerm(PLATFORM_PERMISSIONS.SUBSCRIPTIONS_VIEW) },
      { id: 'plans', groupId: 'billing', icon: Layers, label: isFa ? 'قیمت‌گذاری و پلن‌ها' : 'Pricing & Plans', accent: 'peach', show: hasPerm(PLATFORM_PERMISSIONS.PRICING_MANAGE) },
      { id: 'payments', groupId: 'billing', icon: CreditCard, label: isFa ? 'تراکنش‌ها' : 'Payments', accent: 'emerald', show: hasPerm(PLATFORM_PERMISSIONS.PAYMENTS_VIEW) },
      { id: 'coupons', groupId: 'billing', icon: Tag, label: isFa ? 'کدهای تخفیف' : 'Coupons', accent: 'rose', show: hasPerm(PLATFORM_PERMISSIONS.PRICING_MANAGE) },
      { id: 'announcements', groupId: 'ops', icon: Megaphone, label: isFa ? 'اطلاعیه‌ها' : 'Announcements', accent: 'amber', show: hasPerm(PLATFORM_PERMISSIONS.SETTINGS_MANAGE) },
      { id: 'support', groupId: 'ops', icon: LifeBuoy, label: isFa ? 'پشتیبانی و رخدادها' : 'Support', accent: 'plum', show: hasPerm(PLATFORM_PERMISSIONS.USERS_VIEW) },
      { id: 'security', groupId: 'ops', icon: ShieldAlert, label: isFa ? 'امنیت و نشست‌ها' : 'Security & Sessions', accent: 'rose', show: hasPerm(PLATFORM_PERMISSIONS.SECURITY_AUDIT) },
      { id: 'audit', groupId: 'ops', icon: FileText, label: isFa ? 'گزارش‌های ممیزی' : 'Audit Logs', accent: 'plum', show: hasPerm(PLATFORM_PERMISSIONS.SECURITY_AUDIT) },
      { id: 'settings', groupId: 'ops', icon: Settings, label: isFa ? 'تنظیمات پلتفرم' : 'Platform Settings', accent: 'peach', show: hasPerm(PLATFORM_PERMISSIONS.SETTINGS_MANAGE) },
    ];
    return raw.filter((item) => item.show).map(({ show: _s, ...item }) => item);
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
          const r = await authFetch(`/api/admin/overview?${qs.toString()}`);
          if (!r.ok) throw new Error((await r.json()).error || 'Failed');
          setOverview(await r.json());
        } else if (mod === 'users') {
          const qs = new URLSearchParams();
          if (globalSearch) qs.set('search', globalSearch);
          if (userRoleFilter) qs.set('role', userRoleFilter);
          if (userStatusFilter) qs.set('status', userStatusFilter);
          if (includeGuests) qs.set('includeGuests', 'true');
          const r = await authFetch(`/api/admin/users?${qs.toString()}`);
          if (!r.ok) throw new Error((await r.json()).error || 'Failed');
          const d = await r.json();
          setUsersList(d.users || []);
        } else if (mod === 'organizations') {
          const qs = globalSearch ? `?search=${encodeURIComponent(globalSearch)}` : '';
          const r = await authFetch(`/api/admin/organizations${qs}`);
          if (!r.ok) throw new Error((await r.json()).error || 'Failed');
          const d = await r.json();
          setOrgsList(d.organizations || []);
        } else if (mod === 'roles') {
          const r = await authFetch('/api/admin/roles');
          if (!r.ok) throw new Error((await r.json()).error || 'Failed');
          setRolesData(await r.json());
        } else if (mod === 'subscriptions') {
          const [sr, or, pr] = await Promise.all([
            authFetch('/api/admin/subscriptions'),
            authFetch('/api/admin/organizations'),
            authFetch('/api/public/plans'),
          ]);
          if (sr.ok) setSubsData(await sr.json());
          if (or.ok) setOrgsList((await or.json()).organizations || []);
          if (pr.ok) setPlansData({ plans: (await pr.json()).plans || [] });
        } else if (mod === 'plans') {
          const r = await authFetch('/api/admin/plans');
          if (!r.ok) throw new Error((await r.json()).error || 'Failed');
          setPlansData(await r.json());
        } else if (mod === 'payments') {
          const qs = new URLSearchParams();
          if (globalSearch) qs.set('search', globalSearch);
          if (paymentStatusFilter) qs.set('status', paymentStatusFilter);
          const r = await authFetch(`/api/admin/payments?${qs.toString()}`);
          if (!r.ok) throw new Error((await r.json()).error || 'Failed');
          setPaymentsData(await r.json());
        } else if (mod === 'coupons') {
          const r = await authFetch('/api/admin/coupons');
          if (!r.ok) throw new Error((await r.json()).error || 'Failed');
          setCouponsData(await r.json());
        } else if (mod === 'events') {
          const qs = globalSearch ? `?search=${encodeURIComponent(globalSearch)}` : '';
          const r = await authFetch(`/api/admin/events${qs}`);
          if (!r.ok) throw new Error((await r.json()).error || 'Failed');
          setEventsData(await r.json());
        } else if (mod === 'analytics') {
          const r = await authFetch(`/api/admin/analytics?days=${analyticsDays}`);
          if (!r.ok) throw new Error((await r.json()).error || 'Failed');
          setAnalyticsData(await r.json());
        } else if (mod === 'announcements') {
          const r = await authFetch('/api/admin/announcements');
          if (!r.ok) throw new Error((await r.json()).error || 'Failed');
          setAnnouncementsList((await r.json()).announcements || []);
        } else if (mod === 'support') {
          const r = await authFetch('/api/admin/support');
          if (!r.ok) throw new Error((await r.json()).error || 'Failed');
          setSupportData(await r.json());
        } else if (mod === 'audit') {
          const qs = globalSearch ? `?search=${encodeURIComponent(globalSearch)}` : '';
          const r = await authFetch(`/api/admin/audit-logs${qs}`);
          if (!r.ok) throw new Error((await r.json()).error || 'Failed');
          setAuditLogs((await r.json()).events || []);
        } else if (mod === 'security') {
          const r = await authFetch('/api/admin/security');
          if (!r.ok) throw new Error((await r.json()).error || 'Failed');
          setSecurityData(await r.json());
        } else if (mod === 'settings') {
          const r = await authFetch('/api/admin/settings');
          if (!r.ok) throw new Error((await r.json()).error || 'Failed');
          setPlatformSettingsState((await r.json()).settings);
        } else if (mod === 'health') {
          const r = await authFetch('/api/admin/health');
          if (!r.ok) throw new Error((await r.json()).error || 'Failed');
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

  const showSuccess = (text: string) => {
    setNotice(text);
    window.setTimeout(() => setNotice(''), 4000);
  };

  const downloadCsv = async (url: string, filename: string) => {
    try {
      const resp = await authFetch(url);
      if (!resp.ok) {
        const d = await resp.json().catch(() => ({}));
        setError(d.error || 'Export failed');
        return;
      }
      const blob = await resp.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(blobUrl);
    } catch {
      setError(isFa ? 'خطا در دریافت فایل CSV.' : 'Failed to export CSV.');
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-[100dvh] bg-[var(--fv-canvas)] flex items-center justify-center p-6">
        <div className="fv-glass rounded-[22px] px-6 py-4 text-sm text-[var(--fv-muted)]">
          {isFa ? 'در حال بررسی سطح دسترسی...' : 'Verifying administrator session...'}
        </div>
      </div>
    );
  }

  // First-time Super Admin provisioning gate
  if (needsBootstrap) {
    return (
      <div className="min-h-[100dvh] bg-[var(--fv-canvas)] flex flex-col items-center justify-center p-4 gap-5">
        <SuperAdminBootstrapCard onCompleted={() => void refreshBootstrapStatus()} />
        <button type="button" onClick={() => navigate('/')} className="text-xs text-[var(--fv-muted)] hover:text-[var(--fv-ink)] cursor-pointer">
          {isFa ? 'بازگشت به صفحه اصلی' : 'Return Home'}
        </button>
      </div>
    );
  }

  // Unauthenticated or Guest -> dedicated Super Admin sign-in gate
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
      <div className="min-h-[100dvh] bg-[var(--fv-canvas)] flex items-center justify-center p-4">
        <div className="fv-glass w-full max-w-md rounded-[28px] p-7 space-y-5">
          <div className="flex items-center gap-3">
            <VornLogoIcon size="sm" />
            <div>
              <h1 className="text-lg font-bold">{isFa ? 'ورود به مرکز کنترل مدیر ارشد' : 'Super Admin Control Center'}</h1>
              <p className="text-xs text-[var(--fv-muted)]">
                {isFa ? 'دسترسی ویژه مدیران پلتفرم' : 'Platform administrator authentication required'}
              </p>
            </div>
          </div>

          {isGuest && (
            <div className="p-3 rounded-[12px] bg-amber-500/12 border border-amber-400/35 text-xs text-amber-800 dark:text-amber-200">
              {isFa ? 'حساب مهمان اجازه دسترسی به پنل مدیریت را ندارد.' : 'Guest sessions cannot access the Super Admin console.'}
            </div>
          )}

          {loginErr && (
            <div className="p-3 rounded-[12px] bg-rose-500/12 border border-rose-400/35 text-xs text-rose-700 dark:text-rose-200">
              {loginErr}
            </div>
          )}

          <form onSubmit={handleAdminLogin} className="space-y-3">
            <input
              required
              dir="ltr"
              value={loginUsername}
              onChange={(e) => setLoginUsername(e.target.value)}
              placeholder="admin username"
              className="w-full h-11 px-3.5 rounded-[12px] vd-surface-input text-sm"
            />
            <input
              required
              type="password"
              dir="ltr"
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              placeholder="password"
              className="w-full h-11 px-3.5 rounded-[12px] vd-surface-input text-sm"
            />
            {mfaPrompt && (
              <input
                required
                dir="ltr"
                maxLength={6}
                value={loginMfa}
                onChange={(e) => setLoginMfa(e.target.value)}
                placeholder="6-digit MFA code"
                className="w-full h-11 px-3.5 rounded-[12px] vd-surface-input text-sm font-mono-tabular text-center"
              />
            )}
            <button type="submit" className="w-full h-11 rounded-[14px] vd-btn-primary text-sm font-semibold cursor-pointer">
              {isFa ? 'ورود امن' : 'Sign In'}
            </button>
          </form>

          <button type="button" onClick={() => navigate('/')} className="w-full text-xs text-[var(--fv-muted)] hover:text-[var(--fv-ink)] cursor-pointer">
            {isFa ? 'بازگشت به خانه' : 'Back to Home'}
          </button>
        </div>
      </div>
    );
  }

  // Authenticated non-admin -> 403 Forbidden screen
  if (!hasAnyAdminAccess) {
    return (
      <div className="min-h-[100dvh] bg-[var(--fv-canvas)] flex items-center justify-center p-4">
        <div className="fv-glass w-full max-w-md rounded-[28px] p-8 text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-[18px] bg-rose-500/15 text-rose-600 flex items-center justify-center">
            <Lock className="w-7 h-7" />
          </div>
          <h1 className="text-xl font-bold">{isFa ? 'دسترسی غیرمجاز (403)' : 'Access Denied (403)'}</h1>
          <p className="text-sm text-[var(--fv-muted)]">
            {isFa
              ? `حساب کاربری @${profile.username || profile.uid} دارای نقش مدیریت پلتفرم نیست.`
              : `Account @${profile.username || profile.uid} does not have platform administrator permissions.`}
          </p>
          <div className="flex justify-center gap-2">
            <button type="button" onClick={() => navigate('/dashboard')} className="h-10 px-4 rounded-[12px] vd-btn-primary text-xs font-semibold cursor-pointer">
              {isFa ? 'داشبورد سازمان' : 'Workspace Dashboard'}
            </button>
            <button type="button" onClick={() => navigate('/')} className="h-10 px-4 rounded-[12px] fv-solid-panel text-xs cursor-pointer">
              {isFa ? 'صفحه اصلی' : 'Home'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-[var(--fv-canvas)] text-[var(--fv-ink)] flex flex-col lg:flex-row">
      {/* Desktop Palette Scroll Menu Sidebar (sticky viewport-height) */}
      <aside
        className={`hidden lg:block shrink-0 p-4 pe-0 transition-[width] duration-300 lg:sticky lg:top-0 lg:h-[100dvh] ${
          sidebarCollapsed ? 'w-[100px]' : 'w-[316px]'
        }`}
      >
        <PaletteScrollMenu
          items={scrollMenuItems}
          groups={scrollMenuGroups}
          activeId={activeModule}
          onSelect={(id) => {
            setActiveModule(id as AdminModuleId);
            setSidebarOpen(false);
          }}
          locale={locale}
          layoutIdPrefix="saMenu"
          searchable
          collapsed={sidebarCollapsed}
          edgeToggle={{
            collapsed: sidebarCollapsed,
            onToggle: () => setSidebarCollapsed((c) => !c),
            label: isFa ? (sidebarCollapsed ? 'باز کردن منو' : 'جمع کردن منو') : sidebarCollapsed ? 'Expand menu' : 'Collapse menu',
          }}
          mobilePrimaryIds={['overview', 'users', 'plans', 'roles']}
          headerSlot={
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => navigate('/')}
                className={`flex items-center gap-2.5 cursor-pointer min-w-0 ${sidebarCollapsed ? 'mx-auto' : ''}`}
              >
                <VornLogoIcon size="sm" />
                {!sidebarCollapsed && (
                  <div className="text-start min-w-0">
                    <div dir="ltr" className="font-vorn-wordmark text-2xl leading-none">
                      VornRoom
                    </div>
                    <div className="text-[11px] font-semibold text-[#935073] dark:text-[#F6DBC0] truncate">
                      {isFa ? 'مرکز کنترل مدیر ارشد' : 'Super Admin Console'}
                    </div>
                  </div>
                )}
              </button>
            </div>
          }
          footerSlot={
            <div className="space-y-2">
              {!sidebarCollapsed && (
                <button
                  type="button"
                  onClick={() => navigate('/dashboard')}
                  className="w-full h-9 px-3 rounded-[10px] fv-solid-panel text-xs font-medium flex items-center justify-between cursor-pointer hover:border-[var(--fv-accent)]"
                >
                  <span>{isFa ? 'پنل فضای کاری' : 'Workspace Dashboard'}</span>
                </button>
              )}
              <div className="flex items-center gap-2">
                {!sidebarCollapsed && (
                  <button
                    type="button"
                    onClick={() => setAccountOpen(true)}
                    className="flex-1 h-9 px-3 rounded-[10px] fv-glass-blue text-xs font-medium truncate cursor-pointer text-start"
                  >
                    @{profile.username || profile.displayName}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void signOut()}
                  aria-label="Sign out"
                  className="h-9 w-9 rounded-[10px] fv-solid-panel inline-flex items-center justify-center text-rose-600 cursor-pointer shrink-0 mx-auto"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            </div>
          }
        />
      </aside>

      {/* Tablet Slide-over Drawer (sm -> lg) */}
      {sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-50 bg-[#160A1A]/60 backdrop-blur-sm lg:hidden flex"
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            className="vd-island w-80 max-w-[86vw] m-3 h-[calc(100%-1.5rem)] flex flex-col p-3.5"
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--fv-border)]">
              <div className="flex items-center gap-2.5">
                <VornLogoIcon size="sm" />
                <div className="text-start">
                  <div dir="ltr" className="font-vorn-wordmark text-2xl leading-none">
                    VornRoom
                  </div>
                  <div className="text-[11px] font-semibold text-[#935073] dark:text-[#F6DBC0]">
                    {isFa ? 'مرکز کنترل مدیر ارشد' : 'Super Admin Console'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="h-9 w-9 rounded-[10px] fv-solid-panel inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto fv-palette-scroll py-3 space-y-4">
              {scrollMenuGroups.map((grp) => {
                const groupItems = scrollMenuItems.filter((i) => i.groupId === grp.id);
                if (groupItems.length === 0) return null;
                return (
                  <div key={grp.id} className="space-y-1">
                    <div className="px-2 text-[11px] font-bold text-[#935073] dark:text-[#F6DBC0]">{grp.label}</div>
                    {groupItems.map((item) => {
                      const Icon = item.icon;
                      const active = activeModule === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setActiveModule(item.id as AdminModuleId);
                            setSidebarOpen(false);
                          }}
                          className={`w-full min-h-[42px] px-3 rounded-[12px] text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer ${
                            active ? 'vd-btn-primary' : 'hover:bg-[#502D55]/10 dark:hover:bg-[#F6DBC0]/10'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 truncate">
                            <Icon className="w-4 h-4 shrink-0" />
                            <span className="truncate">{item.label}</span>
                          </span>
                          {item.badge && <span className="font-mono-tabular text-[11px]">{item.badge}</span>}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
            <div className="pt-3 border-t border-[var(--fv-border)] space-y-2">
              <button
                type="button"
                onClick={() => navigate('/dashboard')}
                className="w-full h-10 px-3 rounded-[11px] fv-solid-panel text-xs font-medium flex items-center justify-between cursor-pointer"
              >
                <span>{isFa ? 'پنل فضای کاری' : 'Workspace Dashboard'}</span>
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAccountOpen(true);
                    setSidebarOpen(false);
                  }}
                  className="flex-1 h-10 px-3 rounded-[11px] fv-glass-blue text-xs font-medium truncate cursor-pointer text-start"
                >
                  @{profile.username || profile.displayName}
                </button>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  aria-label="Sign out"
                  className="h-10 w-10 rounded-[11px] fv-solid-panel inline-flex items-center justify-center text-rose-600 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Utility Header */}
        <header className="vd-float-bar sticky top-[max(1rem,env(safe-area-inset-top))] z-30 mx-4 sm:mx-6 mt-[max(1rem,env(safe-area-inset-top))] h-16 px-3 sm:px-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 flex-1 max-w-md min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open menu"
              className="lg:hidden h-10 w-10 rounded-[11px] fv-solid-panel inline-flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-[var(--fv-muted)] absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void loadModule(activeModule);
                }}
                placeholder={isFa ? 'جستجو در بخش فعلی و Enter...' : 'Search current module...'}
                className="w-full h-9 ps-9 pe-3 rounded-[11px] vd-surface-input text-xs"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadModule(activeModule)}
              className="h-9 px-3 rounded-[10px] fv-solid-panel text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">{isFa ? 'بروزرسانی' : 'Refresh'}</span>
            </button>
            <button
              type="button"
              onClick={() => setTheme(resolvedDark ? 'light' : 'dark')}
              aria-label="Toggle theme"
              className="h-9 w-9 rounded-[10px] fv-solid-panel inline-flex items-center justify-center cursor-pointer"
            >
              {resolvedDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setLocale(isFa ? 'en' : 'fa')}
              aria-label="Switch language"
              className="h-9 px-2.5 rounded-[10px] fv-solid-panel text-xs font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{isFa ? 'EN' : 'FA'}</span>
            </button>
          </div>
        </header>

        {/* Mobile/Tablet Palette Ribbon + Mobile Bottom Nav Bar */}
        <div className="lg:hidden px-4 pt-3">
          <PaletteScrollMenu
            items={scrollMenuItems}
            groups={scrollMenuGroups}
            activeId={activeModule}
            onSelect={(id) => setActiveModule(id as AdminModuleId)}
            locale={locale}
            layoutIdPrefix="saMobileMenu"
            title={isFa ? 'بخش‌های پنل مدیریت' : 'Admin Modules'}
            mobilePrimaryIds={['overview', 'users', 'plans', 'roles']}
          />
        </div>

        <main className="flex-1 p-4 sm:p-6 pb-24 sm:pb-6 max-w-7xl w-full mx-auto space-y-6">
          {error && (
            <div className="p-3.5 rounded-[14px] bg-rose-500/12 border border-rose-400/35 text-xs text-rose-700 dark:text-rose-200 flex items-center justify-between">
              <span>{error}</span>
              <button type="button" onClick={() => setError('')} className="cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
          )}
          {notice && (
            <div className="p-3.5 rounded-[14px] bg-emerald-500/12 border border-emerald-400/35 text-xs text-emerald-700 dark:text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {/* 1. OVERVIEW */}
          {activeModule === 'overview' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-xl font-bold">{isFa ? 'نمای کلی پلتفرم' : 'Platform Overview'}</h1>
                  <p className="text-xs text-[var(--fv-muted)]">
                    {isFa ? 'آمار واقعی ثبت‌نام‌ها، سازمان‌ها، درآمد و اتصالات زنده WebSocket' : 'Real database counts, revenue, storage, and live WebSocket metrics'}
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="h-9 px-2.5 rounded-[10px] vd-surface-input" />
                  <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="h-9 px-2.5 rounded-[10px] vd-surface-input" />
                </div>
              </div>

              {overview && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {[
                      { label: isFa ? 'کل کاربران دائمی' : 'Total Users', value: overview.metrics.totalUsers, sub: `${isFa ? 'فعال:' : 'Active:'} ${overview.metrics.activeUsers} · ${isFa ? 'مهمان:' : 'Guests:'} ${overview.metrics.activeGuestSessions}` },
                      { label: isFa ? 'سازمان‌ها و آموزشگاه‌ها' : 'Organizations', value: overview.metrics.totalOrganizations, sub: `${isFa ? 'فعال:' : 'Active:'} ${overview.metrics.activeOrganizations} · ${isFa ? 'پولی:' : 'Paid:'} ${overview.metrics.paidOrganizations}` },
                      { label: isFa ? 'درآمد ماهانه تکرارشونده (MRR)' : 'Monthly Recurring Revenue', value: formatToman(overview.metrics.mrrToman, locale), sub: `${isFa ? 'درآمد تاییدشده:' : 'Verified:'} ${formatToman(overview.metrics.verifiedRevenueToman, locale)}` },
                      { label: isFa ? 'اتاق‌ها و اتصالات زنده' : 'Live Rooms & WS', value: `${overview.metrics.activeWsRooms} / ${overview.metrics.activeWsConnections}`, sub: `${isFa ? 'فضای اشغال‌شده:' : 'Storage:'} ${formatBytes(overview.metrics.storageBytes)}` },
                    ].map((kpi) => (
                      <div key={kpi.label} className="fv-glass rounded-[20px] p-5 space-y-1.5">
                        <div className="text-xs text-[var(--fv-muted)]">{kpi.label}</div>
                        <div className="text-2xl font-bold font-mono-tabular">{kpi.value}</div>
                        <div className="text-[11px] text-[var(--fv-muted)] font-mono-tabular">{kpi.sub}</div>
                      </div>
                    ))}
                  </div>

                  {/* Interactive 14-day SVG Bar Chart */}
                  <div className="fv-glass rounded-[22px] p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-bold">{isFa ? 'روند ۱۴ روز اخیر (رویدادها و کاربران)' : '14-Day Activity (Users & Sessions)'}</h2>
                      <span className="text-xs text-[var(--fv-muted)] font-mono-tabular">
                        {isFa ? `نشست‌های احراز هویت فعال: ${overview.metrics.activeAuthSessions}` : `Active Auth Sessions: ${overview.metrics.activeAuthSessions}`}
                      </span>
                    </div>
                    <div className="h-44 flex items-end gap-2 pt-4">
                      {(() => {
                        const maxVal = Math.max(1, ...overview.dailyTrends.map((d: any) => d.users + d.sessions));
                        return overview.dailyTrends.map((d: any) => {
                          const hPct = Math.round(((d.users + d.sessions) / maxVal) * 100);
                          return (
                            <div key={d.date} className="flex-1 flex flex-col items-center gap-1 group" title={`${d.date}: ${d.users} users, ${d.sessions} events`}>
                              <div className="w-full h-32 flex items-end">
                                <div
                                  style={{ height: `${Math.max(6, hPct)}%` }}
                                  className="w-full rounded-t-[6px] bg-gradient-to-t from-[#502D55] to-[#935073] transition-all"
                                />
                              </div>
                              <span className="text-[10px] text-[var(--fv-muted)] font-mono-tabular">{d.date.slice(5)}</span>
                            </div>
                          );
                        });
                      })()}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="fv-glass rounded-[20px] p-5 space-y-3">
                      <h3 className="text-sm font-bold">{isFa ? 'رخدادهای امنیتی اخیر' : 'Recent Security Events'}</h3>
                      <div className="space-y-2 max-h-64 overflow-y-auto text-xs">
                        {overview.recentSecurityEvents?.map((ev: any) => (
                          <div key={ev.id} className="flex items-center justify-between gap-2 py-1.5 border-b border-[var(--fv-border)]">
                            <span className="font-mono-tabular font-semibold">{ev.eventType}</span>
                            <span className="text-[var(--fv-muted)] font-mono-tabular">{ev.username || '-'} · {formatDateTime(ev.createdAt, locale)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="fv-glass rounded-[20px] p-5 space-y-3">
                      <h3 className="text-sm font-bold">{isFa ? 'آخرین گزارش‌های ممیزی' : 'Recent Audit Logs'}</h3>
                      <div className="space-y-2 max-h-64 overflow-y-auto text-xs">
                        {overview.recentAuditEvents?.map((ev: any) => (
                          <div key={ev.id} className="flex items-center justify-between gap-2 py-1.5 border-b border-[var(--fv-border)]">
                            <span className="font-mono-tabular font-semibold">{ev.action}</span>
                            <span className="text-[var(--fv-muted)] font-mono-tabular">{ev.actorEmail} · {formatDateTime(ev.createdAt, locale)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* 2. GLOBAL USERS */}
          {activeModule === 'users' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="text-xl font-bold">{isFa ? 'مدیریت سراسری کاربران' : 'Global User Management'}</h1>
                <div className="flex flex-wrap items-center gap-2">
                  {hasPerm(PLATFORM_PERMISSIONS.USERS_CREATE) && (
                    <button
                      type="button"
                      onClick={() => setShowCreateUser(true)}
                      className="h-9 px-4 rounded-[11px] vd-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{isFa ? 'افزودن کاربر' : 'Create User'}</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="fv-glass rounded-[18px] p-4 flex flex-wrap items-center gap-3 text-xs">
                <select value={userRoleFilter} onChange={(e) => setUserRoleFilter(e.target.value)} className="h-9 px-3 rounded-[10px] vd-surface-input">
                  <option value="">{isFa ? 'همه نقش‌ها' : 'All Roles'}</option>
                  {PLATFORM_ROLE_DEFINITIONS.map((r) => (
                    <option key={r.key} value={r.key}>{isFa ? r.nameFa : r.nameEn}</option>
                  ))}
                </select>
                <select value={userStatusFilter} onChange={(e) => setUserStatusFilter(e.target.value)} className="h-9 px-3 rounded-[10px] vd-surface-input">
                  <option value="">{isFa ? 'همه وضعیت‌ها' : 'All Statuses'}</option>
                  <option value="active">{isFa ? 'فعال' : 'Active'}</option>
                  <option value="suspended">{isFa ? 'معلق' : 'Suspended'}</option>
                  <option value="deactivated">{isFa ? 'غیرفعال' : 'Deactivated'}</option>
                </select>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={includeGuests} onChange={(e) => setIncludeGuests(e.target.checked)} />
                  <span>{isFa ? 'نمایش مهمان‌ها' : 'Include Guests'}</span>
                </label>

                {selectedUserIds.length > 0 && hasPerm(PLATFORM_PERMISSIONS.USERS_UPDATE) && (
                  <div className="flex items-center gap-1.5 ms-auto">
                    <span className="font-mono-tabular">{selectedUserIds.length} {isFa ? 'انتخاب‌شده' : 'selected'}:</span>
                    {['suspend', 'reactivate', 'force_logout'].map((act) => (
                      <button
                        key={act}
                        type="button"
                        onClick={async () => {
                          await authFetch('/api/admin/users/bulk', {
                            method: 'POST',
                            body: JSON.stringify({ userIds: selectedUserIds, action: act }),
                          });
                          setSelectedUserIds([]);
                          await loadModule('users');
                          showSuccess(isFa ? 'عملیات گروهی انجام شد.' : 'Bulk action applied.');
                        }}
                        className="h-8 px-2.5 rounded-[9px] fv-solid-panel font-medium cursor-pointer"
                      >
                        {act}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {recoveryTokenResult && (
                <div className="p-4 rounded-[16px] bg-amber-500/15 border border-amber-400/40 text-xs flex items-center justify-between gap-3">
                  <div>
                    <div className="font-bold">{isFa ? `توکن یک‌بارمصرف بازیابی رمز برای ${recoveryTokenResult.username}:` : `One-time recovery token for ${recoveryTokenResult.username}:`}</div>
                    <div className="font-mono-tabular mt-1 select-all">{recoveryTokenResult.token}</div>
                  </div>
                  <button type="button" onClick={() => setRecoveryTokenResult(null)} className="cursor-pointer"><X className="w-4 h-4" /></button>
                </div>
              )}

              {/* Mobile Cards (< md) */}
              <div className="md:hidden space-y-3">
                {usersList.map((u) => (
                  <div key={u.id} className="fv-glass rounded-[18px] p-4 space-y-2.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <label className="flex items-start gap-2.5 min-w-0 cursor-pointer">
                        <input
                          type="checkbox"
                          className="mt-1 shrink-0"
                          checked={selectedUserIds.includes(u.id)}
                          onChange={(e) =>
                            setSelectedUserIds((prev) => (e.target.checked ? [...prev, u.id] : prev.filter((x) => x !== u.id)))
                          }
                        />
                        <div className="min-w-0">
                          <div className="font-bold text-sm truncate">{u.displayName}</div>
                          <div className="text-[11px] text-[var(--fv-muted)] font-mono-tabular truncate">
                            @{u.username || u.uid} {u.email ? `· ${u.email}` : ''}
                          </div>
                        </div>
                      </label>
                      <span className={`font-semibold shrink-0 ${u.status === 'active' ? 'text-emerald-600' : 'text-rose-600'}`}>
                        {u.status}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-tabular text-[var(--fv-muted)]">
                      <span>{u.platformRole}{u.mfaEnabled ? ' · MFA' : ''}</span>
                      <span>{u.organizations?.length || 0} orgs · {u.activeSessionsCount || 0} active</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {hasPerm(PLATFORM_PERMISSIONS.USERS_UPDATE) && (
                        <>
                          <button type="button" onClick={() => setEditingUser(u)} className="h-9 px-3 rounded-[9px] fv-solid-panel cursor-pointer">
                            {isFa ? 'ویرایش' : 'Edit'}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const r = await authFetch(`/api/admin/users/${u.id}/recovery-token`, { method: 'POST' });
                              if (r.ok) {
                                const d = await r.json();
                                setRecoveryTokenResult({ username: u.username || u.uid, token: d.recoveryToken });
                              }
                            }}
                            className="h-9 px-3 rounded-[9px] fv-solid-panel cursor-pointer"
                          >
                            {isFa ? 'بازیابی' : 'Reset Token'}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await authFetch(`/api/admin/users/${u.id}/force-logout`, { method: 'POST' });
                              await loadModule('users');
                              showSuccess(isFa ? 'همه نشست‌های کاربر لغو شد.' : 'User sessions revoked.');
                            }}
                            className="h-9 px-3 rounded-[9px] fv-solid-panel cursor-pointer"
                          >
                            {isFa ? 'خروج اجباری' : 'Force Logout'}
                          </button>
                        </>
                      )}
                      {hasPerm(PLATFORM_PERMISSIONS.USERS_SUSPEND) && u.id !== profile.id && (
                        <button
                          type="button"
                          onClick={async () => {
                            const ep = u.status === 'active' ? 'suspend' : 'reactivate';
                            await authFetch(`/api/admin/users/${u.id}/${ep}`, { method: 'POST' });
                            await loadModule('users');
                          }}
                          className={`h-9 px-3 rounded-[9px] text-white cursor-pointer ${u.status === 'active' ? 'bg-rose-600' : 'bg-emerald-600'}`}
                        >
                          {u.status === 'active' ? (isFa ? 'تعلیق' : 'Suspend') : isFa ? 'فعالسازی' : 'Reactivate'}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table (>= md) */}
              <div className="hidden md:block fv-glass rounded-[20px] overflow-x-auto fv-palette-scroll">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[var(--fv-border)] text-[var(--fv-muted)]">
                      <th className="p-3 text-start">#</th>
                      <th className="p-3 text-start">{isFa ? 'کاربر' : 'User'}</th>
                      <th className="p-3 text-start">{isFa ? 'نقش پلتفرم' : 'Role'}</th>
                      <th className="p-3 text-start">{isFa ? 'وضعیت' : 'Status'}</th>
                      <th className="p-3 text-start">{isFa ? 'سازمان‌ها / نشست' : 'Orgs / Sessions'}</th>
                      <th className="p-3 text-end">{isFa ? 'عملیات' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {usersList.map((u) => (
                      <tr key={u.id} className="border-b border-[var(--fv-border)] hover:bg-[#502D55]/5">
                        <td className="p-3">
                          <input
                            type="checkbox"
                            checked={selectedUserIds.includes(u.id)}
                            onChange={(e) =>
                              setSelectedUserIds((prev) => (e.target.checked ? [...prev, u.id] : prev.filter((x) => x !== u.id)))
                            }
                          />
                        </td>
                        <td className="p-3">
                          <div className="font-semibold">{u.displayName}</div>
                          <div className="text-[11px] text-[var(--fv-muted)] font-mono-tabular">
                            @{u.username || u.uid} {u.email ? `· ${u.email}` : ''}
                          </div>
                        </td>
                        <td className="p-3 font-mono-tabular">{u.platformRole}</td>
                        <td className="p-3">
                          <span className={u.status === 'active' ? 'text-emerald-600 font-semibold' : 'text-rose-600 font-semibold'}>
                            {u.status}
                          </span>
                          {u.isLocked && <span className="ms-1 text-amber-600">(Locked)</span>}
                          {u.mfaEnabled && <span className="ms-1 text-[#935073]">[MFA]</span>}
                        </td>
                        <td className="p-3 font-mono-tabular">
                          {u.organizations?.length || 0} orgs · {u.activeSessionsCount || 0} active
                        </td>
                        <td className="p-3 text-end space-x-1 space-x-reverse whitespace-nowrap">
                          {hasPerm(PLATFORM_PERMISSIONS.USERS_UPDATE) && (
                            <>
                              <button type="button" onClick={() => setEditingUser(u)} className="px-2 py-1 rounded-[8px] fv-solid-panel cursor-pointer">
                                {isFa ? 'ویرایش' : 'Edit'}
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const r = await authFetch(`/api/admin/users/${u.id}/recovery-token`, { method: 'POST' });
                                  if (r.ok) {
                                    const d = await r.json();
                                    setRecoveryTokenResult({ username: u.username || u.uid, token: d.recoveryToken });
                                  }
                                }}
                                className="px-2 py-1 rounded-[8px] fv-solid-panel cursor-pointer"
                              >
                                {isFa ? 'توکن بازیابی' : 'Reset Token'}
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  await authFetch(`/api/admin/users/${u.id}/force-logout`, { method: 'POST' });
                                  await loadModule('users');
                                  showSuccess(isFa ? 'همه نشست‌های کاربر لغو شد.' : 'User sessions revoked.');
                                }}
                                className="px-2 py-1 rounded-[8px] fv-solid-panel cursor-pointer"
                              >
                                {isFa ? 'خروج اجباری' : 'Force Logout'}
                              </button>
                            </>
                          )}
                          {hasPerm(PLATFORM_PERMISSIONS.USERS_SUSPEND) && u.id !== profile.id && (
                            <button
                              type="button"
                              onClick={async () => {
                                const ep = u.status === 'active' ? 'suspend' : 'reactivate';
                                await authFetch(`/api/admin/users/${u.id}/${ep}`, { method: 'POST' });
                                await loadModule('users');
                              }}
                              className={`px-2 py-1 rounded-[8px] text-white cursor-pointer ${u.status === 'active' ? 'bg-rose-600' : 'bg-emerald-600'}`}
                            >
                              {u.status === 'active' ? (isFa ? 'تعلیق' : 'Suspend') : isFa ? 'فعالسازی' : 'Reactivate'}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Create User Modal */}
              {showCreateUser && (
                <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4">
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const r = await authFetch('/api/admin/users', { method: 'POST', body: JSON.stringify(newUserForm) });
                      const d = await r.json();
                      if (!r.ok) { setError(d.error || 'Failed'); return; }
                      setShowCreateUser(false);
                      setNewUserForm({ username: '', password: '', displayName: '', email: '', platformRole: 'PARTICIPANT' });
                      await loadModule('users');
                      showSuccess(isFa ? 'کاربر ایجاد شد.' : 'User created.');
                    }}
                    className="fv-glass w-full max-w-md rounded-[24px] p-6 space-y-3"
                  >
                    <h2 className="text-base font-bold">{isFa ? 'ایجاد کاربر جدید' : 'Create User'}</h2>
                    <input required dir="ltr" placeholder="username" value={newUserForm.username} onChange={(e) => setNewUserForm((f) => ({ ...f, username: e.target.value }))} className="w-full h-10 px-3 rounded-[10px] vd-surface-input text-xs" />
                    <input required type="password" dir="ltr" placeholder="password" value={newUserForm.password} onChange={(e) => setNewUserForm((f) => ({ ...f, password: e.target.value }))} className="w-full h-10 px-3 rounded-[10px] vd-surface-input text-xs" />
                    <input placeholder={isFa ? 'نام نمایشی' : 'Display name'} value={newUserForm.displayName} onChange={(e) => setNewUserForm((f) => ({ ...f, displayName: e.target.value }))} className="w-full h-10 px-3 rounded-[10px] vd-surface-input text-xs" />
                    <input type="email" dir="ltr" placeholder="email (optional)" value={newUserForm.email} onChange={(e) => setNewUserForm((f) => ({ ...f, email: e.target.value }))} className="w-full h-10 px-3 rounded-[10px] vd-surface-input text-xs" />
                    <select value={newUserForm.platformRole} onChange={(e) => setNewUserForm((f) => ({ ...f, platformRole: e.target.value }))} className="w-full h-10 px-3 rounded-[10px] vd-surface-input text-xs">
                      {PLATFORM_ROLE_DEFINITIONS.filter((r) => r.key !== 'GUEST').map((r) => (
                        <option key={r.key} value={r.key}>{isFa ? r.nameFa : r.nameEn}</option>
                      ))}
                    </select>
                    <div className="flex gap-2 pt-2">
                      <button type="submit" className="flex-1 h-10 rounded-[11px] vd-btn-primary text-xs font-semibold cursor-pointer">{isFa ? 'ایجاد' : 'Create'}</button>
                      <button type="button" onClick={() => setShowCreateUser(false)} className="h-10 px-4 rounded-[11px] fv-solid-panel text-xs cursor-pointer">{isFa ? 'انصراف' : 'Cancel'}</button>
                    </div>
                  </form>
                </div>
              )}

              {/* Edit User Modal */}
              {editingUser && (
                <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4">
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const r = await authFetch(`/api/admin/users/${editingUser.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({
                          displayName: editingUser.displayName,
                          email: editingUser.email,
                          platformRole: editingUser.platformRole,
                          mustChangePassword: editingUser.mustChangePassword,
                          adminNotes: editingUser.adminNotes,
                        }),
                      });
                      const d = await r.json();
                      if (!r.ok) { setError(d.error || 'Update failed'); return; }
                      setEditingUser(null);
                      await loadModule('users');
                      showSuccess(isFa ? 'کاربر به‌روزرسانی شد.' : 'User updated.');
                    }}
                    className="fv-glass w-full max-w-md rounded-[24px] p-6 space-y-3"
                  >
                    <h2 className="text-base font-bold">{isFa ? `ویرایش @${editingUser.username || editingUser.uid}` : `Edit @${editingUser.username || editingUser.uid}`}</h2>
                    <input value={editingUser.displayName || ''} onChange={(e) => setEditingUser({ ...editingUser, displayName: e.target.value })} className="w-full h-10 px-3 rounded-[10px] vd-surface-input text-xs" />
                    <input dir="ltr" value={editingUser.email || ''} onChange={(e) => setEditingUser({ ...editingUser, email: e.target.value })} placeholder="email" className="w-full h-10 px-3 rounded-[10px] vd-surface-input text-xs" />
                    <select value={editingUser.platformRole} onChange={(e) => setEditingUser({ ...editingUser, platformRole: e.target.value })} className="w-full h-10 px-3 rounded-[10px] vd-surface-input text-xs">
                      {PLATFORM_ROLE_DEFINITIONS.filter((r) => r.key !== 'GUEST').map((r) => (
                        <option key={r.key} value={r.key}>{isFa ? r.nameFa : r.nameEn}</option>
                      ))}
                    </select>
                    <label className="flex items-center gap-2 text-xs">
                      <input type="checkbox" checked={Boolean(editingUser.mustChangePassword)} onChange={(e) => setEditingUser({ ...editingUser, mustChangePassword: e.target.checked })} />
                      <span>{isFa ? 'الزام به تغییر رمز عبور در ورود بعدی' : 'Require password change'}</span>
                    </label>
                    <textarea value={editingUser.adminNotes || ''} onChange={(e) => setEditingUser({ ...editingUser, adminNotes: e.target.value })} placeholder={isFa ? 'یادداشت مدیر' : 'Admin notes'} className="w-full h-20 p-3 rounded-[10px] vd-surface-input text-xs" />
                    <div className="flex gap-2">
                      <button type="submit" className="flex-1 h-10 rounded-[11px] vd-btn-primary text-xs font-semibold cursor-pointer">{isFa ? 'ذخیره' : 'Save'}</button>
                      <button type="button" onClick={() => setEditingUser(null)} className="h-10 px-4 rounded-[11px] fv-solid-panel text-xs cursor-pointer">{isFa ? 'بستن' : 'Close'}</button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          )}

          {/* 3. ORGANIZATIONS */}
          {activeModule === 'organizations' && (
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-3">
                <h1 className="text-xl font-bold">{isFa ? 'سازمان‌ها و آموزشگاه‌ها' : 'Organizations'}</h1>
                {hasPerm(PLATFORM_PERMISSIONS.ORGANIZATIONS_CREATE) && (
                  <button type="button" onClick={() => setShowCreateOrg(true)} className="h-9 px-4 rounded-[11px] vd-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isFa ? 'ایجاد سازمان' : 'New Organization'}</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {orgsList.map((o) => (
                  <div key={o.id} className="fv-glass rounded-[20px] p-5 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-sm">{o.name}</div>
                        <div className="text-[11px] text-[var(--fv-muted)] font-mono-tabular">
                          {o.slug} · {o.workspaceType} · {o.plan?.nameFa || 'Free'}
                        </div>
                      </div>
                      <span className={`text-xs font-semibold ${o.emergencyDisabled || o.status !== 'active' ? 'text-rose-600' : 'text-emerald-600'}`}>
                        {o.emergencyDisabled ? 'suspended' : o.status}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs font-mono-tabular p-2.5 rounded-[12px] fv-solid-panel">
                      <div>{isFa ? 'اعضا:' : 'Members:'} {o.memberCount}</div>
                      <div>{isFa ? 'جلسات:' : 'Events:'} {o.sessionCount}</div>
                      <div>{formatBytes(o.storageBytes)}</div>
                    </div>
                    <div className="text-[11px] text-[var(--fv-muted)]">
                      {isFa ? 'مالک:' : 'Owner:'} {o.owner ? `${o.owner.displayName} (@${o.owner.username || o.owner.id})` : '-'}
                    </div>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={async () => {
                          await authFetch(`/api/admin/organizations/${o.id}/toggle-emergency`, { method: 'POST' });
                          await loadModule('organizations');
                        }}
                        className={`h-8 px-3 rounded-[9px] text-xs font-medium text-white cursor-pointer ${o.emergencyDisabled ? 'bg-emerald-600' : 'bg-rose-600'}`}
                      >
                        {o.emergencyDisabled ? (isFa ? 'فعالسازی مجدد' : 'Reactivate') : isFa ? 'تعلیق اضطراری' : 'Suspend'}
                      </button>
                      <button type="button" onClick={() => setEditingOrg(o)} className="h-8 px-3 rounded-[9px] fv-solid-panel text-xs cursor-pointer">
                        {isFa ? 'محدودیت‌ها و ویرایش' : 'Limits & Edit'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await authFetch(`/api/admin/organizations/${o.id}`, { method: 'DELETE' });
                          await loadModule('organizations');
                        }}
                        className="h-8 px-3 rounded-[9px] fv-solid-panel text-rose-600 text-xs cursor-pointer"
                      >
                        {isFa ? 'بایگانی' : 'Archive'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {showCreateOrg && (
                <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4">
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const r = await authFetch('/api/admin/organizations', {
                        method: 'POST',
                        body: JSON.stringify({
                          name: newOrgForm.name,
                          workspaceType: newOrgForm.workspaceType,
                          ownerUserId: newOrgForm.ownerUserId ? Number(newOrgForm.ownerUserId) : undefined,
                        }),
                      });
                      if (!r.ok) { setError((await r.json()).error || 'Failed'); return; }
                      setShowCreateOrg(false);
                      setNewOrgForm({ name: '', workspaceType: 'institute', ownerUserId: '' });
                      await loadModule('organizations');
                    }}
                    className="fv-glass w-full max-w-md rounded-[24px] p-6 space-y-3"
                  >
                    <h2 className="text-base font-bold">{isFa ? 'ایجاد سازمان جدید' : 'Create Organization'}</h2>
                    <input required placeholder={isFa ? 'نام سازمان' : 'Organization name'} value={newOrgForm.name} onChange={(e) => setNewOrgForm((f) => ({ ...f, name: e.target.value }))} className="w-full h-10 px-3 rounded-[10px] vd-surface-input text-xs" />
                    <select value={newOrgForm.workspaceType} onChange={(e) => setNewOrgForm((f) => ({ ...f, workspaceType: e.target.value }))} className="w-full h-10 px-3 rounded-[10px] vd-surface-input text-xs">
                      <option value="institute">{isFa ? 'آموزشگاه / سازمان' : 'Institute'}</option>
                      <option value="personal">{isFa ? 'فضای شخصی' : 'Personal'}</option>
                    </select>
                    <input type="number" dir="ltr" placeholder={isFa ? 'شناسه عددی مالک (خالی = خودتان)' : 'Owner user ID (optional)'} value={newOrgForm.ownerUserId} onChange={(e) => setNewOrgForm((f) => ({ ...f, ownerUserId: e.target.value }))} className="w-full h-10 px-3 rounded-[10px] vd-surface-input text-xs" />
                    <div className="flex gap-2">
                      <button type="submit" className="flex-1 h-10 rounded-[11px] vd-btn-primary text-xs font-semibold cursor-pointer">{isFa ? 'ایجاد' : 'Create'}</button>
                      <button type="button" onClick={() => setShowCreateOrg(false)} className="h-10 px-4 rounded-[11px] fv-solid-panel text-xs cursor-pointer">{isFa ? 'بستن' : 'Cancel'}</button>
                    </div>
                  </form>
                </div>
              )}

              {editingOrg && (
                <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4">
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const r = await authFetch(`/api/admin/organizations/${editingOrg.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({
                          name: editingOrg.name,
                          adminNotes: editingOrg.adminNotes,
                          customLimits: editingOrg.customLimits,
                        }),
                      });
                      if (!r.ok) { setError((await r.json()).error || 'Failed'); return; }
                      setEditingOrg(null);
                      await loadModule('organizations');
                    }}
                    className="fv-glass w-full max-w-md rounded-[24px] p-6 space-y-3"
                  >
                    <h2 className="text-base font-bold">{editingOrg.name}</h2>
                    <input value={editingOrg.name} onChange={(e) => setEditingOrg({ ...editingOrg, name: e.target.value })} className="w-full h-10 px-3 rounded-[10px] vd-surface-input text-xs" />
                    <input
                      type="number"
                      placeholder={isFa ? 'سقف سفارشی شرکت‌کنندگان' : 'Custom max participants'}
                      value={editingOrg.customLimits?.maxParticipants ?? ''}
                      onChange={(e) => setEditingOrg({ ...editingOrg, customLimits: { ...editingOrg.customLimits, maxParticipants: e.target.value ? Number(e.target.value) : undefined } })}
                      className="w-full h-10 px-3 rounded-[10px] vd-surface-input text-xs"
                    />
                    <label className="flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={Boolean(editingOrg.customLimits?.suspendSessionCreation)}
                        onChange={(e) => setEditingOrg({ ...editingOrg, customLimits: { ...editingOrg.customLimits, suspendSessionCreation: e.target.checked } })}
                      />
                      <span>{isFa ? 'محدودیت ایجاد جلسه جدید' : 'Suspend new session creation'}</span>
                    </label>
                    <textarea value={editingOrg.adminNotes || ''} onChange={(e) => setEditingOrg({ ...editingOrg, adminNotes: e.target.value })} placeholder={isFa ? 'یادداشت مدیر' : 'Admin notes'} className="w-full h-20 p-3 rounded-[10px] vd-surface-input text-xs" />
                    <div className="flex gap-2">
                      <button type="submit" className="flex-1 h-10 rounded-[11px] vd-btn-primary text-xs font-semibold cursor-pointer">{isFa ? 'ذخیره' : 'Save'}</button>
                      <button type="button" onClick={() => setEditingOrg(null)} className="h-10 px-4 rounded-[11px] fv-solid-panel text-xs cursor-pointer">{isFa ? 'انصراف' : 'Cancel'}</button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          )}

          {/* 4. ROLES & PERMISSIONS (Interactive Platform + Org RBAC Center) */}
          {activeModule === 'roles' && rolesData && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-xl font-bold">{isFa ? 'ماتریس نقش‌ها و دسترسی‌های پلتفرم و سازمان‌ها' : 'Roles & Permissions Management Center'}</h1>
                  <p className="text-xs text-[var(--fv-muted)]">
                    {isFa
                      ? 'نقش هر کاربر را تغییر دهید، مجوزهای دقیق پلتفرم را شخصی‌سازی کنید و نقش‌های سازمان‌ها را مدیریت نمایید.'
                      : 'Assign platform roles, customize granular permissions per account, and manage organization RBAC.'}
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <span className="px-3 py-1.5 rounded-[10px] fv-solid-panel font-mono-tabular">
                    {isFa
                      ? `${formatNumber(rolesData.platformRoles?.length || 0, locale)} نقش پلتفرم · ${formatNumber(rolesData.allPermissions?.length || 0, locale)} مجوز`
                      : `${rolesData.platformRoles?.length || 0} roles · ${rolesData.allPermissions?.length || 0} perms`}
                  </span>
                </div>
              </div>

              {/* Role Definitions Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {rolesData.platformRoles?.map((role: any) => {
                  const perms: string[] = Array.isArray(role.permissions) ? role.permissions : [];
                  const selected = selectedRoleFilter === role.key;
                  return (
                    <button
                      key={role.key}
                      type="button"
                      onClick={() => setSelectedRoleFilter((prev) => (prev === role.key ? '' : role.key))}
                      className={`text-start fv-glass rounded-[20px] p-4 space-y-2.5 transition-all cursor-pointer ${
                        selected ? 'ring-2 ring-[#935073] dark:ring-[#F6DBC0] shadow-md' : 'hover:border-[var(--fv-accent)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-sm truncate">{isFa ? role.nameFa : role.nameEn}</div>
                          <div className="text-[11px] text-[var(--fv-muted)] font-mono-tabular truncate">
                            {role.key} · {role.scope}
                          </div>
                        </div>
                        <span className="text-xs font-mono-tabular font-bold px-2 py-0.5 rounded-[8px] fv-solid-panel shrink-0">
                          {formatNumber(role.userCount || 0, locale)} {isFa ? 'کاربر' : 'users'}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono-tabular text-[var(--fv-muted)] pt-2 border-t border-[var(--fv-border)] line-clamp-2">
                        {perms.length > 0
                          ? perms.join(' · ')
                          : isFa
                            ? 'دسترسی در سطح سازمان یا جلسه'
                            : 'Organization / session-scoped access'}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* User Role Assignment & Granular Permissions */}
              <div className="fv-glass rounded-[22px] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold">{isFa ? 'تخصیص نقش و مجوزهای اختصاصی کاربران' : 'User Role & Granular Permission Assignments'}</h2>
                    <p className="text-xs text-[var(--fv-muted)]">
                      {selectedRoleFilter
                        ? isFa
                          ? `فیلتر فعال روی نقش ${selectedRoleFilter}`
                          : `Filtered by ${selectedRoleFilter}`
                        : isFa
                          ? 'روی هر کاربر بزنید تا نقش و مجوزهای ۲۱گانه او را تغییر دهید.'
                          : 'Select any account to assign its platform role or toggle individual permissions.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {selectedRoleFilter && (
                      <button
                        type="button"
                        onClick={() => setSelectedRoleFilter('')}
                        className="h-9 px-3 rounded-[10px] fv-solid-panel text-xs cursor-pointer"
                      >
                        {isFa ? 'حذف فیلتر' : 'Clear filter'}
                      </button>
                    )}
                    <input
                      value={roleSearch}
                      onChange={(e) => setRoleSearch(e.target.value)}
                      placeholder={isFa ? 'جستجوی کاربر...' : 'Filter user...'}
                      className="h-9 px-3 rounded-[10px] vd-surface-input text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                  {(rolesData.users || [])
                    .filter((u: any) => (!selectedRoleFilter || u.platformRole === selectedRoleFilter))
                    .filter((u: any) => {
                      const q = roleSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        (u.displayName || '').toLowerCase().includes(q) ||
                        (u.username || '').toLowerCase().includes(q) ||
                        (u.email || '').toLowerCase().includes(q)
                      );
                    })
                    .map((u: any) => {
                      const roleDef = PLATFORM_ROLE_DEFINITIONS.find((r) => r.key === u.platformRole);
                      const effectiveCount = Array.isArray(u.platformPermissions) ? u.platformPermissions.length : 0;
                      return (
                        <div key={u.id} className="rounded-[16px] fv-solid-panel p-4 flex flex-col justify-between gap-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-sm font-bold truncate">{u.displayName}</div>
                              <div className="text-[11px] text-[var(--fv-muted)] font-mono-tabular truncate">
                                @{u.username || u.id} {u.email ? `· ${u.email}` : ''}
                              </div>
                            </div>
                            <span className="text-[11px] font-mono-tabular font-semibold text-[#935073] dark:text-[#F6DBC0] shrink-0">
                              {formatNumber(effectiveCount, locale)} {isFa ? 'مجوز' : 'perms'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--fv-border)]">
                            <span className="text-xs font-semibold">
                              {roleDef ? (isFa ? roleDef.nameFa : roleDef.nameEn) : u.platformRole}
                            </span>
                            {hasPerm(PLATFORM_PERMISSIONS.USERS_UPDATE) && (
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingRoleUser({
                                    ...u,
                                    platformPermissions: Array.isArray(u.platformPermissions) ? [...u.platformPermissions] : [],
                                  })
                                }
                                className="h-8 px-3 rounded-[9px] vd-btn-primary text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>{isFa ? 'تنظیم دسترسی' : 'Edit Access'}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>

              {/* Organization Roles Matrix */}
              {Array.isArray(rolesData.organizationRoles) && rolesData.organizationRoles.length > 0 && (
                <div className="fv-glass rounded-[22px] p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-bold">
                      {isFa ? 'نقش‌های درون‌سازمانی و سفارشی آموزشگاه‌ها' : 'Organization & Custom Workspace Roles'}
                    </h2>
                    <span className="text-xs font-mono-tabular text-[var(--fv-muted)]">
                      {formatNumber(rolesData.orgCustomRolesCount || 0, locale)} {isFa ? 'نقش سفارشی' : 'custom roles'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {rolesData.organizationRoles.map((or: any) => (
                      <div key={or.id} className="rounded-[16px] fv-solid-panel p-4 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-bold truncate">{isFa ? or.nameFa : or.nameEn}</div>
                          <div className="text-[11px] text-[var(--fv-muted)] truncate">
                            {or.organizationName} · {or.isSystem ? (isFa ? 'سیستمی' : 'Built-in') : (isFa ? 'سفارشی' : 'Custom')}
                          </div>
                          <div className="text-[11px] font-mono-tabular text-[#935073] dark:text-[#F6DBC0] mt-0.5">
                            {formatNumber(or.capabilities?.length || 0, locale)} {isFa ? 'قابلیت فعال' : 'capabilities'}
                          </div>
                        </div>
                        {hasPerm(PLATFORM_PERMISSIONS.ORGANIZATIONS_UPDATE) && or.key !== 'org_owner' && (
                          <button
                            type="button"
                            onClick={() =>
                              setEditingOrgRole({
                                ...or,
                                capabilities: Array.isArray(or.capabilities) ? [...or.capabilities] : [],
                              })
                            }
                            className="h-8 px-3 rounded-[9px] fv-glass-blue text-xs font-semibold shrink-0 cursor-pointer"
                          >
                            {isFa ? 'ویرایش' : 'Edit'}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Edit User Role & Granular Permissions Modal */}
              {editingRoleUser && (
                <div className="fixed inset-0 z-50 bg-[#160A1A]/65 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setRoleSaving(true);
                      setError('');
                      try {
                        const payload: Record<string, unknown> = {
                          platformRole: editingRoleUser.platformRole,
                        };
                        if (hasPerm(PLATFORM_PERMISSIONS.ADMIN_MANAGE)) {
                          payload.platformPermissions = editingRoleUser.platformPermissions;
                        }
                        const r = await authFetch(`/api/admin/users/${editingRoleUser.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify(payload),
                        });
                        const d = await r.json();
                        if (!r.ok) throw new Error(d.error || 'Failed to update role');
                        setEditingRoleUser(null);
                        await loadModule('roles');
                        showSuccess(isFa ? 'نقش و دسترسی‌های کاربر با موفقیت ذخیره شد.' : 'User role and permissions updated.');
                      } catch (err: unknown) {
                        setError(err instanceof Error ? err.message : 'Update failed');
                      } finally {
                        setRoleSaving(false);
                      }
                    }}
                    className="fv-glass w-full max-w-2xl rounded-[26px] p-5 sm:p-6 space-y-4 max-h-[90dvh] overflow-y-auto fv-palette-scroll my-auto"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h3 className="text-base font-bold">
                          {isFa ? `تنظیم نقش و مجوزهای ${editingRoleUser.displayName}` : `Role & Permissions: ${editingRoleUser.displayName}`}
                        </h3>
                        <div className="text-xs text-[var(--fv-muted)] font-mono-tabular">@{editingRoleUser.username || editingRoleUser.id}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setEditingRoleUser(null)}
                        className="h-9 w-9 rounded-[10px] fv-solid-panel inline-flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold">{isFa ? 'نقش اصلی پلتفرم' : 'Platform Role'}</label>
                      <select
                        value={editingRoleUser.platformRole}
                        onChange={(e) => {
                          const nextRole = e.target.value;
                          const def = PLATFORM_ROLE_DEFINITIONS.find((r) => r.key === nextRole);
                          setEditingRoleUser({
                            ...editingRoleUser,
                            platformRole: nextRole,
                            platformPermissions: def ? [...def.permissions] : editingRoleUser.platformPermissions,
                          });
                        }}
                        className="w-full h-10 px-3 rounded-[10px] vd-surface-input text-xs"
                      >
                        {PLATFORM_ROLE_DEFINITIONS.filter((r) => r.key !== 'GUEST').map((r) => (
                          <option key={r.key} value={r.key}>
                            {isFa ? r.nameFa : r.nameEn} ({r.key})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold">
                          {isFa ? 'مجوزهای ۲۱گانه دسترسی' : 'Granular Platform Permissions'}
                        </span>
                        {!hasPerm(PLATFORM_PERMISSIONS.ADMIN_MANAGE) && (
                          <span className="text-[11px] text-amber-600">
                            {isFa ? 'سفارشی‌سازی تک‌مجوز نیازمند دسترسی admin.manage است' : 'Requires admin.manage'}
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-64 overflow-y-auto fv-palette-scroll p-2 rounded-[14px] fv-solid-panel">
                        {ALL_PLATFORM_PERMISSIONS.map((perm) => {
                          const checked = editingRoleUser.platformPermissions?.includes(perm);
                          const canToggle = hasPerm(PLATFORM_PERMISSIONS.ADMIN_MANAGE) && editingRoleUser.platformRole !== 'SUPER_ADMIN';
                          return (
                            <label
                              key={perm}
                              className={`flex items-center gap-2 p-2 rounded-[9px] text-xs font-mono-tabular ${
                                canToggle ? 'cursor-pointer hover:bg-[#502D55]/8 dark:hover:bg-[#F6DBC0]/10' : 'opacity-70'
                              }`}
                            >
                              <input
                                type="checkbox"
                                disabled={!canToggle}
                                checked={Boolean(checked || editingRoleUser.platformRole === 'SUPER_ADMIN')}
                                onChange={() => {
                                  const prev: string[] = editingRoleUser.platformPermissions || [];
                                  setEditingRoleUser({
                                    ...editingRoleUser,
                                    platformPermissions: checked ? prev.filter((x) => x !== perm) : [...prev, perm],
                                  });
                                }}
                              />
                              <span>{perm}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex gap-2 pt-2">
                      <button
                        type="submit"
                        disabled={roleSaving}
                        className="flex-1 h-10 rounded-[11px] vd-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-60"
                      >
                        {roleSaving ? (isFa ? 'در حال ذخیره...' : 'Saving...') : isFa ? 'ذخیره تغییرات دسترسی' : 'Save Permissions'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingRoleUser(null)}
                        className="h-10 px-4 rounded-[11px] fv-solid-panel text-xs cursor-pointer"
                      >
                        {isFa ? 'انصراف' : 'Cancel'}
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* Edit Organization Role Capabilities Modal */}
              {editingOrgRole && (
                <div className="fixed inset-0 z-50 bg-[#160A1A]/65 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setRoleSaving(true);
                      setError('');
                      try {
                        const r = await authFetch(`/api/admin/org-roles/${editingOrgRole.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({
                            nameFa: editingOrgRole.nameFa,
                            nameEn: editingOrgRole.nameEn,
                            capabilities: editingOrgRole.capabilities,
                          }),
                        });
                        const d = await r.json();
                        if (!r.ok) throw new Error(d.error || 'Failed to update organization role');
                        setEditingOrgRole(null);
                        await loadModule('roles');
                        showSuccess(isFa ? 'دسترسی‌های نقش سازمانی ذخیره شد.' : 'Organization role updated.');
                      } catch (err: unknown) {
                        setError(err instanceof Error ? err.message : 'Update failed');
                      } finally {
                        setRoleSaving(false);
                      }
                    }}
                    className="fv-glass w-full max-w-2xl rounded-[26px] p-5 sm:p-6 space-y-4 max-h-[90dvh] overflow-y-auto fv-palette-scroll my-auto"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h3 className="text-base font-bold">
                          {isFa ? `ویرایش نقش «${editingOrgRole.nameFa}»` : `Edit Org Role: ${editingOrgRole.nameEn}`}
                        </h3>
                        <div className="text-xs text-[var(--fv-muted)]">{editingOrgRole.organizationName}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setEditingOrgRole(null)}
                        className="h-9 w-9 rounded-[10px] fv-solid-panel inline-flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    {!editingOrgRole.isSystem && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <input
                          required
                          value={editingOrgRole.nameFa}
                          onChange={(e) => setEditingOrgRole({ ...editingOrgRole, nameFa: e.target.value })}
                          placeholder={isFa ? 'عنوان فارسی' : 'Name FA'}
                          className="h-10 px-3 rounded-[10px] vd-surface-input text-xs"
                        />
                        <input
                          value={editingOrgRole.nameEn || ''}
                          onChange={(e) => setEditingOrgRole({ ...editingOrgRole, nameEn: e.target.value })}
                          placeholder="Name EN"
                          className="h-10 px-3 rounded-[10px] vd-surface-input text-xs"
                        />
                      </div>
                    )}

                    <div className="space-y-3 max-h-72 overflow-y-auto fv-palette-scroll p-3 rounded-[14px] fv-solid-panel">
                      {PERMISSION_GROUPS.map((grp) => (
                        <div key={grp.id} className="space-y-1.5">
                          <div className="text-xs font-bold text-[#935073] dark:text-[#F6DBC0]">
                            {isFa ? grp.labelFa : grp.labelEn}
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {grp.items.map((cap) => {
                              const checked = editingOrgRole.capabilities?.includes(cap.key);
                              return (
                                <label key={cap.key} className="flex items-center gap-2 text-xs cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(checked)}
                                    onChange={() => {
                                      const prev: string[] = editingOrgRole.capabilities || [];
                                      setEditingOrgRole({
                                        ...editingOrgRole,
                                        capabilities: checked ? prev.filter((c) => c !== cap.key) : [...prev, cap.key],
                                      });
                                    }}
                                  />
                                  <span>{isFa ? cap.labelFa : cap.labelEn}</span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={roleSaving}
                        className="flex-1 h-10 rounded-[11px] vd-btn-primary text-xs font-semibold cursor-pointer"
                      >
                        {roleSaving ? (isFa ? 'در حال ذخیره...' : 'Saving...') : isFa ? 'ذخیره نقش سازمانی' : 'Save Role'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingOrgRole(null)}
                        className="h-10 px-4 rounded-[11px] fv-solid-panel text-xs cursor-pointer"
                      >
                        {isFa ? 'انصراف' : 'Cancel'}
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          )}

          {/* 5. SUBSCRIPTIONS */}
          {activeModule === 'subscriptions' && subsData && (
            <div className="space-y-5">
              <h1 className="text-xl font-bold">{isFa ? 'مدیریت اشتراک‌های سازمان‌ها' : 'Subscriptions & Plan Assignments'}</h1>

              {hasPerm(PLATFORM_PERMISSIONS.SUBSCRIPTIONS_MANAGE) && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!subForm.orgId || !subForm.planId) return;
                    const r = await authFetch(`/api/admin/subscriptions/${subForm.orgId}/assign`, {
                      method: 'POST',
                      body: JSON.stringify({
                        planId: Number(subForm.planId),
                        billingPeriod: subForm.billingPeriod,
                        status: subForm.status,
                        durationDays: Number(subForm.durationDays || 30),
                        promoLabel: subForm.promoLabel || undefined,
                      }),
                    });
                    if (!r.ok) { setError((await r.json()).error || 'Failed'); return; }
                    await loadModule('subscriptions');
                    showSuccess(isFa ? 'اشتراک اختصاص یافت.' : 'Subscription assigned.');
                  }}
                  className="fv-glass rounded-[20px] p-5 grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs items-end"
                >
                  <select required value={subForm.orgId} onChange={(e) => setSubForm((f) => ({ ...f, orgId: e.target.value }))} className="h-9 px-2.5 rounded-[10px] vd-surface-input">
                    <option value="">{isFa ? 'انتخاب سازمان...' : 'Select org...'}</option>
                    {orgsList.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                  </select>
                  <select required value={subForm.planId} onChange={(e) => setSubForm((f) => ({ ...f, planId: e.target.value }))} className="h-9 px-2.5 rounded-[10px] vd-surface-input">
                    <option value="">{isFa ? 'انتخاب پلن...' : 'Select plan...'}</option>
                    {plansData?.plans?.map((p: any) => <option key={p.id} value={p.id}>{isFa ? p.nameFa : p.nameEn}</option>)}
                  </select>
                  <select value={subForm.status} onChange={(e) => setSubForm((f) => ({ ...f, status: e.target.value }))} className="h-9 px-2.5 rounded-[10px] vd-surface-input">
                    <option value="active">active</option>
                    <option value="trialing">trialing</option>
                    <option value="suspended">suspended</option>
                  </select>
                  <input type="number" value={subForm.durationDays} onChange={(e) => setSubForm((f) => ({ ...f, durationDays: e.target.value }))} placeholder="Days" className="h-9 px-2.5 rounded-[10px] vd-surface-input" />
                  <input value={subForm.promoLabel} onChange={(e) => setSubForm((f) => ({ ...f, promoLabel: e.target.value }))} placeholder={isFa ? 'برچسب آفر (اختیاری)' : 'Promo label'} className="h-9 px-2.5 rounded-[10px] vd-surface-input" />
                  <button type="submit" className="h-9 rounded-[10px] vd-btn-primary font-semibold cursor-pointer">{isFa ? 'اعمال اشتراک' : 'Assign'}</button>
                </form>
              )}

              {/* Mobile Cards (< md) */}
              <div className="md:hidden space-y-3">
                {subsData.subscriptions?.map((s: any) => (
                  <div key={s.id} className="fv-glass rounded-[18px] p-4 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-sm">{s.organizationName}</span>
                      <span className="font-mono-tabular font-semibold text-[#935073] dark:text-[#F6DBC0]">{s.status}</span>
                    </div>
                    <div className="text-[var(--fv-muted)] flex items-center justify-between">
                      <span>{s.plan ? (isFa ? s.plan.nameFa : s.plan.nameEn) : s.planId} ({s.billingPeriod})</span>
                      <span className="font-mono-tabular font-semibold text-[var(--fv-ink)]">{formatToman(s.priceSnapshotToman ?? 0, locale)}</span>
                    </div>
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={async () => {
                          await authFetch(`/api/admin/subscriptions/${s.id}`, { method: 'PATCH', body: JSON.stringify({ extendDays: 30 }) });
                          await loadModule('subscriptions');
                        }}
                        className="flex-1 h-9 rounded-[9px] fv-solid-panel font-semibold cursor-pointer"
                      >
                        +30d
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await authFetch(`/api/admin/subscriptions/${s.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ status: s.status === 'active' ? 'suspended' : 'active' }),
                          });
                          await loadModule('subscriptions');
                        }}
                        className="flex-1 h-9 rounded-[9px] fv-solid-panel font-semibold cursor-pointer"
                      >
                        {s.status === 'active' ? 'Suspend' : 'Activate'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table (>= md) */}
              <div className="hidden md:block fv-glass rounded-[20px] overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[var(--fv-border)] text-[var(--fv-muted)]">
                      <th className="p-3 text-start">{isFa ? 'سازمان' : 'Organization'}</th>
                      <th className="p-3 text-start">{isFa ? 'پلن' : 'Plan'}</th>
                      <th className="p-3 text-start">{isFa ? 'وضعیت' : 'Status'}</th>
                      <th className="p-3 text-start">{isFa ? 'مبلغ اسنپ‌شات' : 'Snapshot'}</th>
                      <th className="p-3 text-start">{isFa ? 'پایان دوره' : 'Period End'}</th>
                      <th className="p-3 text-end">{isFa ? 'عملیات' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {subsData.subscriptions?.map((s: any) => (
                      <tr key={s.id} className="border-b border-[var(--fv-border)]">
                        <td className="p-3 font-semibold">{s.organizationName}</td>
                        <td className="p-3">{s.plan ? (isFa ? s.plan.nameFa : s.plan.nameEn) : s.planId} ({s.billingPeriod})</td>
                        <td className="p-3 font-mono-tabular">{s.status}</td>
                        <td className="p-3 font-mono-tabular">{formatToman(s.priceSnapshotToman ?? 0, locale)}</td>
                        <td className="p-3 font-mono-tabular">{s.currentPeriodEnd ? formatDateTime(s.currentPeriodEnd, locale) : '-'}</td>
                        <td className="p-3 text-end space-x-1 space-x-reverse">
                          <button
                            type="button"
                            onClick={async () => {
                              await authFetch(`/api/admin/subscriptions/${s.id}`, { method: 'PATCH', body: JSON.stringify({ extendDays: 30 }) });
                              await loadModule('subscriptions');
                            }}
                            className="px-2 py-1 rounded-[8px] fv-solid-panel cursor-pointer"
                          >
                            +30d
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await authFetch(`/api/admin/subscriptions/${s.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ status: s.status === 'active' ? 'suspended' : 'active' }),
                              });
                              await loadModule('subscriptions');
                            }}
                            className="px-2 py-1 rounded-[8px] fv-solid-panel cursor-pointer"
                          >
                            {s.status === 'active' ? 'Suspend' : 'Activate'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 6. PRICING & PLANS */}
          {activeModule === 'plans' && plansData && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-xl font-bold">{isFa ? 'قیمت‌گذاری و پلن‌ها' : 'Pricing & Plan Catalog'}</h1>
                  <p className="text-xs text-[var(--fv-muted)]">
                    {isFa
                      ? 'با هر تغییر قیمت، نسخه جدید ثبت می‌شود و فاکتورهای قبلی دست‌نخورده می‌مانند.'
                      : 'Price changes create a new version while preserving existing subscription snapshots.'}
                  </p>
                </div>
                <button type="button" onClick={() => setShowCreatePlan(true)} className="h-10 px-4 rounded-[12px] vd-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                  <Plus className="w-4 h-4" />
                  <span>{isFa ? 'پلن جدید' : 'Create Plan'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {plansData.plans?.map((p: any) => (
                  <div key={p.id} className="fv-glass rounded-[22px] p-5 space-y-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-base">{isFa ? p.nameFa : p.nameEn}</div>
                        <div className="text-[11px] text-[var(--fv-muted)] font-mono-tabular">{p.slug} · v{p.version}</div>
                      </div>
                      <span className={`text-xs font-semibold ${p.isArchived ? 'text-rose-500' : p.isActive ? 'text-emerald-600' : 'text-amber-600'}`}>
                        {p.isArchived ? (isFa ? 'بایگانی‌شده' : 'archived') : p.isActive ? (isFa ? 'فعال' : 'active') : (isFa ? 'غیرفعال' : 'inactive')}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs font-mono-tabular p-3.5 rounded-[14px] fv-solid-panel">
                      <div>{isFa ? 'ماهانه:' : 'Monthly:'} <strong>{formatToman(p.monthlyToman, locale)}</strong></div>
                      <div>{isFa ? 'سالانه:' : 'Annual:'} <strong>{formatToman(p.annualToman, locale)}</strong></div>
                      <div>{isFa ? 'حداکثر شرکت‌کننده:' : 'Max users:'} {formatNumber(p.maxParticipants, locale)}</div>
                      <div>{isFa ? 'آزمایشی:' : 'Trial:'} {formatNumber(p.trialDays, locale)}d</div>
                      <div>{isFa ? 'حداکثر مدت:' : 'Duration:'} {formatNumber(p.maxDurationMinutes, locale)}m</div>
                      <div>{isFa ? 'اعتبار AI:' : 'AI Credits:'} {formatNumber(p.aiMonthlyCredits, locale)}</div>
                    </div>
                    <div className="flex flex-wrap gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() =>
                          setEditingPlan({
                            ...p,
                            introMonthlyToman: p.introMonthlyToman ?? '',
                            promoMonthlyToman: p.promoMonthlyToman ?? '',
                          })
                        }
                        className="h-9 px-3.5 rounded-[10px] vd-btn-primary font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>{isFa ? 'تغییر قیمت و سهمیه' : 'Edit Price & Quotas'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const r = await authFetch(`/api/admin/plans/${p.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ isActive: !p.isActive, isArchived: false }),
                          });
                          if (!r.ok) {
                            setError((await r.json().catch(() => ({}))).error || 'Failed');
                            return;
                          }
                          await loadModule('plans');
                          showSuccess(p.isActive ? (isFa ? 'پلن غیرفعال شد.' : 'Plan deactivated.') : (isFa ? 'پلن فعال شد.' : 'Plan activated.'));
                        }}
                        className="h-9 px-3 rounded-[10px] fv-solid-panel cursor-pointer"
                      >
                        {p.isActive ? (isFa ? 'غیرفعال' : 'Deactivate') : isFa ? 'فعال' : 'Activate'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const r = await authFetch(`/api/admin/plans/${p.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ isArchived: !p.isArchived }),
                          });
                          if (!r.ok) {
                            setError((await r.json().catch(() => ({}))).error || 'Failed');
                            return;
                          }
                          await loadModule('plans');
                          showSuccess(isFa ? 'وضعیت بایگانی پلن به‌روزرسانی شد.' : 'Archive status updated.');
                        }}
                        className="h-9 px-3 rounded-[10px] fv-solid-panel text-rose-600 cursor-pointer"
                      >
                        {p.isArchived ? (isFa ? 'خروج از بایگانی' : 'Unarchive') : (isFa ? 'بایگانی' : 'Archive')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Price Version History Timeline */}
              {Array.isArray(plansData.priceVersions) && plansData.priceVersions.length > 0 && (
                <div className="fv-glass rounded-[22px] p-5 space-y-3">
                  <h2 className="text-sm font-bold">{isFa ? 'تاریخچه نسخه‌های قیمت پلن‌ها' : 'Plan Price Version History'}</h2>
                  <div className="space-y-2 max-h-60 overflow-y-auto fv-palette-scroll text-xs">
                    {plansData.priceVersions.map((pv: any) => {
                      const matchedPlan = plansData.plans?.find((pl: any) => pl.id === pv.planId);
                      return (
                        <div key={pv.id} className="flex flex-wrap items-center justify-between gap-2 py-2 border-b border-[var(--fv-border)] font-mono-tabular">
                          <span className="font-semibold">
                            {matchedPlan ? (isFa ? matchedPlan.nameFa : matchedPlan.nameEn) : `Plan #${pv.planId}`} · v{pv.version}
                          </span>
                          <span>
                            {formatToman(pv.monthlyToman, locale)} / {formatToman(pv.annualToman, locale)}
                          </span>
                          <span className="text-[var(--fv-muted)]">{pv.createdAt ? formatDateTime(pv.createdAt, locale) : '-'}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Edit Price & Plan Modal (replaces blocked window.prompt) */}
              {editingPlan && (
                <div className="fixed inset-0 z-50 bg-[#160A1A]/65 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setPlanSaving(true);
                      setError('');
                      try {
                        const r = await authFetch(`/api/admin/plans/${editingPlan.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({
                            nameFa: editingPlan.nameFa,
                            nameEn: editingPlan.nameEn,
                            monthlyToman: Number(editingPlan.monthlyToman || 0),
                            annualToman: Number(editingPlan.annualToman || 0),
                            introMonthlyToman: editingPlan.introMonthlyToman === '' ? null : Number(editingPlan.introMonthlyToman),
                            promoMonthlyToman: editingPlan.promoMonthlyToman === '' ? null : Number(editingPlan.promoMonthlyToman),
                            trialDays: Number(editingPlan.trialDays || 0),
                            maxParticipants: Number(editingPlan.maxParticipants || 25),
                            maxDurationMinutes: Number(editingPlan.maxDurationMinutes || 120),
                            maxRooms: Number(editingPlan.maxRooms || 2),
                            maxMembers: Number(editingPlan.maxMembers || 10),
                            storageQuotaMb: Number(editingPlan.storageQuotaMb || 500),
                            aiMonthlyCredits: Number(editingPlan.aiMonthlyCredits || 0),
                            recordingAllowed: Boolean(editingPlan.recordingAllowed),
                            breakoutAllowed: Boolean(editingPlan.breakoutAllowed),
                            apiAllowed: Boolean(editingPlan.apiAllowed),
                            webhooksAllowed: Boolean(editingPlan.webhooksAllowed),
                          }),
                        });
                        const d = await r.json();
                        if (!r.ok) throw new Error(d.error || 'Failed to update plan');
                        setEditingPlan(null);
                        await loadModule('plans');
                        showSuccess(
                          isFa
                            ? 'نسخه جدید قیمت و سهمیه پلن ذخیره شد (اشتراک‌های قبلی دست‌نخورده ماندند).'
                            : 'New plan price version saved cleanly.',
                        );
                      } catch (err: unknown) {
                        setError(err instanceof Error ? err.message : 'Unable to save plan changes');
                      } finally {
                        setPlanSaving(false);
                      }
                    }}
                    className="fv-glass w-full max-w-xl rounded-[26px] p-5 sm:p-6 space-y-4 max-h-[90dvh] overflow-y-auto fv-palette-scroll my-auto"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h2 className="text-base font-bold">
                          {isFa ? `تغییر قیمت و مشخصات «${editingPlan.nameFa}»` : `Edit Price & Quotas: ${editingPlan.nameEn}`}
                        </h2>
                        <div className="text-[11px] text-[var(--fv-muted)] font-mono-tabular">
                          {editingPlan.slug} · current v{editingPlan.version}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setEditingPlan(null)}
                        className="h-9 w-9 rounded-[10px] fv-solid-panel inline-flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="space-y-1">
                        <label className="font-semibold">{isFa ? 'نام فارسی پلن' : 'Name (FA)'}</label>
                        <input
                          required
                          value={editingPlan.nameFa}
                          onChange={(e) => setEditingPlan({ ...editingPlan, nameFa: e.target.value })}
                          className="w-full h-10 px-3 rounded-[10px] vd-surface-input"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="font-semibold">{isFa ? 'نام انگلیسی پلن' : 'Name (EN)'}</label>
                        <input
                          required
                          dir="ltr"
                          value={editingPlan.nameEn}
                          onChange={(e) => setEditingPlan({ ...editingPlan, nameEn: e.target.value })}
                          className="w-full h-10 px-3 rounded-[10px] vd-surface-input"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="font-semibold text-[#935073] dark:text-[#F6DBC0]">
                          {isFa ? 'قیمت ماهانه (تومان)' : 'Monthly Price (Toman)'}
                        </label>
                        <input
                          required
                          type="number"
                          min={0}
                          dir="ltr"
                          value={editingPlan.monthlyToman}
                          onChange={(e) => setEditingPlan({ ...editingPlan, monthlyToman: e.target.value })}
                          className="w-full h-10 px-3 rounded-[10px] vd-surface-input font-mono-tabular"
                        />
                        <div className="text-[11px] text-[var(--fv-muted)] font-mono-tabular">
                          {formatToman(Number(editingPlan.monthlyToman || 0), locale)}
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="font-semibold text-[#935073] dark:text-[#F6DBC0]">
                          {isFa ? 'قیمت سالانه (تومان)' : 'Annual Price (Toman)'}
                        </label>
                        <input
                          required
                          type="number"
                          min={0}
                          dir="ltr"
                          value={editingPlan.annualToman}
                          onChange={(e) => setEditingPlan({ ...editingPlan, annualToman: e.target.value })}
                          className="w-full h-10 px-3 rounded-[10px] vd-surface-input font-mono-tabular"
                        />
                        <div className="text-[11px] text-[var(--fv-muted)] font-mono-tabular">
                          {formatToman(Number(editingPlan.annualToman || 0), locale)}
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="font-semibold">{isFa ? 'قیمت ماه اول / تشویقی (اختیاری)' : 'Promo Monthly (optional)'}</label>
                        <input
                          type="number"
                          min={0}
                          dir="ltr"
                          value={editingPlan.promoMonthlyToman}
                          onChange={(e) => setEditingPlan({ ...editingPlan, promoMonthlyToman: e.target.value })}
                          className="w-full h-10 px-3 rounded-[10px] vd-surface-input font-mono-tabular"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="font-semibold">{isFa ? 'دوره آزمایشی (روز)' : 'Trial Days'}</label>
                        <input
                          type="number"
                          min={0}
                          dir="ltr"
                          value={editingPlan.trialDays}
                          onChange={(e) => setEditingPlan({ ...editingPlan, trialDays: e.target.value })}
                          className="w-full h-10 px-3 rounded-[10px] vd-surface-input font-mono-tabular"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="font-semibold">{isFa ? 'حداکثر شرکت‌کننده در اتاق' : 'Max Participants'}</label>
                        <input
                          type="number"
                          min={2}
                          dir="ltr"
                          value={editingPlan.maxParticipants}
                          onChange={(e) => setEditingPlan({ ...editingPlan, maxParticipants: e.target.value })}
                          className="w-full h-10 px-3 rounded-[10px] vd-surface-input font-mono-tabular"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="font-semibold">{isFa ? 'سقف مدت جلسه (دقیقه)' : 'Max Duration (min)'}</label>
                        <input
                          type="number"
                          min={15}
                          dir="ltr"
                          value={editingPlan.maxDurationMinutes}
                          onChange={(e) => setEditingPlan({ ...editingPlan, maxDurationMinutes: e.target.value })}
                          className="w-full h-10 px-3 rounded-[10px] vd-surface-input font-mono-tabular"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="font-semibold">{isFa ? 'حداکثر اعضا' : 'Max Org Members'}</label>
                        <input
                          type="number"
                          min={1}
                          dir="ltr"
                          value={editingPlan.maxMembers}
                          onChange={(e) => setEditingPlan({ ...editingPlan, maxMembers: e.target.value })}
                          className="w-full h-10 px-3 rounded-[10px] vd-surface-input font-mono-tabular"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="font-semibold">{isFa ? 'اعتبار ماهانه AI' : 'AI Monthly Credits'}</label>
                        <input
                          type="number"
                          min={0}
                          dir="ltr"
                          value={editingPlan.aiMonthlyCredits}
                          onChange={(e) => setEditingPlan({ ...editingPlan, aiMonthlyCredits: e.target.value })}
                          className="w-full h-10 px-3 rounded-[10px] vd-surface-input font-mono-tabular"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-xs">
                      {[
                        { key: 'recordingAllowed', label: isFa ? 'ضبط ابری' : 'Recording' },
                        { key: 'breakoutAllowed', label: isFa ? 'اتاق گروهی' : 'Breakouts' },
                        { key: 'apiAllowed', label: isFa ? 'دسترسی API' : 'API Access' },
                        { key: 'webhooksAllowed', label: isFa ? 'وب‌هوک‌ها' : 'Webhooks' },
                      ].map((flag) => (
                        <label key={flag.key} className="flex items-center gap-2 p-2.5 rounded-[10px] fv-solid-panel cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(editingPlan[flag.key])}
                            onChange={(e) => setEditingPlan({ ...editingPlan, [flag.key]: e.target.checked })}
                          />
                          <span>{flag.label}</span>
                        </label>
                      ))}
                    </div>

                    <div className="flex gap-2 pt-2">
                      <button
                        type="submit"
                        disabled={planSaving}
                        className="flex-1 h-11 rounded-[12px] vd-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-60"
                      >
                        {planSaving ? (isFa ? 'در حال ثبت...' : 'Saving...') : isFa ? 'ثبت قیمت و ذخیره پلن' : 'Save Price Version'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingPlan(null)}
                        className="h-11 px-4 rounded-[12px] fv-solid-panel text-xs cursor-pointer"
                      >
                        {isFa ? 'انصراف' : 'Cancel'}
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {showCreatePlan && (
                <div className="fixed inset-0 z-50 bg-[#160A1A]/65 backdrop-blur-sm flex items-center justify-center p-4">
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const r = await authFetch('/api/admin/plans', {
                        method: 'POST',
                        body: JSON.stringify({
                          ...newPlanForm,
                          monthlyToman: Number(newPlanForm.monthlyToman),
                          annualToman: Number(newPlanForm.annualToman),
                          maxParticipants: Number(newPlanForm.maxParticipants),
                          trialDays: Number(newPlanForm.trialDays),
                          storageQuotaMb: Number(newPlanForm.storageQuotaMb),
                        }),
                      });
                      if (!r.ok) { setError((await r.json()).error || 'Failed'); return; }
                      setShowCreatePlan(false);
                      await loadModule('plans');
                      showSuccess(isFa ? 'پلن جدید ایجاد شد.' : 'Plan created.');
                    }}
                    className="fv-glass w-full max-w-md rounded-[24px] p-6 space-y-3"
                  >
                    <h2 className="text-base font-bold">{isFa ? 'ایجاد پلن جدید' : 'Create Plan'}</h2>
                    <input required dir="ltr" placeholder="slug (e.g. enterprise)" value={newPlanForm.slug} onChange={(e) => setNewPlanForm((f) => ({ ...f, slug: e.target.value }))} className="w-full h-10 px-3 rounded-[10px] vd-surface-input text-xs" />
                    <input required placeholder={isFa ? 'نام فارسی' : 'Name (FA)'} value={newPlanForm.nameFa} onChange={(e) => setNewPlanForm((f) => ({ ...f, nameFa: e.target.value }))} className="w-full h-10 px-3 rounded-[10px] vd-surface-input text-xs" />
                    <input placeholder="Name (EN)" value={newPlanForm.nameEn} onChange={(e) => setNewPlanForm((f) => ({ ...f, nameEn: e.target.value }))} className="w-full h-10 px-3 rounded-[10px] vd-surface-input text-xs" />
                    <div className="grid grid-cols-2 gap-2">
                      <input type="number" placeholder="Monthly Toman" value={newPlanForm.monthlyToman} onChange={(e) => setNewPlanForm((f) => ({ ...f, monthlyToman: e.target.value }))} className="h-10 px-3 rounded-[10px] vd-surface-input text-xs" />
                      <input type="number" placeholder="Annual Toman" value={newPlanForm.annualToman} onChange={(e) => setNewPlanForm((f) => ({ ...f, annualToman: e.target.value }))} className="h-10 px-3 rounded-[10px] vd-surface-input text-xs" />
                    </div>
                    <div className="flex gap-2">
                      <button type="submit" className="flex-1 h-10 rounded-[11px] vd-btn-primary text-xs font-semibold cursor-pointer">{isFa ? 'ثبت پلن' : 'Save Plan'}</button>
                      <button type="button" onClick={() => setShowCreatePlan(false)} className="h-10 px-4 rounded-[11px] fv-solid-panel text-xs cursor-pointer">{isFa ? 'انصراف' : 'Cancel'}</button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          )}

          {/* 7. PAYMENTS */}
          {activeModule === 'payments' && paymentsData && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="text-xl font-bold">{isFa ? 'پرداخت‌ها و فاکتورها' : 'Payments & Transactions'}</h1>
                <div className="flex items-center gap-2 text-xs">
                  <select value={paymentStatusFilter} onChange={(e) => setPaymentStatusFilter(e.target.value)} className="h-9 px-3 rounded-[10px] vd-surface-input">
                    <option value="">{isFa ? 'همه وضعیت‌ها' : 'All Statuses'}</option>
                    <option value="verified">verified</option>
                    <option value="pending">pending</option>
                    <option value="failed">failed</option>
                    <option value="refunded">refunded</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => void downloadCsv('/api/admin/payments/export', 'vornroom-payments.csv')}
                    className="h-9 px-3 rounded-[10px] fv-solid-panel inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>CSV</span>
                  </button>
                </div>
              </div>

              {/* Mobile Cards (< md) */}
              <div className="md:hidden space-y-3">
                {paymentsData.payments?.map((p: any) => (
                  <div key={p.id} className="fv-glass rounded-[18px] p-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold font-mono-tabular">{p.referenceCode}</span>
                      <span className="font-mono-tabular font-semibold">{p.status}</span>
                    </div>
                    <div className="text-[var(--fv-muted)]">{p.organizationName} · {p.planNameFa}</div>
                    <div className="flex items-center justify-between pt-1">
                      <span className="font-mono-tabular font-bold text-sm">{formatToman(p.amountToman, locale)}</span>
                      {p.status === 'verified' && paymentsData.refundsSupported && hasPerm(PLATFORM_PERMISSIONS.PAYMENTS_REFUND) && (
                        <button
                          type="button"
                          onClick={async () => {
                            await authFetch(`/api/admin/payments/${p.id}/refund`, { method: 'POST', body: JSON.stringify({}) });
                            await loadModule('payments');
                          }}
                          className="px-2.5 py-1.5 rounded-[8px] bg-rose-600 text-white cursor-pointer"
                        >
                          {isFa ? 'ثبت بازپرداخت' : 'Refund'}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden md:block fv-glass rounded-[20px] overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[var(--fv-border)] text-[var(--fv-muted)]">
                      <th className="p-3 text-start">{isFa ? 'کد مرجع / فاکتور' : 'Ref / Invoice'}</th>
                      <th className="p-3 text-start">{isFa ? 'سازمان' : 'Organization'}</th>
                      <th className="p-3 text-start">{isFa ? 'مبلغ' : 'Amount'}</th>
                      <th className="p-3 text-start">{isFa ? 'وضعیت' : 'Status'}</th>
                      <th className="p-3 text-end">{isFa ? 'عملیات' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paymentsData.payments?.map((p: any) => (
                      <tr key={p.id} className="border-b border-[var(--fv-border)]">
                        <td className="p-3 font-mono-tabular">
                          <div>{p.referenceCode}</div>
                          <div className="text-[11px] text-[var(--fv-muted)]">{p.invoiceNumber || '-'}</div>
                        </td>
                        <td className="p-3">{p.organizationName} · {p.planNameFa}</td>
                        <td className="p-3 font-mono-tabular">{formatToman(p.amountToman, locale)}</td>
                        <td className="p-3 font-mono-tabular">{p.status}</td>
                        <td className="p-3 text-end">
                          {p.status === 'verified' && paymentsData.refundsSupported && hasPerm(PLATFORM_PERMISSIONS.PAYMENTS_REFUND) && (
                            <button
                              type="button"
                              onClick={async () => {
                                await authFetch(`/api/admin/payments/${p.id}/refund`, { method: 'POST', body: JSON.stringify({}) });
                                await loadModule('payments');
                              }}
                              className="px-2.5 py-1 rounded-[8px] bg-rose-600 text-white cursor-pointer"
                            >
                              {isFa ? 'ثبت بازپرداخت' : 'Refund'}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {(!paymentsData.payments || paymentsData.payments.length === 0) && (
                      <tr><td colSpan={5} className="p-6 text-center text-[var(--fv-muted)]">{isFa ? 'تراکنشی یافت نشد.' : 'No transactions found.'}</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 8. COUPONS */}
          {activeModule === 'coupons' && couponsData && (
            <div className="space-y-5">
              <h1 className="text-xl font-bold">{isFa ? 'کدهای تخفیف پلتفرم' : 'Platform Coupons & Discounts'}</h1>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const r = await authFetch('/api/admin/coupons', {
                    method: 'POST',
                    body: JSON.stringify({
                      ...newCouponForm,
                      discountValue: Number(newCouponForm.discountValue),
                      maxRedemptions: Number(newCouponForm.maxRedemptions),
                    }),
                  });
                  if (!r.ok) { setError((await r.json()).error || 'Failed'); return; }
                  setNewCouponForm({ code: '', discountType: 'percent', discountValue: '20', maxRedemptions: '100', description: '' });
                  await loadModule('coupons');
                }}
                className="fv-glass rounded-[20px] p-4 grid grid-cols-1 sm:grid-cols-5 gap-2.5 text-xs"
              >
                <input required dir="ltr" placeholder="CODE20" value={newCouponForm.code} onChange={(e) => setNewCouponForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))} className="h-9 px-3 rounded-[10px] vd-surface-input font-mono-tabular" />
                <select value={newCouponForm.discountType} onChange={(e) => setNewCouponForm((f) => ({ ...f, discountType: e.target.value }))} className="h-9 px-3 rounded-[10px] vd-surface-input">
                  <option value="percent">{isFa ? 'درصدی (%)' : 'Percent (%)'}</option>
                  <option value="fixed">{isFa ? 'مبلغ ثابت (تومان)' : 'Fixed Toman'}</option>
                </select>
                <input required type="number" placeholder="Value" value={newCouponForm.discountValue} onChange={(e) => setNewCouponForm((f) => ({ ...f, discountValue: e.target.value }))} className="h-9 px-3 rounded-[10px] vd-surface-input" />
                <input required type="number" placeholder="Max uses" value={newCouponForm.maxRedemptions} onChange={(e) => setNewCouponForm((f) => ({ ...f, maxRedemptions: e.target.value }))} className="h-9 px-3 rounded-[10px] vd-surface-input" />
                <button type="submit" className="h-9 rounded-[10px] vd-btn-primary font-semibold cursor-pointer">{isFa ? 'ایجاد کد' : 'Create Coupon'}</button>
              </form>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {couponsData.coupons?.map((c: any) => (
                  <div key={c.id} className="fv-glass rounded-[16px] p-4 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-bold font-mono-tabular">{c.code} · {c.discountType === 'percent' ? `${c.discountValue}%` : formatToman(c.discountValue, locale)}</div>
                      <div className="text-[var(--fv-muted)] font-mono-tabular">{c.usedCount} / {c.maxUses} used</div>
                    </div>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          await authFetch(`/api/admin/coupons/${c.id}`, { method: 'PATCH', body: JSON.stringify({ active: !c.active }) });
                          await loadModule('coupons');
                        }}
                        className="px-2.5 py-1 rounded-[8px] fv-solid-panel cursor-pointer"
                      >
                        {c.active ? 'Disable' : 'Enable'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await authFetch(`/api/admin/coupons/${c.id}`, { method: 'DELETE' });
                          await loadModule('coupons');
                        }}
                        className="p-1.5 rounded-[8px] fv-solid-panel text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 9. LIVE EVENTS */}
          {activeModule === 'events' && eventsData && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h1 className="text-xl font-bold">{isFa ? 'رویدادهای زنده و جلسات پلتفرم' : 'Live Classrooms, Webinars & Meetings'}</h1>
                <span className="text-xs font-mono-tabular text-[var(--fv-muted)]">
                  {isFa ? `اتصالات فعال وب‌سوکت: ${eventsData.totalOnlineSockets}` : `Live WebSockets: ${eventsData.totalOnlineSockets}`}
                </span>
              </div>
              {/* Mobile Cards (< md) */}
              <div className="md:hidden space-y-3">
                {eventsData.events?.map((ev: any) => (
                  <div key={ev.id} className="fv-glass rounded-[18px] p-4 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-sm">{ev.title}</div>
                        <div className="text-[11px] text-[var(--fv-muted)]">{ev.organizationName} · {ev.hostDisplayName}</div>
                      </div>
                      <span className="font-mono-tabular font-semibold">{ev.status}</span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-mono-tabular text-[var(--fv-muted)]">
                      <span>{ev.template}</span>
                      <span>{ev.liveParticipants} / {ev.maxParticipants} WS</span>
                    </div>
                    {ev.status === 'active' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await authFetch(`/api/admin/events/${ev.id}/terminate`, { method: 'POST', body: JSON.stringify({}) });
                          await loadModule('events');
                        }}
                        className="w-full h-9 rounded-[9px] bg-rose-600 text-white font-semibold cursor-pointer"
                      >
                        {isFa ? 'توقف اضطراری' : 'Terminate'}
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* Desktop Table (>= md) */}
              <div className="hidden md:block fv-glass rounded-[20px] overflow-x-auto fv-palette-scroll">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[var(--fv-border)] text-[var(--fv-muted)]">
                      <th className="p-3 text-start">{isFa ? 'عنوان' : 'Title'}</th>
                      <th className="p-3 text-start">{isFa ? 'سازمان / میزبان' : 'Org / Host'}</th>
                      <th className="p-3 text-start">{isFa ? 'نوع / وضعیت' : 'Template / Status'}</th>
                      <th className="p-3 text-start">{isFa ? 'آنلاین' : 'Live WS'}</th>
                      <th className="p-3 text-end">{isFa ? 'کنترل' : 'Action'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {eventsData.events?.map((ev: any) => (
                      <tr key={ev.id} className="border-b border-[var(--fv-border)]">
                        <td className="p-3 font-semibold">{ev.title}</td>
                        <td className="p-3">{ev.organizationName} · {ev.hostDisplayName}</td>
                        <td className="p-3 font-mono-tabular">{ev.template} · {ev.status}</td>
                        <td className="p-3 font-mono-tabular">{ev.liveParticipants} / {ev.maxParticipants}</td>
                        <td className="p-3 text-end">
                          {ev.status === 'active' && (
                            <button
                              type="button"
                              onClick={async () => {
                                await authFetch(`/api/admin/events/${ev.id}/terminate`, { method: 'POST', body: JSON.stringify({}) });
                                await loadModule('events');
                              }}
                              className="px-2.5 py-1 rounded-[8px] bg-rose-600 text-white cursor-pointer"
                            >
                              {isFa ? 'توقف اضطراری' : 'Terminate'}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 10. ANALYTICS */}
          {activeModule === 'analytics' && analyticsData && (
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <h1 className="text-xl font-bold">{isFa ? 'تحلیل رشد و تعامل پلتفرم' : 'Platform Analytics'}</h1>
                <select value={analyticsDays} onChange={(e) => setAnalyticsDays(Number(e.target.value))} className="h-9 px-3 rounded-[10px] vd-surface-input text-xs">
                  <option value={7}>{isFa ? '۷ روز اخیر' : 'Last 7 days'}</option>
                  <option value={30}>{isFa ? '۳۰ روز اخیر' : 'Last 30 days'}</option>
                  <option value={90}>{isFa ? '۹۰ روز اخیر' : 'Last 90 days'}</option>
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                {[
                  { label: 'DAU', val: analyticsData.engagement.dau },
                  { label: 'WAU', val: analyticsData.engagement.wau },
                  { label: 'MAU', val: analyticsData.engagement.mau },
                  { label: isFa ? 'نرخ تبدیل پولی' : 'Conversion', val: `${analyticsData.engagement.conversionRatePercent}%` },
                  { label: isFa ? 'نرخ ریزش' : 'Churn Rate', val: `${analyticsData.engagement.churnRatePercent}%` },
                ].map((c) => (
                  <div key={c.label} className="fv-glass rounded-[18px] p-4">
                    <div className="text-xs text-[var(--fv-muted)]">{c.label}</div>
                    <div className="text-xl font-bold font-mono-tabular mt-1">{c.val}</div>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="fv-glass rounded-[20px] p-5 space-y-2 text-xs">
                  <h3 className="font-bold text-sm">{isFa ? 'توزیع نوع جلسات' : 'Session Template Breakdown'}</h3>
                  {analyticsData.templateBreakdown?.map((t: any) => (
                    <div key={t.template} className="flex justify-between py-1.5 border-b border-[var(--fv-border)] font-mono-tabular">
                      <span>{t.template}</span>
                      <span>{t.count}</span>
                    </div>
                  ))}
                </div>
                <div className="fv-glass rounded-[20px] p-5 space-y-2 text-xs">
                  <h3 className="font-bold text-sm">{isFa ? 'توزیع اشتراک پلن‌ها' : 'Plan Distribution'}</h3>
                  {analyticsData.planDistribution?.map((p: any) => (
                    <div key={p.slug} className="flex justify-between py-1.5 border-b border-[var(--fv-border)] font-mono-tabular">
                      <span>{isFa ? p.nameFa : p.nameEn}</span>
                      <span>{p.activeSubscriptions}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 11. ANNOUNCEMENTS */}
          {activeModule === 'announcements' && (
            <div className="space-y-5">
              <h1 className="text-xl font-bold">{isFa ? 'اطلاعیه‌ها و اعلان‌های سراسری' : 'Platform Announcements'}</h1>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const r = await authFetch('/api/admin/announcements', { method: 'POST', body: JSON.stringify(newAnnouncement) });
                  if (!r.ok) { setError((await r.json()).error || 'Failed'); return; }
                  setNewAnnouncement({ title: '', message: '', severity: 'info', targetAudience: 'all' });
                  await loadModule('announcements');
                  showSuccess(isFa ? 'اطلاعیه منتشر شد.' : 'Announcement published.');
                }}
                className="fv-glass rounded-[20px] p-5 space-y-3 text-xs"
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input required placeholder={isFa ? 'عنوان اطلاعیه' : 'Title'} value={newAnnouncement.title} onChange={(e) => setNewAnnouncement((a) => ({ ...a, title: e.target.value }))} className="h-10 px-3 rounded-[10px] vd-surface-input" />
                  <select value={newAnnouncement.severity} onChange={(e) => setNewAnnouncement((a) => ({ ...a, severity: e.target.value }))} className="h-10 px-3 rounded-[10px] vd-surface-input">
                    <option value="info">info</option>
                    <option value="success">success</option>
                    <option value="warning">warning</option>
                    <option value="critical">critical</option>
                  </select>
                  <select value={newAnnouncement.targetAudience} onChange={(e) => setNewAnnouncement((a) => ({ ...a, targetAudience: e.target.value }))} className="h-10 px-3 rounded-[10px] vd-surface-input">
                    <option value="all">{isFa ? 'همه کاربران' : 'All users'}</option>
                    <option value="organizations">{isFa ? 'سازمان‌ها' : 'Organizations'}</option>
                    <option value="admins">{isFa ? 'مدیران پلتفرم' : 'Admins only'}</option>
                  </select>
                </div>
                <textarea required placeholder={isFa ? 'متن اطلاعیه...' : 'Announcement message...'} value={newAnnouncement.message} onChange={(e) => setNewAnnouncement((a) => ({ ...a, message: e.target.value }))} className="w-full h-20 p-3 rounded-[10px] vd-surface-input" />
                <button type="submit" className="h-9 px-4 rounded-[10px] vd-btn-primary font-semibold cursor-pointer">{isFa ? 'انتشار اطلاعیه' : 'Publish'}</button>
              </form>

              <div className="space-y-2.5">
                {announcementsList.map((a) => (
                  <div key={a.id} className="fv-glass rounded-[16px] p-4 flex items-start justify-between gap-3 text-xs">
                    <div>
                      <div className="font-bold">
                        {isFa ? a.titleFa : a.titleEn || a.titleFa}{' '}
                        <span className="font-mono-tabular text-[var(--fv-muted)]">({a.audience} · {a.status})</span>
                      </div>
                      <p className="text-[var(--fv-muted)] mt-1">{isFa ? a.bodyFa : a.bodyEn || a.bodyFa}</p>
                    </div>
                    <div className="flex gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          await authFetch(`/api/admin/announcements/${a.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ status: a.status === 'published' ? 'archived' : 'published' }),
                          });
                          await loadModule('announcements');
                        }}
                        className="px-2.5 py-1 rounded-[8px] fv-solid-panel cursor-pointer"
                      >
                        {a.status === 'published' ? 'Archive' : 'Publish'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await authFetch(`/api/admin/announcements/${a.id}`, { method: 'DELETE' });
                          await loadModule('announcements');
                        }}
                        className="p-1.5 rounded-[8px] fv-solid-panel text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 12. SUPPORT & INCIDENTS */}
          {activeModule === 'support' && supportData && (
            <div className="space-y-5">
              <h1 className="text-xl font-bold">{isFa ? 'تیکت‌های پشتیبانی و رخدادها' : 'Support & Incident Management'}</h1>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await authFetch('/api/admin/support', { method: 'POST', body: JSON.stringify(newTicketForm) });
                  setNewTicketForm({ subject: '', description: '', category: 'incident', priority: 'medium' });
                  await loadModule('support');
                }}
                className="fv-glass rounded-[20px] p-4 space-y-2.5 text-xs"
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input required placeholder={isFa ? 'موضوع رخداد / تیکت' : 'Subject'} value={newTicketForm.subject} onChange={(e) => setNewTicketForm((f) => ({ ...f, subject: e.target.value }))} className="h-9 px-3 rounded-[10px] vd-surface-input" />
                  <select value={newTicketForm.category} onChange={(e) => setNewTicketForm((f) => ({ ...f, category: e.target.value }))} className="h-9 px-3 rounded-[10px] vd-surface-input">
                    <option value="incident">incident</option>
                    <option value="billing">billing</option>
                    <option value="abuse">abuse</option>
                    <option value="general">general</option>
                  </select>
                  <select value={newTicketForm.priority} onChange={(e) => setNewTicketForm((f) => ({ ...f, priority: e.target.value }))} className="h-9 px-3 rounded-[10px] vd-surface-input">
                    <option value="low">low</option>
                    <option value="medium">medium</option>
                    <option value="high">high</option>
                    <option value="critical">critical</option>
                  </select>
                </div>
                <textarea required placeholder={isFa ? 'شرح...' : 'Description...'} value={newTicketForm.description} onChange={(e) => setNewTicketForm((f) => ({ ...f, description: e.target.value }))} className="w-full h-16 p-2.5 rounded-[10px] vd-surface-input" />
                <button type="submit" className="h-9 px-4 rounded-[10px] vd-btn-primary font-semibold cursor-pointer">{isFa ? 'ثبت رکورد' : 'Create Ticket'}</button>
              </form>

              <div className="space-y-2.5">
                {supportData.tickets?.map((tk: any) => (
                  <div key={tk.id} className="fv-glass rounded-[16px] p-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold">{tk.subject} <span className="font-mono-tabular text-[var(--fv-muted)]">({tk.category} · {tk.priority})</span></span>
                      <select
                        value={tk.status}
                        onChange={async (e) => {
                          await authFetch(`/api/admin/support/${tk.id}`, { method: 'PATCH', body: JSON.stringify({ status: e.target.value }) });
                          await loadModule('support');
                        }}
                        className="h-8 px-2 rounded-[8px] vd-surface-input"
                      >
                        <option value="open">open</option>
                        <option value="in_progress">in_progress</option>
                        <option value="resolved">resolved</option>
                        <option value="closed">closed</option>
                      </select>
                    </div>
                    <p className="text-[var(--fv-muted)]">{tk.description}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 13. AUDIT LOGS */}
          {activeModule === 'audit' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h1 className="text-xl font-bold">{isFa ? 'گزارش‌های ممیزی تغییرناپذیر' : 'Immutable Audit Logs'}</h1>
                <button
                  type="button"
                  onClick={() => void downloadCsv('/api/admin/audit-logs/export', 'vornroom-audit-logs.csv')}
                  className="h-9 px-3 rounded-[10px] fv-solid-panel text-xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>CSV</span>
                </button>
              </div>
              <div className="md:hidden space-y-2.5">
                {auditLogs.map((ev) => (
                  <div key={ev.id} className="fv-glass rounded-[16px] p-3.5 space-y-1 text-xs">
                    <div className="font-mono-tabular font-bold">{ev.action}</div>
                    <div className="text-[var(--fv-muted)]">{ev.actorEmail || '-'} · {ev.targetType}:{ev.targetId || '-'}</div>
                    <div className="text-[11px] font-mono-tabular text-[var(--fv-muted)]">{formatDateTime(ev.createdAt, locale)}</div>
                  </div>
                ))}
              </div>
              <div className="hidden md:block fv-glass rounded-[20px] overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[var(--fv-border)] text-[var(--fv-muted)]">
                      <th className="p-3 text-start">{isFa ? 'عملیات' : 'Action'}</th>
                      <th className="p-3 text-start">{isFa ? 'عامل' : 'Actor'}</th>
                      <th className="p-3 text-start">{isFa ? 'هدف' : 'Target'}</th>
                      <th className="p-3 text-end">{isFa ? 'زمان' : 'Time'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditLogs.map((ev) => (
                      <tr key={ev.id} className="border-b border-[var(--fv-border)]">
                        <td className="p-3 font-mono-tabular font-semibold">{ev.action}</td>
                        <td className="p-3">{ev.actorEmail || '-'}</td>
                        <td className="p-3 font-mono-tabular">{ev.targetType}:{ev.targetId || '-'}</td>
                        <td className="p-3 text-end font-mono-tabular text-[var(--fv-muted)]">{formatDateTime(ev.createdAt, locale)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 14. SECURITY & SESSIONS */}
          {activeModule === 'security' && securityData && (
            <div className="space-y-5">
              <h1 className="text-xl font-bold">{isFa ? 'امنیت و نشست‌های فعال' : 'Security & Active Sessions'}</h1>
              {securityData.lockedAccounts?.length > 0 && (
                <div className="fv-glass rounded-[20px] p-5 space-y-2.5 border border-amber-400/40">
                  <h2 className="text-sm font-bold text-amber-600">{isFa ? 'حساب‌های موقتاً قفل‌شده' : 'Locked Accounts'}</h2>
                  {securityData.lockedAccounts.map((u: any) => (
                    <div key={u.id} className="flex items-center justify-between text-xs py-1.5 border-b border-[var(--fv-border)]">
                      <span>{u.displayName} (@{u.username}) · {u.failedLoginAttempts} failed attempts</span>
                      <button
                        type="button"
                        onClick={async () => {
                          await authFetch(`/api/admin/security/users/${u.id}/unlock`, { method: 'POST' });
                          await loadModule('security');
                        }}
                        className="px-2.5 py-1 rounded-[8px] vd-btn-primary inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Unlock className="w-3 h-3" />
                        <span>{isFa ? 'رفع قفل' : 'Unlock'}</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="fv-glass rounded-[20px] p-5 space-y-3">
                <h2 className="text-sm font-bold">{isFa ? 'نشست‌های فعال پلتفرم' : 'Active Sessions'}</h2>
                <div className="space-y-2 max-h-72 overflow-y-auto text-xs">
                  {securityData.activeSessions?.map((s: any) => (
                    <div key={s.id} className="flex items-center justify-between gap-2 py-2 border-b border-[var(--fv-border)]">
                      <div className="min-w-0">
                        <div className="font-semibold">@{s.username} ({s.platformRole}) {s.isGuest ? '[GUEST]' : ''}</div>
                        <div className="text-[11px] text-[var(--fv-muted)] font-mono-tabular truncate">{s.ipAddress} · {s.userAgent}</div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await authFetch(`/api/admin/security/sessions/${s.id}/revoke`, { method: 'POST' });
                          await loadModule('security');
                        }}
                        className="px-2.5 py-1 rounded-[8px] bg-rose-600 text-white shrink-0 cursor-pointer"
                      >
                        {isFa ? 'لغو نشست' : 'Revoke'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="fv-glass rounded-[20px] p-5 space-y-2">
                <h2 className="text-sm font-bold">{isFa ? 'گزارش رخدادهای امنیتی' : 'Security Events Stream'}</h2>
                <div className="max-h-72 overflow-y-auto space-y-1.5 text-xs">
                  {securityData.securityEvents?.map((ev: any) => (
                    <div key={ev.id} className="flex items-center justify-between py-1.5 border-b border-[var(--fv-border)]">
                      <span className="font-mono-tabular font-semibold">{ev.eventType} ({ev.severity})</span>
                      <span className="text-[var(--fv-muted)] font-mono-tabular">{ev.username || '-'} · {ev.ipAddress} · {formatDateTime(ev.createdAt, locale)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 15. PLATFORM SETTINGS */}
          {activeModule === 'settings' && platformSettingsState && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const r = await authFetch('/api/admin/settings', {
                  method: 'PATCH',
                  body: JSON.stringify(platformSettingsState),
                });
                const d = await r.json();
                if (!r.ok) { setError(d.error || 'Failed'); return; }
                setPlatformSettingsState(d.settings);
                await refreshBootstrapStatus();
                showSuccess(isFa ? 'تنظیمات سراسری پلتفرم ذخیره و اعمال شد.' : 'Platform settings saved.');
              }}
              className="space-y-5"
            >
              <div className="flex items-center justify-between">
                <h1 className="text-xl font-bold">{isFa ? 'تنظیمات و پرچم‌های سراسری پلتفرم' : 'Platform Settings & Feature Flags'}</h1>
                <button type="submit" className="h-10 px-5 rounded-[12px] vd-btn-primary text-xs font-semibold cursor-pointer">
                  {isFa ? 'ذخیره تنظیمات' : 'Save Settings'}
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                <div className="fv-glass rounded-[20px] p-5 space-y-3">
                  <h2 className="font-bold text-sm">{isFa ? 'سیاست‌های ثبت‌نام و امنیت' : 'Registration & Auth Policy'}</h2>
                  <label className="flex items-center justify-between">
                    <span>{isFa ? 'امکان ثبت‌نام عمومی' : 'Allow public registration'}</span>
                    <input type="checkbox" checked={platformSettingsState.registration.allowRegistration} onChange={(e) => setPlatformSettingsState({ ...platformSettingsState, registration: { ...platformSettingsState.registration, allowRegistration: e.target.checked } })} />
                  </label>
                  <label className="flex items-center justify-between">
                    <span>{isFa ? 'امکان ورود مهمان (Guest Mode)' : 'Allow Guest Mode'}</span>
                    <input type="checkbox" checked={platformSettingsState.registration.allowGuestMode} onChange={(e) => setPlatformSettingsState({ ...platformSettingsState, registration: { ...platformSettingsState.registration, allowGuestMode: e.target.checked } })} />
                  </label>
                  <label className="flex items-center justify-between">
                    <span>{isFa ? 'نمایش گزینه اختیاری Google OAuth' : 'Allow optional Google OAuth'}</span>
                    <input type="checkbox" checked={platformSettingsState.registration.allowOptionalGoogleOAuth} onChange={(e) => setPlatformSettingsState({ ...platformSettingsState, registration: { ...platformSettingsState.registration, allowOptionalGoogleOAuth: e.target.checked } })} />
                  </label>
                  <div className="grid grid-cols-2 gap-2 pt-2">
                    <div>
                      <label className="text-[11px] text-[var(--fv-muted)]">{isFa ? 'حداقل طول رمز عبور' : 'Min Password Length'}</label>
                      <input type="number" value={platformSettingsState.registration.minPasswordLength} onChange={(e) => setPlatformSettingsState({ ...platformSettingsState, registration: { ...platformSettingsState.registration, minPasswordLength: Number(e.target.value) } })} className="w-full h-9 px-3 rounded-[9px] vd-surface-input" />
                    </div>
                    <div>
                      <label className="text-[11px] text-[var(--fv-muted)]">{isFa ? 'آستانه قفل ورود ناموفق' : 'Max Failed Logins'}</label>
                      <input type="number" value={platformSettingsState.registration.maxFailedLogins} onChange={(e) => setPlatformSettingsState({ ...platformSettingsState, registration: { ...platformSettingsState.registration, maxFailedLogins: Number(e.target.value) } })} className="w-full h-9 px-3 rounded-[9px] vd-surface-input" />
                    </div>
                  </div>
                </div>

                <div className="fv-glass rounded-[20px] p-5 space-y-2.5">
                  <h2 className="font-bold text-sm">{isFa ? 'پرچم‌های قابلیت (Feature Flags)' : 'Global Feature Flags'}</h2>
                  {(Object.keys(platformSettingsState.featureFlags) as (keyof PlatformSettingsRecord['featureFlags'])[]).map((flag) => (
                    <label key={flag} className="flex items-center justify-between py-1 border-b border-[var(--fv-border)]">
                      <span className="font-mono-tabular">{flag}</span>
                      <input
                        type="checkbox"
                        checked={platformSettingsState.featureFlags[flag]}
                        onChange={(e) =>
                          setPlatformSettingsState({
                            ...platformSettingsState,
                            featureFlags: { ...platformSettingsState.featureFlags, [flag]: e.target.checked },
                          })
                        }
                      />
                    </label>
                  ))}
                </div>
              </div>
            </form>
          )}

          {/* 16. SYSTEM HEALTH */}
          {activeModule === 'health' && healthData && (
            <div className="space-y-5">
              <h1 className="text-xl font-bold">{isFa ? 'سلامت سیستم و تله‌متری زیرساخت' : 'System Health & Infrastructure'}</h1>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="fv-glass rounded-[18px] p-4">
                  <div className="text-xs text-[var(--fv-muted)]">{isFa ? 'پایگاه داده' : 'Database'}</div>
                  <div className="text-lg font-bold font-mono-tabular mt-1">{healthData.database.connected ? 'CONNECTED' : 'ERROR'}</div>
                  <div className="text-[11px] text-[var(--fv-muted)] font-mono-tabular">{healthData.database.mode} · {healthData.database.latencyMs}ms</div>
                </div>
                <div className="fv-glass rounded-[18px] p-4">
                  <div className="text-xs text-[var(--fv-muted)]">{isFa ? 'وب‌سوکت زنده' : 'WebSocket Gateway'}</div>
                  <div className="text-lg font-bold font-mono-tabular mt-1">{healthData.websocket.activeRooms} rooms</div>
                  <div className="text-[11px] text-[var(--fv-muted)] font-mono-tabular">{healthData.websocket.totalConnections} active sockets</div>
                </div>
                <div className="fv-glass rounded-[18px] p-4">
                  <div className="text-xs text-[var(--fv-muted)]">{isFa ? 'کارایی API' : 'API Telemetry'}</div>
                  <div className="text-lg font-bold font-mono-tabular mt-1">{healthData.api.avgLatencyMs}ms avg</div>
                  <div className="text-[11px] text-[var(--fv-muted)] font-mono-tabular">{healthData.api.totalApiRequests} reqs · {healthData.api.errorRatePercent}% err</div>
                </div>
                <div className="fv-glass rounded-[18px] p-4">
                  <div className="text-xs text-[var(--fv-muted)]">{isFa ? 'حافظه و زمان اجرا' : 'Runtime & Memory'}</div>
                  <div className="text-lg font-bold font-mono-tabular mt-1">{healthData.memory.heapUsedMb} MB heap</div>
                  <div className="text-[11px] text-[var(--fv-muted)] font-mono-tabular">{healthData.nodeVersion} · uptime {healthData.uptimeSeconds}s</div>
                </div>
              </div>

              <div className="fv-glass rounded-[20px] p-5 space-y-2 text-xs">
                <h2 className="font-bold text-sm">{isFa ? 'وضعیت سرویس‌های جانبی و زیرساختی' : 'External Infrastructure Availability'}</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono-tabular">
                  <div>Local Disk Storage: {formatBytes(healthData.storage.localDiskBytes)}</div>
                  <div>Email Provider Queue: {healthData.unavailableMetrics.emailSmtpQueue ? 'Unavailable (EMAIL_PROVIDER_API_KEY not set)' : 'Configured'}</div>
                  <div>SMS Provider Queue: {healthData.unavailableMetrics.smsGatewayQueue ? 'Unavailable (SMS_PROVIDER_API_KEY not set)' : 'Configured'}</div>
                  <div>External Object Storage: Unavailable (Using local disk storage)</div>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      <AccountSettingsModal open={accountOpen} onClose={() => setAccountOpen(false)} />
    </div>
  );
};
