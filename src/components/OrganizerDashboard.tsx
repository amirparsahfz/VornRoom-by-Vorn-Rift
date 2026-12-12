import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Building2,
  CreditCard,
  KeyRound,
  Plus,
  Shield,
  Sparkles,
  Upload,
  Users,
  Video,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/authClient.ts';
import { CAPABILITIES } from '../shared/capabilities.ts';
import { COPY } from '../shared/i18n.ts';
import type { PlanRecord, SessionRecord } from '../shared/types.ts';
import { WorkspaceShell } from './layout/WorkspaceShell.tsx';
import type { NavGroup } from './navigation/SidebarNav.tsx';
import { AlertBanner, Avatar, Button, ConfirmDialog, FormField, Input, Modal, Select, Skeleton } from './ui/index.ts';
import { SessionsTab } from './dashboard/SessionsTab.tsx';
import { CreateSessionModal } from './dashboard/CreateSessionModal.tsx';
import { InvitesModal } from './dashboard/InvitesModal.tsx';
import type { TicketingData } from './dashboard/TicketingDrawer.tsx';

const MembersTab = lazy(() => import('./dashboard/MembersTab.tsx').then((m) => ({ default: m.MembersTab })));
const RolesTab = lazy(() => import('./dashboard/RolesTab.tsx').then((m) => ({ default: m.RolesTab })));
const AttendanceTab = lazy(() => import('./dashboard/AttendanceTab.tsx').then((m) => ({ default: m.AttendanceTab })));
const RecordingsTab = lazy(() => import('./dashboard/RecordingsTab.tsx').then((m) => ({ default: m.RecordingsTab })));
const BillingTab = lazy(() => import('./dashboard/BillingTab.tsx').then((m) => ({ default: m.BillingTab })));
const DevelopersTab = lazy(() => import('./dashboard/DevelopersTab.tsx').then((m) => ({ default: m.DevelopersTab })));
const TenantControlsTab = lazy(() => import('./dashboard/TenantControlsTab.tsx').then((m) => ({ default: m.TenantControlsTab })));
const TicketingDrawer = lazy(() => import('./dashboard/TicketingDrawer.tsx').then((m) => ({ default: m.TicketingDrawer })));
const AccountSettingsModal = lazy(() =>
  import('./AccountSettingsModal.tsx').then((m) => ({ default: m.AccountSettingsModal })),
);

type DashTab =
  | 'sessions'
  | 'members'
  | 'roles'
  | 'attendance'
  | 'recordings'
  | 'billing'
  | 'developers'
  | 'admin';

const VALID_TABS: DashTab[] = [
  'sessions',
  'members',
  'roles',
  'attendance',
  'recordings',
  'billing',
  'developers',
  'admin',
];

function getTabFromUrl(): DashTab {
  try {
    const t = new URLSearchParams(window.location.search).get('tab');
    if (t && (VALID_TABS as string[]).includes(t)) return t as DashTab;
  } catch {
    /* ignore */
  }
  return 'sessions';
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export const OrganizerDashboard: React.FC = () => {
  const {
    locale,
    profile,
    organizations,
    activeOrg,
    setActiveOrgId,
    refreshMe,
    navigate,
    platformConfig,
  } = useApp();
  const isFa = locale === 'fa';
  const t = COPY[locale];

  const [tab, setTabState] = useState<DashTab>(getTabFromUrl);
  const [accountOpen, setAccountOpen] = useState(false);

  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [members, setMembers] = useState<any[]>([]);
  const [roles, setRoles] = useState<any[]>([]);
  const [attendanceOverview, setAttendanceOverview] = useState<any[]>([]);
  const [recordings, setRecordings] = useState<any[]>([]);
  const [aiArtifacts, setAiArtifacts] = useState<any[]>([]);
  const [aiSearchQuery, setAiSearchQuery] = useState('');
  const aiSearchRef = useRef('');
  aiSearchRef.current = aiSearchQuery;

  const [billingData, setBillingData] = useState<{
    currentPlan: PlanRecord | null;
    plans: PlanRecord[];
    payments: any[];
  }>({ currentPlan: null, plans: [], payments: [] });
  const [billingPeriod, setBillingPeriod] = useState<'monthly' | 'annual'>('monthly');

  const [apiData, setApiData] = useState<{ apiKeys: any[]; webhooks: any[]; deliveries: any[] }>({
    apiKeys: [],
    webhooks: [],
    deliveries: [],
  });
  const [auditEvents, setAuditEvents] = useState<any[]>([]);
  const [adminData, setAdminData] = useState<any>(null);

  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Modals / Drawers
  const [showCreateSession, setShowCreateSession] = useState(false);
  const [closeTargetId, setCloseTargetId] = useState<string | null>(null);
  const [closingSession, setClosingSession] = useState(false);

  const [inviteSessionId, setInviteSessionId] = useState<string | null>(null);
  const [sessionInvites, setSessionInvites] = useState<any[]>([]);

  const [ticketingSessionId, setTicketingSessionId] = useState<string | null>(null);
  const [ticketingLoading, setTicketingLoading] = useState(false);
  const [ticketingData, setTicketingData] = useState<TicketingData | null>(null);

  const [newOrgModal, setNewOrgModal] = useState(false);
  const [newOrgName, setNewOrgName] = useState('');

  const [checklist, setChecklist] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem('fv_checklist') || '{}');
    } catch {
      return {};
    }
  });

  const markChecklist = useCallback((key: string) => {
    setChecklist((prev) => {
      const next = { ...prev, [key]: true };
      try {
        localStorage.setItem('fv_checklist', JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  const flashNotice = useCallback((msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice((curr) => (curr === msg ? null : curr)), 3500);
  }, []);

  const setTab = useCallback((nextTab: DashTab) => {
    setTabState(nextTab);
    try {
      const url = new URL(window.location.href);
      if (nextTab === 'sessions') url.searchParams.delete('tab');
      else url.searchParams.set('tab', nextTab);
      window.history.pushState({}, '', `${url.pathname}${url.search}`);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const onPopState = () => setTabState(getTabFromUrl());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const hasCap = useCallback(
    (cap: string) => Boolean(activeOrg?.capabilities.includes(cap as any)),
    [activeOrg?.capabilities],
  );

  const isFaRef = useRef(isFa);
  isFaRef.current = isFa;
  const loadSeqRef = useRef(0);

  const loadTabData = useCallback(async () => {
    if (!activeOrg) return;
    const seq = ++loadSeqRef.current;
    const isStale = () => seq !== loadSeqRef.current;
    setErrorMsg(null);
    try {
      if (tab === 'sessions') {
        const r = await authFetch(`/api/orgs/${activeOrg.id}/sessions`);
        const d = await r.json();
        if (isStale()) return;
        setSessions(d.sessions || []);
      } else if (tab === 'members') {
        const [mRes, rRes] = await Promise.all([
          authFetch(`/api/orgs/${activeOrg.id}/members`),
          authFetch(`/api/orgs/${activeOrg.id}/roles`),
        ]);
        const mData = await mRes.json();
        const rData = await rRes.json();
        if (isStale()) return;
        setMembers(mData.members || []);
        setRoles(rData.roles || []);
      } else if (tab === 'roles') {
        const rRes = await authFetch(`/api/orgs/${activeOrg.id}/roles`);
        const rData = await rRes.json();
        if (isStale()) return;
        setRoles(rData.roles || []);
      } else if (tab === 'attendance') {
        const r = await authFetch(`/api/orgs/${activeOrg.id}/attendance/overview`);
        const d = await r.json();
        if (isStale()) return;
        setAttendanceOverview(d.sessions || []);
      } else if (tab === 'recordings') {
        const [recRes, aiRes] = await Promise.all([
          hasCap(CAPABILITIES.RECORDING_DOWNLOAD)
            ? authFetch(`/api/orgs/${activeOrg.id}/recordings`)
            : Promise.resolve(null),
          hasCap(CAPABILITIES.AI_VIEW)
            ? authFetch(`/api/orgs/${activeOrg.id}/ai/artifacts?q=${encodeURIComponent(aiSearchRef.current)}`)
            : Promise.resolve(null),
        ]);
        if (recRes && recRes.ok) {
          const rd = await recRes.json();
          if (isStale()) return;
          setRecordings(rd.recordings || []);
        }
        if (aiRes && aiRes.ok) {
          const ad = await aiRes.json();
          if (isStale()) return;
          setAiArtifacts(ad.artifacts || []);
        }
      } else if (tab === 'billing') {
        const r = await authFetch(`/api/orgs/${activeOrg.id}/billing`);
        const d = await r.json();
        if (isStale()) return;
        setBillingData({
          currentPlan: d.currentPlan || null,
          plans: d.plans || [],
          payments: d.payments || [],
        });
      } else if (tab === 'developers') {
        const [kRes, aRes] = await Promise.all([
          hasCap(CAPABILITIES.API_MANAGE)
            ? authFetch(`/api/orgs/${activeOrg.id}/api-keys`)
            : Promise.resolve(null),
          authFetch(`/api/orgs/${activeOrg.id}/audit`),
        ]);
        if (kRes && kRes.ok) {
          const kd = await kRes.json();
          if (isStale()) return;
          setApiData({
            apiKeys: kd.apiKeys || [],
            webhooks: kd.webhooks || [],
            deliveries: kd.deliveries || [],
          });
        }
        if (aRes.ok) {
          const ad = await aRes.json();
          if (isStale()) return;
          setAuditEvents(ad.events || []);
        }
      } else if (tab === 'admin' && profile?.isSuperAdmin) {
        const r = await authFetch('/api/admin/organizations');
        if (r.ok) setAdminData(await r.json());
      }
    } catch (err) {
      if (isStale()) return;
      console.error('Load tab data error:', err);
      setErrorMsg(
        isFaRef.current ? 'بارگذاری این بخش با خطا مواجه شد. اتصال اینترنت را بررسی کنید.' : 'Unable to load section data.',
      );
    }
  }, [activeOrg, tab, profile?.isSuperAdmin, hasCap]);

  useEffect(() => {
    void loadTabData();
  }, [loadTabData]);

  // Landing back from payment gateway
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const billing = params.get('billing');
    if (billing !== 'success' && billing !== 'failed') return;
    setTabState('billing');
    setNotice(
      billing === 'success'
        ? locale === 'fa' ? 'پرداخت با موفقیت ثبت شد.' : 'Payment completed.'
        : locale === 'fa' ? 'پرداخت انجام نشد.' : 'Payment was not completed.',
    );
    window.history.replaceState({}, '', '/dashboard?tab=billing');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounced AI transcript search
  const [aiQueryDebounced, setAiQueryDebounced] = useState('');
  useEffect(() => {
    const id = window.setTimeout(() => setAiQueryDebounced(aiSearchQuery), 350);
    return () => window.clearTimeout(id);
  }, [aiSearchQuery]);

  const firstAiSearch = useRef(true);
  useEffect(() => {
    if (firstAiSearch.current) {
      firstAiSearch.current = false;
      return;
    }
    if (tab !== 'recordings' || !activeOrg) return;
    if (!activeOrg.capabilities.includes(CAPABILITIES.AI_VIEW as never)) return;
    let cancelled = false;
    authFetch(`/api/orgs/${activeOrg.id}/ai/artifacts?q=${encodeURIComponent(aiQueryDebounced)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d) setAiArtifacts(d.artifacts || []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [aiQueryDebounced, tab, activeOrg]);

  const handleCopyRoomLink = (sessionId: string) => {
    const url = `${window.location.origin}/room/${sessionId}`;
    markChecklist('copyLink');
    void copyText(url).then((ok) => {
      flashNotice(
        ok
          ? isFa ? 'لینک دعوت کپی شد.' : 'Room join link copied.'
          : isFa ? `کپی خودکار نشد: ${url}` : `Copy manually: ${url}`,
      );
    });
  };

  const handleCopyPublicRegLink = (sessionId: string) => {
    const url = `${window.location.origin}/webinars?event=${sessionId}`;
    void copyText(url).then((ok) => {
      flashNotice(
        ok
          ? isFa ? 'لینک ثبت‌نام عمومی و فروش بلیط کپی شد.' : 'Public webinar registration link copied.'
          : isFa ? `کپی خودکار نشد: ${url}` : `Copy manually: ${url}`,
      );
    });
  };

  const openTicketing = async (sessionId: string) => {
    if (!activeOrg) return;
    setTicketingSessionId(sessionId);
    setTicketingLoading(true);
    setErrorMsg(null);
    try {
      const resp = await authFetch(`/api/orgs/${activeOrg.id}/sessions/${sessionId}/ticketing`);
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Failed to load ticketing');
      setTicketingData(data);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load webinar ticketing.');
    } finally {
      setTicketingLoading(false);
    }
  };

  const openInvites = async (sessionId: string) => {
    if (!activeOrg) return;
    setInviteSessionId(sessionId);
    const resp = await authFetch(`/api/orgs/${activeOrg.id}/sessions/${sessionId}/invites`);
    const data = await resp.json();
    setSessionInvites(data.invites || []);
  };

  const confirmCloseSession = async () => {
    if (!activeOrg || !closeTargetId) return;
    setClosingSession(true);
    try {
      await authFetch(`/api/orgs/${activeOrg.id}/sessions/${closeTargetId}/close`, { method: 'POST' });
      setCloseTargetId(null);
      flashNotice(isFa ? 'جلسه بسته شد.' : 'Session closed.');
      await loadTabData();
    } finally {
      setClosingSession(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeOrg) return;
    const fd = new FormData();
    fd.append('logo', file);
    const resp = await authFetch(`/api/orgs/${activeOrg.id}/logo`, {
      method: 'POST',
      body: fd,
    });
    if (resp.ok) {
      await refreshMe();
      flashNotice(isFa ? 'لوگوی سازمان به‌روزرسانی شد.' : 'Organization logo updated.');
    }
  };

  const handleCreateAdditionalOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOrgName.trim()) return;
    const resp = await authFetch('/api/orgs', {
      method: 'POST',
      body: JSON.stringify({ name: newOrgName.trim(), workspaceType: 'institute' }),
    });
    if (resp.ok) {
      const d = await resp.json();
      setNewOrgName('');
      setNewOrgModal(false);
      await refreshMe();
      setActiveOrgId(d.organization.id);
    }
  };

  const navGroups: NavGroup[] = useMemo(() => {
    const groups: NavGroup[] = [
      {
        id: 'live',
        label: isFa ? 'کلاس و آموزش' : 'Live Learning',
        items: [
          {
            id: 'sessions',
            label: isFa ? 'جلسه‌ها و وبینارها' : 'Sessions & Webinars',
            icon: Video,
            badge: sessions.length > 0 ? sessions.length : undefined,
          },
        ],
      },
      {
        id: 'team',
        label: isFa ? 'تیم و دسترسی‌ها' : 'Team & RBAC',
        items: [
          {
            id: 'members',
            label: isFa ? 'اعضا و فراگیران' : 'Members & Roster',
            icon: Users,
            badge: members.length > 0 ? members.length : undefined,
          },
          ...(hasCap(CAPABILITIES.ROLE_MANAGE)
            ? [
                {
                  id: 'roles',
                  label: isFa ? 'نقش‌ها و دسترسی‌ها' : 'Roles & Permissions',
                  icon: Shield,
                  badge: roles.length > 0 ? roles.length : undefined,
                },
              ]
            : []),
        ],
      },
      {
        id: 'insights',
        label: isFa ? 'گزارش و بایگانی' : 'Analytics & Media',
        items: [
          ...(hasCap(CAPABILITIES.ATTENDANCE_VIEW)
            ? [
                {
                  id: 'attendance',
                  label: isFa ? 'حضور و غیاب' : 'Attendance Logs',
                  icon: BarChart3,
                },
              ]
            : []),
          ...(hasCap(CAPABILITIES.RECORDING_DOWNLOAD) || hasCap(CAPABILITIES.AI_VIEW)
            ? [
                {
                  id: 'recordings',
                  label: isFa ? 'ضبط و هوش مصنوعی' : 'Recordings & AI',
                  icon: Sparkles,
                },
              ]
            : []),
        ],
      },
      {
        id: 'ops',
        label: isFa ? 'مالی و ابزارها' : 'Billing & API',
        items: [
          ...(hasCap(CAPABILITIES.BILLING_MANAGE)
            ? [
                {
                  id: 'billing',
                  label: isFa ? 'اشتراک و مالی' : 'Billing',
                  icon: CreditCard,
                },
              ]
            : []),
          {
            id: 'developers',
            label: isFa ? 'API و گزارش ممیزی' : 'API & Audit Log',
            icon: KeyRound,
          },
          ...(profile?.isSuperAdmin
            ? [
                {
                  id: 'admin',
                  label: isFa ? 'همه سازمان‌ها' : 'Tenant Controls',
                  icon: Activity,
                },
              ]
            : []),
        ],
      },
    ];
    return groups.filter((g) => g.items.length > 0);
  }, [isFa, sessions.length, members.length, roles.length, hasCap, profile?.isSuperAdmin]);

  if (!activeOrg) return null;

  const renderWorkspaceHeader = (mini: boolean) =>
    mini ? (
      <div className="flex justify-center" title={activeOrg.name}>
        <Avatar name={activeOrg.name} src={activeOrg.logoUrl} size="sm" />
      </div>
    ) : (
      <div className="vr-card-subtle p-2.5 space-y-2">
        <div className="flex items-center gap-2.5">
          <Avatar name={activeOrg.name} src={activeOrg.logoUrl} size="sm" />
          <div className="min-w-0 flex-1">
            <Select
              selectSize="sm"
              aria-label="Active workspace"
              value={activeOrg.id}
              onChange={(e) => setActiveOrgId(e.target.value)}
              className="h-7 px-1.5 text-xs font-semibold border-transparent bg-transparent"
            >
              {organizations.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </Select>
            <div className="text-[11px] text-[var(--vr-muted)] truncate px-1.5">
              {isFa ? `${activeOrg.roleNameFa} · ${activeOrg.planNameFa}` : `${activeOrg.roleNameEn} · ${activeOrg.planNameEn}`}
            </div>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 text-[11px] pt-1.5 border-t border-[var(--vr-border)] px-1">
          {hasCap(CAPABILITIES.ORG_SETTINGS) && (
            <label className="inline-flex items-center gap-1 text-[var(--vr-primary)] dark:text-[var(--vr-peach)] font-medium hover:underline cursor-pointer">
              <Upload className="w-3 h-3" />
              <span>{isFa ? 'تغییر لوگو' : 'Logo'}</span>
              <input type="file" accept="image/*" onChange={handleLogoUpload} className="sr-only" />
            </label>
          )}
          <button
            type="button"
            onClick={() => setNewOrgModal(true)}
            className="text-[var(--vr-accent)] font-medium hover:underline cursor-pointer"
          >
            {isFa ? '+ فضای جدید' : '+ New org'}
          </button>
        </div>
      </div>
    );

  const tabFallback = (
    <div className="space-y-4">
      <Skeleton className="h-16" />
      <Skeleton className="h-64" />
    </div>
  );

  return (
    <WorkspaceShell
      title={t.brand}
      subtitle={activeOrg.name}
      groups={navGroups}
      activeId={tab}
      onSelect={(id) => setTab(id as DashTab)}
      mobilePrimaryIds={['sessions', 'members', 'attendance', 'billing']}
      workspaceHeaderSlot={renderWorkspaceHeader}
      onOpenSettings={() => setAccountOpen(true)}
      onNavigateHome={() => navigate('/')}
      topBarActions={
        <div className="flex items-center gap-2">
          {(profile?.isSuperAdmin || (profile?.platformPermissions?.length ?? 0) > 0) && (
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Shield className="w-3.5 h-3.5 text-[var(--vr-accent)]" />}
              onClick={() => navigate('/super-admin')}
            >
              <span className="hidden sm:inline">{isFa ? 'پنل مدیر کل' : 'Super Admin'}</span>
            </Button>
          )}
          {hasCap(CAPABILITIES.SESSION_CREATE) && (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus className="w-4 h-4" />}
              onClick={() => setShowCreateSession(true)}
            >
              <span className="hidden sm:inline">{t.startSession}</span>
              <span className="sm:hidden">{isFa ? 'جدید' : 'New'}</span>
            </Button>
          )}
        </div>
      }
    >
      {notice && (
        <AlertBanner tone="success" onDismiss={() => setNotice(null)}>
          {notice}
        </AlertBanner>
      )}
      {errorMsg && (
        <AlertBanner tone="danger" onDismiss={() => setErrorMsg(null)}>
          {errorMsg}
        </AlertBanner>
      )}

      {tab === 'sessions' && (
        <SessionsTab
          sessions={sessions}
          membersCount={members.length}
          planName={isFa ? activeOrg.planNameFa : activeOrg.planNameEn}
          locale={locale}
          canCreate={hasCap(CAPABILITIES.SESSION_CREATE)}
          canEnd={hasCap(CAPABILITIES.SESSION_END)}
          checklist={checklist}
          onMarkChecklist={markChecklist}
          onOpenCreate={() => setShowCreateSession(true)}
          onJoinRoom={(id) => navigate(`/room/${id}`)}
          onCopyRoomLink={handleCopyRoomLink}
          onCopyPublicRegLink={handleCopyPublicRegLink}
          onOpenInvites={(id) => void openInvites(id)}
          onOpenTicketing={(id) => void openTicketing(id)}
          onRequestClose={(id) => setCloseTargetId(id)}
          onSwitchToRoles={() => setTab('roles')}
        />
      )}

      <Suspense fallback={tabFallback}>
        {tab === 'members' && (
          <MembersTab
            orgId={activeOrg.id}
            members={members}
            roles={roles}
            locale={locale}
            canInvite={hasCap(CAPABILITIES.MEMBER_INVITE)}
            canManage={hasCap(CAPABILITIES.MEMBER_MANAGE)}
            onReload={loadTabData}
            onNotice={flashNotice}
            onError={setErrorMsg}
          />
        )}

        {tab === 'roles' && (
          <RolesTab
            orgId={activeOrg.id}
            roles={roles}
            locale={locale}
            onReload={loadTabData}
            onRefreshMe={refreshMe}
            onNotice={flashNotice}
            onError={setErrorMsg}
          />
        )}

        {tab === 'attendance' && (
          <AttendanceTab
            orgId={activeOrg.id}
            overview={attendanceOverview}
            locale={locale}
            canExport={hasCap(CAPABILITIES.ATTENDANCE_EXPORT)}
            canCorrect={hasCap(CAPABILITIES.ATTENDANCE_CORRECT)}
          />
        )}

        {tab === 'recordings' && (
          <RecordingsTab
            orgId={activeOrg.id}
            recordings={recordings}
            aiArtifacts={aiArtifacts}
            aiSearchQuery={aiSearchQuery}
            onAiSearchChange={setAiSearchQuery}
            canDownloadRecording={hasCap(CAPABILITIES.RECORDING_DOWNLOAD)}
            canViewAi={hasCap(CAPABILITIES.AI_VIEW)}
            canDeleteAi={hasCap(CAPABILITIES.AI_DELETE)}
            locale={locale}
            onReload={loadTabData}
          />
        )}

        {tab === 'billing' && (
          <BillingTab
            orgId={activeOrg.id}
            currentPlan={billingData.currentPlan}
            plans={billingData.plans}
            payments={billingData.payments}
            billingPeriod={billingPeriod}
            onBillingPeriodChange={setBillingPeriod}
            paymentMode={platformConfig?.paymentMode}
            locale={locale}
            onRefreshMe={refreshMe}
            onReload={loadTabData}
            onNotice={flashNotice}
            onError={setErrorMsg}
          />
        )}

        {tab === 'developers' && (
          <DevelopersTab
            orgId={activeOrg.id}
            apiKeys={apiData.apiKeys}
            webhooks={apiData.webhooks}
            auditEvents={auditEvents}
            canManageApi={hasCap(CAPABILITIES.API_MANAGE)}
            locale={locale}
            onReload={loadTabData}
            onNotice={flashNotice}
            onError={setErrorMsg}
          />
        )}

        {tab === 'admin' && profile?.isSuperAdmin && adminData && (
          <TenantControlsTab
            organizations={adminData.organizations || []}
            locale={locale}
            onReload={loadTabData}
          />
        )}
      </Suspense>

      <CreateSessionModal
        open={showCreateSession}
        onClose={() => setShowCreateSession(false)}
        orgId={activeOrg.id}
        locale={locale}
        onCreated={(sessionId) => {
          markChecklist('firstRoom');
          setShowCreateSession(false);
          navigate(`/room/${sessionId}`);
        }}
        onError={setErrorMsg}
      />

      <ConfirmDialog
        open={Boolean(closeTargetId)}
        onClose={() => setCloseTargetId(null)}
        onConfirm={() => void confirmCloseSession()}
        destructive
        busy={closingSession}
        title={isFa ? 'جلسه برای همه بسته شود؟' : 'Close this session for everyone?'}
        description={
          isFa
            ? 'با بستن جلسه، اتاق برای همه پایان می‌یابد و لینک‌های ورود غیرفعال می‌شوند. این کار قابل بازگشت نیست.'
            : 'All active join links will be revoked and the room will close for everyone.'
        }
        confirmLabel={isFa ? 'بله، ببند' : 'Close Session'}
        cancelLabel={isFa ? 'انصراف' : 'Cancel'}
      />

      <InvitesModal
        sessionId={inviteSessionId}
        orgId={activeOrg.id}
        invites={sessionInvites}
        locale={locale}
        onClose={() => setInviteSessionId(null)}
        onRefreshInvites={openInvites}
        onNotice={flashNotice}
      />

      <Suspense fallback={null}>
        {ticketingSessionId && (
          <TicketingDrawer
            sessionId={ticketingSessionId}
            orgId={activeOrg.id}
            loading={ticketingLoading}
            data={ticketingData}
            locale={locale}
            onClose={() => {
              setTicketingSessionId(null);
              setTicketingData(null);
            }}
            onReload={openTicketing}
            onCopyPublicRegLink={handleCopyPublicRegLink}
            onRefreshSessions={loadTabData}
            onError={setErrorMsg}
          />
        )}
      </Suspense>

      <Modal
        open={newOrgModal}
        onClose={() => setNewOrgModal(false)}
        title={
          <span className="inline-flex items-center gap-2">
            <Building2 className="w-4 h-4 text-[var(--vr-accent)]" />
            <span>{isFa ? 'ایجاد فضای کاری جدید' : 'New Organization Workspace'}</span>
          </span>
        }
        size="sm"
        closeLabel={isFa ? 'بستن' : 'Close'}
      >
        <form onSubmit={handleCreateAdditionalOrg} className="space-y-4">
          <FormField label={isFa ? 'نام آموزشگاه یا تیم' : 'Organization name'} required>
            <Input
              required
              value={newOrgName}
              onChange={(e) => setNewOrgName(e.target.value)}
              placeholder={isFa ? 'مثلاً: آکادمی فردا' : 'e.g. Horizon Academy'}
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--vr-border)]">
            <Button variant="secondary" size="sm" onClick={() => setNewOrgModal(false)}>
              {isFa ? 'انصراف' : 'Cancel'}
            </Button>
            <Button type="submit" variant="primary" size="sm">
              {isFa ? 'ایجاد' : 'Create'}
            </Button>
          </div>
        </form>
      </Modal>

      <Suspense fallback={null}>
        {accountOpen && <AccountSettingsModal open={accountOpen} onClose={() => setAccountOpen(false)} />}
      </Suspense>
    </WorkspaceShell>
  );
};
