import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Globe,
  KeyRound,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Pencil,
  Plus,
  Search,
  Shield,
  Sparkles,
  Sun,
  Tag,
  Ticket,
  Trash2,
  Upload,
  Users,
  Video,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { CAPABILITIES, PERMISSION_GROUPS, ROOM_TOOL_REGISTRY, type SessionTemplate } from '../shared/capabilities.ts';
import { COPY, formatDateTime, formatDuration, formatNumber, formatToman } from '../shared/i18n.ts';
import type {
  AttendanceRow,
  JoinPolicy,
  PlanRecord,
  SessionRecord,
  WebinarCouponRecord,
  WebinarRegistrationRecord,
  WebinarTicketTier,
} from '../shared/types.ts';
import { VornLogoIcon } from './VornLogoIcon.tsx';
import { PerformanceModeSelect } from './PerformanceModeSelect.tsx';
import { AccountSettingsModal } from './AccountSettingsModal.tsx';
import { PaletteScrollMenu, type ScrollMenuGroup, type ScrollMenuItem } from './PaletteScrollMenu.tsx';

type DashTab =
  | 'sessions'
  | 'members'
  | 'roles'
  | 'attendance'
  | 'recordings'
  | 'billing'
  | 'developers'
  | 'admin';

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
    setLocale,
    theme,
    setTheme,
    profile,
    organizations,
    activeOrg,
    setActiveOrgId,
    refreshMe,
    navigate,
    signOut,
    platformConfig,
  } = useApp();
  const isFa = locale === 'fa';
  const t = COPY[locale];

  const [tab, setTab] = useState<DashTab>('sessions');
  const [accountOpen, setAccountOpen] = useState(false);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [members, setMembers] = useState<any[]>([]);
  const [roles, setRoles] = useState<any[]>([]);
  const [attendanceOverview, setAttendanceOverview] = useState<any[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [attendanceRows, setAttendanceRows] = useState<AttendanceRow[]>([]);
  const [recordings, setRecordings] = useState<any[]>([]);
  const [aiArtifacts, setAiArtifacts] = useState<any[]>([]);
  const [aiSearchQuery, setAiSearchQuery] = useState('');
  // Kept in a ref so the tab loader can read the latest query without re-creating the
  // callback (and therefore re-fetching every tab) on each keystroke.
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

  // Instant Session Modal State
  const [showCreateSession, setShowCreateSession] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newTemplate, setNewTemplate] = useState<SessionTemplate>('class');
  const [newPolicy, setNewPolicy] = useState<JoinPolicy>('open_link');
  const [newPassword, setNewPassword] = useState('');
  const [newCap, setNewCap] = useState(250);
  const [newScheduledFor, setNewScheduledFor] = useState('');
  const [newPublicReg, setNewPublicReg] = useState(false);
  const [initTicketTitle, setInitTicketTitle] = useState('');
  const [initTicketPriceToman, setInitTicketPriceToman] = useState(0);
  const [initTicketCapacity, setInitTicketCapacity] = useState('');
  const [newGuestEnabled, setNewGuestEnabled] = useState(true);
  const [newWatermark, setNewWatermark] = useState(false);
  const [newPrivateChat, setNewPrivateChat] = useState(false);
  const [creatingSession, setCreatingSession] = useState(false);

  // Close session confirmation modal (replaces window.confirm)
  const [closeTargetId, setCloseTargetId] = useState<string | null>(null);
  const [closingSession, setClosingSession] = useState(false);

  // Invite drawer for a session
  const [inviteSessionId, setInviteSessionId] = useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = useState('');
  const [invitePhone, setInvitePhone] = useState('');
  const [inviteChannel, setInviteChannel] = useState<'email' | 'sms'>('email');
  const [sessionInvites, setSessionInvites] = useState<any[]>([]);

  // Webinar Ticketing Drawer State
  const [ticketingSessionId, setTicketingSessionId] = useState<string | null>(null);
  const [ticketingLoading, setTicketingLoading] = useState(false);
  const [ticketingData, setTicketingData] = useState<{
    session: SessionRecord;
    tickets: WebinarTicketTier[];
    coupons: WebinarCouponRecord[];
    registrations: WebinarRegistrationRecord[];
    stats: {
      totalRevenueToman: number;
      soldTickets: number;
      checkedInCount: number;
      pendingCount: number;
    };
  } | null>(null);
  const [regSearch, setRegSearch] = useState('');
  const [tkTitleFa, setTkTitleFa] = useState('');
  const [tkDescFa, setTkDescFa] = useState('');
  const [tkPriceToman, setTkPriceToman] = useState(0);
  const [tkCapacity, setTkCapacity] = useState('');
  const [tkSubmitting, setTkSubmitting] = useState(false);
  const [cpCode, setCpCode] = useState('');
  const [cpType, setCpType] = useState<'percent' | 'fixed_toman'>('percent');
  const [cpValue, setCpValue] = useState(20);
  const [cpMaxUses, setCpMaxUses] = useState(50);
  const [cpSubmitting, setCpSubmitting] = useState(false);

  // Member add & Bulk CSV/XLSX preview
  const [memberEmail, setMemberEmail] = useState('');
  const [memberName, setMemberName] = useState('');
  const [memberRoleId, setMemberRoleId] = useState('');
  const [memberFilter, setMemberFilter] = useState('');
  const [csvPaste, setCsvPaste] = useState('');
  const [importPreview, setImportPreview] = useState<any[] | null>(null);

  // Custom & Editable Role form
  const [sidebarCollapsed, setSidebarCollapsedState] = useState<boolean>(() => {
    try {
      return localStorage.getItem('fv_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const setSidebarCollapsed = useCallback((next: boolean | ((v: boolean) => boolean)) => {
    setSidebarCollapsedState((prev) => {
      const value = typeof next === 'function' ? next(prev) : next;
      try {
        localStorage.setItem('fv_sidebar_collapsed', value ? '1' : '0');
      } catch {
        /* storage may be blocked; the preference just won't persist */
      }
      return value;
    });
  }, []);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [editingRoleKey, setEditingRoleKey] = useState<string | null>(null);
  const [editingRoleIsSystem, setEditingRoleIsSystem] = useState(false);
  const [customRoleNameFa, setCustomRoleNameFa] = useState('');
  const [customRoleNameEn, setCustomRoleNameEn] = useState('');
  const [customRoleCaps, setCustomRoleCaps] = useState<string[]>([CAPABILITIES.SESSION_CREATE, CAPABILITIES.ATTENDANCE_VIEW]);
  const [roleSaving, setRoleSaving] = useState(false);

  // Attendance correction modal
  const [correctTarget, setCorrectTarget] = useState<AttendanceRow | null>(null);
  const [correctMinutes, setCorrectMinutes] = useState(5);
  const [correctReason, setCorrectReason] = useState('');

  // API key & webhook forms
  const [newKeyName, setNewKeyName] = useState('');
  const [revealedSecretKey, setRevealedSecretKey] = useState<string | null>(null);
  const [newWebhookUrl, setNewWebhookUrl] = useState('');
  const [newWebhookSecret, setNewWebhookSecret] = useState('');
  const [newOrgModal, setNewOrgModal] = useState(false);
  const [newOrgName, setNewOrgName] = useState('');

  // Onboarding checklist
  const [checklist, setChecklist] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('fv_checklist') || '{}');
    } catch {
      return {};
    }
  });

  const markChecklist = (key: string) => {
    const next = { ...checklist, [key]: true };
    setChecklist(next);
    try {
      localStorage.setItem('fv_checklist', JSON.stringify(next));
    } catch {
      /* optional convenience */
    }
  };

  const hasCap = (cap: string) => Boolean(activeOrg?.capabilities.includes(cap as any));

  // Refs keep the loader's identity stable: a locale switch or picking a default role must not
  // trigger a second network round-trip, and a slow old response must not overwrite a newer one.
  const isFaRef = useRef(isFa);
  isFaRef.current = isFa;
  const memberRoleIdRef = useRef(memberRoleId);
  memberRoleIdRef.current = memberRoleId;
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
        if (isStale()) return;
        setMembers(mData.members || []);
        setRoles(rData.roles || []);
        if (!memberRoleIdRef.current && rData.roles?.length) {
          const def = rData.roles.find((x: any) => x.key === 'instructor') || rData.roles[0];
          setMemberRoleId(def.id);
        }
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
          if (isStale()) return;
          setRecordings(rd.recordings || []);
        }
        if (aiRes && aiRes.ok) {
          const ad = await aiRes.json();
          if (isStale()) return;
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
      setErrorMsg(isFaRef.current ? 'این بخش بالا نیومد. اینترنتت رو چک کن و دوباره امتحان کن.' : 'Unable to load section data.');
    }
  }, [activeOrg, tab, profile?.isSuperAdmin]);

  useEffect(() => {
    void loadTabData();
  }, [loadTabData]);

  // Landing back from the payment gateway: open billing and explain the result.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const billing = params.get('billing');
    if (billing !== 'success' && billing !== 'failed') return;
    setTab('billing');
    setNotice(
      billing === 'success'
        ? locale === 'fa'
          ? 'پرداخت با موفقیت ثبت شد.'
          : 'Payment completed.'
        : locale === 'fa'
          ? 'پرداخت انجام نشد.'
          : 'Payment was not completed.',
    );
    window.history.replaceState({}, '', '/dashboard');
    // Runs once on mount; the locale and route at that moment are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounced transcript search: only the artifact request re-runs, not the whole tab.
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

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg || !newTitle.trim()) return;
    setCreatingSession(true);
    setErrorMsg(null);
    try {
      const enabledTools: Record<string, boolean> = {};
      ROOM_TOOL_REGISTRY.forEach((tool) => {
        enabledTools[tool.id] = tool.defaultEnabledInModes.includes(newTemplate);
      });
      const resp = await authFetch(`/api/orgs/${activeOrg.id}/sessions`, {
        method: 'POST',
        body: JSON.stringify({
          title: newTitle.trim(),
          description: newDesc.trim(),
          template: newTemplate,
          joinPolicy: newPolicy,
          password: newPassword,
          maxParticipants: newCap,
          scheduledFor: newScheduledFor || null,
          publicRegistrationEnabled: newPublicReg,
          initialTicketTitleFa: initTicketTitle.trim() || undefined,
          initialTicketPriceToman: initTicketPriceToman,
          initialTicketCapacity: initTicketCapacity ? Number(initTicketCapacity) : null,
          guestEnabled: newGuestEnabled,
          watermarkEnabled: newWatermark,
          privateChatEnabled: newPrivateChat,
          enabledTools,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Failed to create session');
      markChecklist('firstRoom');
      setShowCreateSession(false);
      setNewTitle('');
      setNewDesc('');
      setNewPassword('');
      setNewScheduledFor('');
      setNewPublicReg(false);
      setInitTicketTitle('');
      setInitTicketPriceToman(0);
      setInitTicketCapacity('');
      navigate(`/room/${data.session.id}`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create session');
    } finally {
      setCreatingSession(false);
    }
  };

  const handleCopyRoomLink = (sessionId: string) => {
    const url = `${window.location.origin}/room/${sessionId}`;
    markChecklist('copyLink');
    copyText(url).then((ok) => {
      setNotice(
        ok
          ? isFa ? 'لینک دعوت کپی شد. بفرستش برای بچه‌ها!' : 'Room join link copied.'
          : isFa ? `کپی خودکار نشد؛ خودت بردارش: ${url}` : `Could not copy automatically: ${url}`,
      );
      window.setTimeout(() => setNotice(null), 3500);
    });
  };

  const handleCopyPublicRegLink = (sessionId: string) => {
    const url = `${window.location.origin}/webinars?event=${sessionId}`;
    copyText(url).then((ok) => {
      setNotice(
        ok
          ? isFa ? 'لینک ثبت‌نام و فروش بلیط کپی شد.' : 'Public webinar registration link copied.'
          : isFa ? `کپی خودکار نشد؛ خودت بردارش: ${url}` : `Could not copy automatically: ${url}`,
      );
      window.setTimeout(() => setNotice(null), 3500);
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

  const togglePublicRegistration = async () => {
    if (!activeOrg || !ticketingSessionId || !ticketingData) return;
    const nextVal = !ticketingData.session.publicRegistrationEnabled;
    const resp = await authFetch(`/api/orgs/${activeOrg.id}/sessions/${ticketingSessionId}/public-registration`, {
      method: 'PATCH',
      body: JSON.stringify({ publicRegistrationEnabled: nextVal }),
    });
    if (resp.ok) {
      await openTicketing(ticketingSessionId);
      await loadTabData();
    }
  };

  const handleCreateTicketTier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg || !ticketingSessionId || !tkTitleFa.trim()) return;
    setTkSubmitting(true);
    try {
      const resp = await authFetch(`/api/orgs/${activeOrg.id}/sessions/${ticketingSessionId}/tickets`, {
        method: 'POST',
        body: JSON.stringify({
          titleFa: tkTitleFa.trim(),
          titleEn: tkTitleFa.trim(),
          descriptionFa: tkDescFa.trim(),
          priceToman: tkPriceToman,
          capacity: tkCapacity ? Number(tkCapacity) : null,
        }),
      });
      const d = await resp.json();
      if (!resp.ok) throw new Error(d.error || 'Failed');
      setTkTitleFa('');
      setTkDescFa('');
      setTkPriceToman(0);
      setTkCapacity('');
      await openTicketing(ticketingSessionId);
      await loadTabData();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create ticket');
    } finally {
      setTkSubmitting(false);
    }
  };

  const handleToggleTicketActive = async (ticketId: string, isActive: boolean) => {
    if (!activeOrg || !ticketingSessionId) return;
    const resp = await authFetch(`/api/orgs/${activeOrg.id}/sessions/${ticketingSessionId}/tickets/${ticketId}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: !isActive }),
    });
    if (resp.ok) await openTicketing(ticketingSessionId);
  };

  const handleDeleteTicketTier = async (ticketId: string) => {
    if (!activeOrg || !ticketingSessionId) return;
    const resp = await authFetch(`/api/orgs/${activeOrg.id}/sessions/${ticketingSessionId}/tickets/${ticketId}`, {
      method: 'DELETE',
    });
    const d = await resp.json();
    if (!resp.ok) {
      setErrorMsg(d.error || 'Cannot delete ticket tier.');
      return;
    }
    await openTicketing(ticketingSessionId);
  };

  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg || !ticketingSessionId || !cpCode.trim()) return;
    setCpSubmitting(true);
    try {
      const resp = await authFetch(`/api/orgs/${activeOrg.id}/sessions/${ticketingSessionId}/coupons`, {
        method: 'POST',
        body: JSON.stringify({
          code: cpCode.trim(),
          discountType: cpType,
          discountValue: cpValue,
          maxUses: cpMaxUses,
        }),
      });
      const d = await resp.json();
      if (!resp.ok) throw new Error(d.error || 'Failed');
      setCpCode('');
      await openTicketing(ticketingSessionId);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create coupon');
    } finally {
      setCpSubmitting(false);
    }
  };

  const handleToggleCouponActive = async (couponId: string, active: boolean) => {
    if (!activeOrg || !ticketingSessionId) return;
    const resp = await authFetch(`/api/orgs/${activeOrg.id}/sessions/${ticketingSessionId}/coupons/${couponId}`, {
      method: 'PATCH',
      body: JSON.stringify({ active: !active }),
    });
    if (resp.ok) await openTicketing(ticketingSessionId);
  };

  const handleUpdateRegStatus = async (
    regId: string,
    patch: { paymentStatus?: 'paid' | 'refunded' | 'cancelled'; checkinStatus?: 'checked_in' | 'registered' },
  ) => {
    if (!activeOrg || !ticketingSessionId) return;
    const resp = await authFetch(
      `/api/orgs/${activeOrg.id}/sessions/${ticketingSessionId}/registrations/${regId}/status`,
      {
        method: 'POST',
        body: JSON.stringify(patch),
      },
    );
    if (resp.ok) await openTicketing(ticketingSessionId);
  };

  const downloadRegistrationsCsv = async (sessionId: string) => {
    if (!activeOrg) return;
    const resp = await authFetch(`/api/orgs/${activeOrg.id}/sessions/${sessionId}/registrations/export`);
    if (!resp.ok) return;
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `webinar-registrations-${sessionId}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const confirmCloseSession = async () => {
    if (!activeOrg || !closeTargetId) return;
    setClosingSession(true);
    try {
      await authFetch(`/api/orgs/${activeOrg.id}/sessions/${closeTargetId}/close`, { method: 'POST' });
      setCloseTargetId(null);
      setNotice(isFa ? 'جلسه بسته شد.' : 'Session closed.');
      setTimeout(() => setNotice(null), 3000);
      await loadTabData();
    } finally {
      setClosingSession(false);
    }
  };

  const openInvites = async (sessionId: string) => {
    if (!activeOrg) return;
    setInviteSessionId(sessionId);
    const resp = await authFetch(`/api/orgs/${activeOrg.id}/sessions/${sessionId}/invites`);
    const data = await resp.json();
    setSessionInvites(data.invites || []);
  };

  const sendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg || !inviteSessionId) return;
    const resp = await authFetch(`/api/orgs/${activeOrg.id}/sessions/${inviteSessionId}/invites`, {
      method: 'POST',
      body: JSON.stringify({
        channel: inviteChannel,
        recipientEmail: inviteChannel === 'email' ? inviteEmail : null,
        recipientPhone: inviteChannel === 'sms' ? invitePhone : null,
      }),
    });
    if (resp.ok) {
      setInviteEmail('');
      setInvitePhone('');
      await openInvites(inviteSessionId);
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg) return;
    setErrorMsg(null);
    const resp = await authFetch(`/api/orgs/${activeOrg.id}/members`, {
      method: 'POST',
      body: JSON.stringify({
        email: memberEmail,
        displayName: memberName,
        roleId: memberRoleId,
      }),
    });
    const d = await resp.json();
    if (!resp.ok) {
      setErrorMsg(d.error || 'Failed to invite member');
      return;
    }
    setMemberEmail('');
    setMemberName('');
    await loadTabData();
  };

  const handlePreviewCsv = async (file?: File) => {
    if (!activeOrg) return;
    let resp: Response;
    if (file) {
      const fd = new FormData();
      fd.append('file', file);
      resp = await authFetch(`/api/orgs/${activeOrg.id}/members/import-preview`, {
        method: 'POST',
        body: fd,
      });
    } else {
      resp = await authFetch(`/api/orgs/${activeOrg.id}/members/import-preview`, {
        method: 'POST',
        body: JSON.stringify({ csvText: csvPaste }),
      });
    }
    const d = await resp.json();
    setImportPreview(d.preview || []);
  };

  const handleCommitImport = async () => {
    if (!activeOrg || !importPreview) return;
    const validRows = importPreview.filter((r) => r.valid);
    const resp = await authFetch(`/api/orgs/${activeOrg.id}/members/import-commit`, {
      method: 'POST',
      body: JSON.stringify({ rows: validRows, roleId: memberRoleId }),
    });
    if (resp.ok) {
      setImportPreview(null);
      setCsvPaste('');
      await loadTabData();
    }
  };

  const startEditRole = (role: any) => {
    setErrorMsg(null);
    setEditingRoleId(role.id);
    setEditingRoleKey(role.key || null);
    setEditingRoleIsSystem(Boolean(role.isSystem));
    setCustomRoleNameFa(role.nameFa || '');
    setCustomRoleNameEn(role.nameEn || '');
    setCustomRoleCaps(Array.isArray(role.capabilities) ? [...role.capabilities] : []);
  };

  const resetRoleForm = () => {
    setEditingRoleId(null);
    setEditingRoleKey(null);
    setEditingRoleIsSystem(false);
    setCustomRoleNameFa('');
    setCustomRoleNameEn('');
    setCustomRoleCaps([CAPABILITIES.SESSION_CREATE, CAPABILITIES.ATTENDANCE_VIEW]);
  };

  const handleSaveRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg || !customRoleNameFa.trim()) return;
    setRoleSaving(true);
    setErrorMsg(null);
    try {
      const endpoint = editingRoleId
        ? `/api/orgs/${activeOrg.id}/roles/${editingRoleId}`
        : `/api/orgs/${activeOrg.id}/roles`;
      const method = editingRoleId ? 'PATCH' : 'POST';
      const resp = await authFetch(endpoint, {
        method,
        body: JSON.stringify({
          nameFa: customRoleNameFa.trim(),
          nameEn: (customRoleNameEn || customRoleNameFa).trim(),
          capabilities: customRoleCaps,
        }),
      });
      const d = await resp.json();
      if (!resp.ok) throw new Error(d.error || (isFa ? 'نقش ذخیره نشد. دوباره امتحان کن.' : 'Failed to save role'));
      const wasEdit = Boolean(editingRoleId);
      resetRoleForm();
      await loadTabData();
      await refreshMe();
      setNotice(
        wasEdit
          ? isFa ? 'نقش و دسترسی‌ها به‌روز شد.' : 'Role capabilities updated.'
          : isFa ? 'نقش جدید ساخته شد!' : 'Custom role created.',
      );
      setTimeout(() => setNotice(null), 3500);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Role update failed');
    } finally {
      setRoleSaving(false);
    }
  };

  const handleUpdateMemberRole = async (memberId: string, nextRoleId: string) => {
    if (!activeOrg || !nextRoleId) return;
    setErrorMsg(null);
    try {
      const resp = await authFetch(`/api/orgs/${activeOrg.id}/members/${memberId}`, {
        method: 'PATCH',
        body: JSON.stringify({ roleId: nextRoleId }),
      });
      const d = await resp.json();
      if (!resp.ok) throw new Error(d.error || 'Failed to update member role');
      await loadTabData();
      setNotice(isFa ? 'نقش این عضو عوض شد.' : 'Member role updated.');
      setTimeout(() => setNotice(null), 3000);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update member role');
    }
  };

  const loadSessionAttendance = async (sessionId: string) => {
    if (!activeOrg) return;
    setSelectedSessionId(sessionId);
    const resp = await authFetch(`/api/orgs/${activeOrg.id}/sessions/${sessionId}/attendance`);
    const data = await resp.json();
    setAttendanceRows(data.attendance || []);
  };

  const submitAttendanceCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg || !selectedSessionId || !correctTarget) return;
    await authFetch(`/api/orgs/${activeOrg.id}/sessions/${selectedSessionId}/attendance/correct`, {
      method: 'POST',
      body: JSON.stringify({
        participantKey: correctTarget.participantKey,
        deltaMinutes: correctMinutes,
        reason: correctReason,
      }),
    });
    setCorrectTarget(null);
    setCorrectReason('');
    await loadSessionAttendance(selectedSessionId);
  };

  const downloadAttendanceFile = async (sessionId: string, format: 'csv' | 'xlsx') => {
    if (!activeOrg) return;
    const resp = await authFetch(`/api/orgs/${activeOrg.id}/sessions/${sessionId}/attendance/export?format=${format}`);
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `attendance-${sessionId}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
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
      setNotice(isFa ? 'لوگوی جدید نشست سر جاش.' : 'Organization logo updated.');
      setTimeout(() => setNotice(null), 3000);
    }
  };

  const startUpgrade = async (planId: number) => {
    if (!activeOrg) return;
    setErrorMsg(null);
    const resp = await authFetch(`/api/orgs/${activeOrg.id}/billing/checkout`, {
      method: 'POST',
      body: JSON.stringify({ planId, billingPeriod }),
    });
    const data = await resp.json().catch(() => null);
    if (!resp.ok) {
      setErrorMsg(data?.error || (isFa ? 'شروع پرداخت ناموفق بود.' : 'Unable to start checkout.'));
      return;
    }
    if (data?.redirectUrl) {
      window.location.assign(data.redirectUrl);
      return;
    }
    await refreshMe();
    await loadTabData();
    setNotice(
      isFa ? 'خرید آزمایشی ثبت شد (فقط محیط توسعه).' : 'Simulated purchase recorded (development only).',
    );
  };

  const verifySandboxPayment = async (referenceCode: string, outcome: 'verified' | 'failed') => {
    if (!activeOrg) return;
    await authFetch(`/api/orgs/${activeOrg.id}/billing/verify-sandbox`, {
      method: 'POST',
      body: JSON.stringify({ referenceCode, outcome }),
    });
    await refreshMe();
    await loadTabData();
  };

  const createApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg || !newKeyName.trim()) return;
    const resp = await authFetch(`/api/orgs/${activeOrg.id}/api-keys`, {
      method: 'POST',
      body: JSON.stringify({ name: newKeyName.trim(), scopes: ['sessions:read', 'attendance:read'] }),
    });
    const d = await resp.json();
    if (resp.ok) {
      setRevealedSecretKey(d.secretOnce);
      setNewKeyName('');
      await loadTabData();
    }
  };

  const createWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg || !newWebhookUrl.trim()) return;
    setErrorMsg(null);
    const resp = await authFetch(`/api/orgs/${activeOrg.id}/webhooks`, {
      method: 'POST',
      body: JSON.stringify({
        url: newWebhookUrl.trim(),
        events: ['session.created', 'session.ended', 'participant.joined', 'recording.ready'],
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      setErrorMsg(data.error || (isFa ? 'ثبت وب‌هوک انجام نشد.' : 'Could not register webhook.'));
      return;
    }
    setNewWebhookUrl('');
    setNewWebhookSecret(String(data.signingSecretOnce || ''));
    setNotice(isFa ? 'وب‌هوک ثبت شد. کلید امضا را همین حالا ذخیره کن؛ بعداً نمایش داده نمی‌شود.' : 'Webhook registered. Save the signing secret now; it will not be shown again.');
    await loadTabData();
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

  const dashGroups: ScrollMenuGroup[] = useMemo(
    () => [
      { id: 'live', label: isFa ? 'کلاس و آموزش' : 'Live Learning' },
      { id: 'team', label: isFa ? 'تیم و دسترسی‌ها' : 'Team & RBAC' },
      { id: 'insights', label: isFa ? 'گزارش و بایگانی' : 'Analytics & Media' },
      { id: 'ops', label: isFa ? 'مالی و ابزارها' : 'Billing & API' },
    ],
    [isFa],
  );

  const dashScrollItems: ScrollMenuItem[] = useMemo(() => {
    const raw: (ScrollMenuItem & { show: boolean })[] = [
      {
        id: 'sessions',
        label: isFa ? 'جلسه‌ها و وبینارها' : 'Sessions & Webinars',
        subtitle: isFa ? 'اتاق بساز، بلیط بفروش' : 'Rooms & ticketing',
        icon: Video,
        groupId: 'live',
        badge: sessions.length > 0 ? sessions.length : undefined,
        accent: 'plum',
        show: true,
      },
      {
        id: 'members',
        label: isFa ? 'اعضا و فراگیران' : 'Members & Roster',
        subtitle: isFa ? 'دعوت کن، از اکسل بیار' : 'Invites & CSV import',
        icon: Users,
        groupId: 'team',
        badge: members.length > 0 ? members.length : undefined,
        accent: 'rose',
        show: true,
      },
      {
        id: 'roles',
        label: isFa ? 'نقش‌ها و دسترسی‌ها' : 'Roles & Permissions',
        subtitle: isFa ? 'مشخص کن کی چی‌کاره‌ست' : 'Custom RBAC matrix',
        icon: Shield,
        groupId: 'team',
        badge: roles.length > 0 ? roles.length : undefined,
        accent: 'plum',
        show: hasCap(CAPABILITIES.ROLE_MANAGE),
      },
      {
        id: 'attendance',
        label: isFa ? 'حضور و غیاب' : 'Attendance Logs',
        subtitle: isFa ? 'کی اومد، کی رفت' : 'Presence & XLSX export',
        icon: BarChart3,
        groupId: 'insights',
        accent: 'emerald',
        show: hasCap(CAPABILITIES.ATTENDANCE_VIEW),
      },
      {
        id: 'recordings',
        label: isFa ? 'ضبط و هوش مصنوعی' : 'Recordings & AI',
        subtitle: isFa ? 'فیلم جلسه‌ها و خلاصه‌شون' : 'MP4 & transcripts',
        icon: Sparkles,
        groupId: 'insights',
        accent: 'peach',
        show: hasCap(CAPABILITIES.RECORDING_DOWNLOAD) || hasCap(CAPABILITIES.AI_VIEW),
      },
      {
        id: 'billing',
        label: isFa ? 'اشتراک و مالی' : 'Billing',
        subtitle: isFa ? 'پلنت و فاکتورهات' : 'Plans & settlement',
        icon: CreditCard,
        groupId: 'ops',
        accent: 'amber',
        show: hasCap(CAPABILITIES.BILLING_MANAGE),
      },
      {
        id: 'developers',
        label: isFa ? 'API و گزارش ممیزی' : 'API & Audit Log',
        subtitle: isFa ? 'کلید، وب‌هوک و گزارش' : 'Keys, webhooks & audit',
        icon: KeyRound,
        groupId: 'ops',
        accent: 'rose',
        show: true,
      },
      {
        id: 'admin',
        label: isFa ? 'همه‌ی سازمان‌ها' : 'Tenant Controls',
        subtitle: isFa ? 'مخصوص مدیر پلتفرم' : 'Platform oversight',
        icon: Activity,
        groupId: 'ops',
        accent: 'plum',
        show: Boolean(profile?.isSuperAdmin),
      },
    ];
    return raw.filter((item) => item.show);
  }, [isFa, sessions.length, members.length, roles.length, activeOrg?.capabilities, profile?.isSuperAdmin]);

  if (!activeOrg) return null;

  const checklistDoneCount = ['firstRoom', 'copyLink', 'deviceCheck', 'moderationCheck'].filter((k) => checklist[k]).length;

  return (
    <div className="relative min-h-[100dvh] flex bg-[var(--fv-canvas)] text-[var(--fv-ink)] overflow-x-clip">
      {/* Ambient Violet Dusk Orbs */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-0" aria-hidden="true">
        <div
          className="vd-orb-a absolute -top-24 start-[15%] w-[460px] h-[460px] rounded-full blur-[110px] opacity-40 dark:opacity-30"
          style={{ background: 'radial-gradient(circle, #935073 0%, transparent 72%)' }}
        />
        <div
          className="vd-orb-b absolute bottom-0 end-[6%] w-[520px] h-[520px] rounded-full blur-[130px] opacity-35 dark:opacity-25"
          style={{ background: 'radial-gradient(circle, #502D55 0%, transparent 74%)' }}
        />
        <div
          className="vd-orb-c hidden lg:block absolute top-[45%] start-[45%] w-[360px] h-[360px] rounded-full blur-[110px] opacity-30 dark:opacity-15"
          style={{ background: 'radial-gradient(circle, #F6DBC0 0%, transparent 70%)' }}
        />
      </div>

      {/* Desktop Custom Palette Scroll Sidebar */}
      <aside
        className={`relative z-20 hidden lg:flex shrink-0 flex-col sticky top-0 h-[100dvh] p-4 pe-0 transition-[width] duration-300 ${
          sidebarCollapsed ? 'w-[100px]' : 'w-[316px]'
        }`}
      >
        <PaletteScrollMenu
          items={dashScrollItems}
          groups={dashGroups}
          activeId={tab}
          onSelect={(id) => setTab(id as DashTab)}
          locale={locale}
          layoutIdPrefix="dashScrollDesktop"
          collapsed={sidebarCollapsed}
          searchable={!sidebarCollapsed}
          edgeToggle={{
            collapsed: sidebarCollapsed,
            onToggle: () => setSidebarCollapsed((v) => !v),
            label: isFa ? (sidebarCollapsed ? 'باز کردن منو' : 'جمع کردن منو') : sidebarCollapsed ? 'Expand menu' : 'Collapse menu',
          }}
          headerSlot={
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => navigate('/')}
                dir="ltr"
                aria-label={t.brand}
                className={`flex items-center gap-2.5 cursor-pointer group min-w-0 ${sidebarCollapsed ? 'mx-auto' : ''}`}
              >
                <VornLogoIcon size="sm" />
                {!sidebarCollapsed && (
                  <span className="font-vorn-wordmark text-[28px] leading-none group-hover:opacity-85 transition-opacity truncate">
                    {t.brand}
                  </span>
                )}
              </button>

              {!sidebarCollapsed && (
                <div className="p-3 rounded-[20px] fv-glass-blue space-y-2">
                  <div className="flex items-center gap-2.5">
                    {activeOrg.logoUrl ? (
                      <img
                        src={activeOrg.logoUrl}
                        alt={activeOrg.name}
                        className="w-9 h-9 rounded-[10px] object-cover border border-[var(--fv-border)] shrink-0"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-[10px] vd-btn-primary flex items-center justify-center font-bold text-sm shrink-0">
                        {activeOrg.name.slice(0, 1)}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <select
                        aria-label="Active workspace"
                        value={activeOrg.id}
                        onChange={(e) => setActiveOrgId(e.target.value)}
                        className="w-full bg-transparent text-xs font-semibold truncate focus:outline-none cursor-pointer"
                      >
                        {organizations.map((o) => (
                          <option key={o.id} value={o.id} className="text-slate-900">
                            {o.name}
                          </option>
                        ))}
                      </select>
                      <div className="text-[11px] text-[var(--fv-muted)] truncate">
                        {isFa ? `${activeOrg.roleNameFa} · ${activeOrg.planNameFa}` : `${activeOrg.roleNameEn} · ${activeOrg.planNameEn}`}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-[var(--fv-border)]">
                    {hasCap(CAPABILITIES.ORG_SETTINGS) && (
                      <label className="text-[#502D55] dark:text-[#F6DBC0] font-medium hover:underline cursor-pointer">
                        {isFa ? 'لوگو رو عوض کن' : 'Upload logo'}
                        <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
                      </label>
                    )}
                    <button
                      type="button"
                      onClick={() => setNewOrgModal(true)}
                      className="text-[#935073] dark:text-[#F6DBC0] font-medium hover:underline cursor-pointer"
                    >
                      {isFa ? '+ فضای تازه' : '+ New org'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          }
          footerSlot={
            <div className="space-y-2.5">
              {!sidebarCollapsed && (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex rounded-[10px] p-0.5 fv-glass-blue">
                      {[
                        { id: 'light', icon: Sun },
                        { id: 'dark', icon: Moon },
                        { id: 'system', icon: Monitor },
                      ].map((m) => {
                        const MIcon = m.icon;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => setTheme(m.id as any)}
                            className={`p-1.5 rounded-[8px] cursor-pointer transition-colors ${
                              theme === m.id ? 'bg-white/90 dark:bg-[#502D55] shadow-sm' : 'text-[var(--fv-muted)]'
                            }`}
                          >
                            <MIcon className="w-3.5 h-3.5" />
                          </button>
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      onClick={() => setLocale(isFa ? 'en' : 'fa')}
                      className="px-2.5 py-1.5 rounded-[10px] fv-glass-blue text-xs inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Globe className="w-3.5 h-3.5 text-[#935073] dark:text-[#F6DBC0]" />
                      <span>{isFa ? 'EN' : 'FA'}</span>
                    </button>
                  </div>
                  <PerformanceModeSelect />
                </>
              )}
              <button
                type="button"
                onClick={signOut}
                aria-label={isFa ? 'خروج' : 'Sign Out'}
                className="w-full h-9 px-3 rounded-[10px] text-xs font-medium text-rose-600 dark:text-rose-300 hover:bg-rose-500/10 flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" />
                {!sidebarCollapsed && <span>{isFa ? 'خروج' : 'Sign Out'}</span>}
              </button>
            </div>
          }
        />
      </aside>

      {/* Tablet Slide-over Drawer (sm -> lg) */}
      {mobileDrawerOpen && (
        <div
          onClick={() => setMobileDrawerOpen(false)}
          className="fixed inset-0 z-50 bg-[#160A1A]/60 backdrop-blur-sm lg:hidden flex"
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            className="vd-island w-80 max-w-[86vw] m-3 h-[calc(100%-1.5rem)] flex flex-col p-3.5"
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--fv-border)]">
              <div className="flex items-center gap-2.5">
                <VornLogoIcon size="sm" />
                <div>
                  <div dir="ltr" className="font-vorn-wordmark text-2xl leading-none">{t.brand}</div>
                  <div className="text-[11px] font-semibold text-[#935073] dark:text-[#F6DBC0]">{activeOrg.name}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                className="h-9 w-9 rounded-[10px] fv-solid-panel inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto fv-palette-scroll py-3 space-y-4">
              {dashGroups.map((grp) => {
                const groupItems = dashScrollItems.filter((i) => i.groupId === grp.id);
                if (groupItems.length === 0) return null;
                return (
                  <div key={grp.id} className="space-y-1">
                    <div className="px-2 text-[11px] font-bold text-[#935073] dark:text-[#F6DBC0]">{grp.label}</div>
                    {groupItems.map((item) => {
                      const Icon = item.icon;
                      const active = tab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setTab(item.id as DashTab);
                            setMobileDrawerOpen(false);
                          }}
                          className={`w-full min-h-[44px] px-3 rounded-[12px] text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer ${
                            active ? 'vd-btn-primary' : 'hover:bg-[#502D55]/10 dark:hover:bg-[#F6DBC0]/10'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 truncate">
                            <Icon className="w-4 h-4 shrink-0" />
                            <span className="truncate">{item.label}</span>
                          </span>
                          {item.badge !== undefined && <span className="font-mono-tabular text-[11px]">{item.badge}</span>}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
            <div className="pt-3 border-t border-[var(--fv-border)] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setLocale(isFa ? 'en' : 'fa')}
                  className="h-9 px-3 rounded-[10px] fv-solid-panel text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>{isFa ? 'English' : 'فارسی'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setNewOrgModal(true)}
                  className="h-9 px-3 rounded-[10px] fv-solid-panel text-xs font-medium cursor-pointer"
                >
                  {isFa ? '+ فضای تازه' : '+ New Org'}
                </button>
              </div>
              <button
                type="button"
                onClick={signOut}
                className="w-full h-10 rounded-[11px] bg-rose-600/12 text-rose-600 dark:text-rose-300 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>{isFa ? 'خروج' : 'Sign Out'}</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="relative z-10 flex-1 min-w-0 flex flex-col">
        {/* Top Workspace Header */}
        <header className="vd-float-bar sticky top-[max(1rem,env(safe-area-inset-top))] z-20 mx-4 sm:mx-6 lg:mx-8 mt-[max(1rem,env(safe-area-inset-top))] min-h-16 px-3 sm:px-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Open menu"
              className="lg:hidden h-10 w-10 rounded-[11px] fv-solid-panel inline-flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => navigate('/')}
              dir="ltr"
              className="lg:hidden inline-flex items-center gap-2 shrink-0 cursor-pointer"
            >
              <VornLogoIcon size="xs" />
              <span className="font-vorn-wordmark text-[24px] leading-none">{t.brand}</span>
            </button>
            <span className="text-sm font-semibold truncate hidden sm:inline">{activeOrg.name}</span>
            <span className="text-xs text-[var(--fv-muted)] hidden md:inline truncate">
              · {profile?.displayName}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {(profile?.isSuperAdmin || (profile?.platformPermissions?.length ?? 0) > 0) && (
              <button
                type="button"
                onClick={() => navigate('/super-admin')}
                className="h-10 px-3 rounded-[12px] fv-solid-panel text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer hover:border-[var(--fv-accent)]"
              >
                <Shield className="w-3.5 h-3.5 text-[#935073]" />
                <span className="hidden sm:inline">{isFa ? 'پنل مدیر کل' : 'Super Admin'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setAccountOpen(true)}
              className="h-10 px-3 rounded-[12px] fv-solid-panel text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer hover:border-[var(--fv-accent)]"
            >
              <KeyRound className="w-3.5 h-3.5 text-[#935073]" />
              <span className="hidden sm:inline">{isFa ? 'حساب کاربری' : 'Account'}</span>
            </button>
            {hasCap(CAPABILITIES.SESSION_CREATE) && (
              <motion.button
                type="button"
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.97 }}
                onClick={() => setShowCreateSession(true)}
                className="h-10 px-3.5 sm:px-5 rounded-[12px] vd-btn-primary text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 sm:gap-2 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>{t.startSession}</span>
              </motion.button>
            )}
          </div>
        </header>

        {/* Mobile/Tablet Palette Scroll Ribbon + Mobile Bottom Bar */}
        <div className="lg:hidden px-4 pt-3">
          <PaletteScrollMenu
            items={dashScrollItems}
            groups={dashGroups}
            activeId={tab}
            onSelect={(id) => setTab(id as DashTab)}
            locale={locale}
            layoutIdPrefix="dashScrollMobile"
            mobilePrimaryIds={['sessions', 'members', 'attendance', 'billing']}
          />
        </div>

        <main className="flex-1 p-4 sm:p-8 pb-24 sm:pb-10 fv-page-container space-y-6">
          <AnimatePresence>
            {notice && (
              <motion.div
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                className="fv-glass-blue rounded-[14px] p-3.5 text-sm font-medium"
              >
                {notice}
              </motion.div>
            )}
            {errorMsg && (
              <motion.div
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                className="rounded-[14px] p-3.5 bg-rose-500/15 border border-rose-400/40 text-sm text-rose-700 dark:text-rose-200 backdrop-blur-md"
              >
                {errorMsg}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Onboarding Checklist when incomplete */}
          {checklistDoneCount < 4 && tab === 'sessions' && (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              className="fv-glass rounded-[20px] p-5 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold">
                  {isFa ? 'با چهار قدم راه بیفت' : 'Quick-Start Checklist'}
                </h2>
                <span className="text-xs font-mono-tabular text-[#935073] dark:text-[#F6DBC0] font-semibold">
                  {formatNumber(checklistDoneCount, locale)} / {formatNumber(4, locale)}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                {[
                  { key: 'firstRoom', labelFa: '۱. اولین اتاقت رو بساز', labelEn: '1. Create first room', action: () => setShowCreateSession(true) },
                  { key: 'copyLink', labelFa: '۲. لینک دعوت رو کپی کن', labelEn: '2. Copy invite link', action: () => sessions[0] && handleCopyRoomLink(sessions[0].id) },
                  { key: 'deviceCheck', labelFa: '۳. صدا و تصویرت رو تست کن', labelEn: '3. Test camera & mic', action: () => { markChecklist('deviceCheck'); sessions[0] && navigate(`/room/${sessions[0].id}`); } },
                  { key: 'moderationCheck', labelFa: '۴. دسترسی‌ها رو ببین', labelEn: '4. Review roles', action: () => { markChecklist('moderationCheck'); setTab('roles'); } },
                ].map((step) => (
                  <button
                    key={step.key}
                    type="button"
                    onClick={step.action}
                    className={`p-3 rounded-[12px] border text-start flex items-center justify-between gap-2 cursor-pointer transition-all ${
                      checklist[step.key]
                        ? 'bg-emerald-500/15 border-emerald-400/40'
                        : 'fv-glass-blue hover:border-[var(--fv-border-strong)]'
                    }`}
                  >
                    <span>{isFa ? step.labelFa : step.labelEn}</span>
                    {checklist[step.key] && <Check className="w-4 h-4 text-emerald-500 shrink-0" />}
                  </button>
                ))}
              </div>
            </motion.div>
          )}

          <AnimatePresence mode="wait">
            {/* TAB 1: SESSIONS */}
            {tab === 'sessions' && (
              <motion.div
                key="tab-sessions"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22 }}
                className="space-y-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h1 className="text-xl font-bold">{isFa ? 'جلسه‌ها' : 'Instant Sessions'}</h1>
                  <span className="text-xs text-[var(--fv-muted)]">{t.capacityLimitNote}</span>
                </div>

                {sessions.length === 0 ? (
                  <div className="fv-glass rounded-[22px] p-10 text-center space-y-4">
                    <Video className="w-10 h-10 text-[#935073] dark:text-[#F6DBC0] mx-auto" />
                    <h3 className="text-lg font-semibold">
                      {isFa ? 'هنوز جلسه‌ای نساختی' : 'No live sessions yet'}
                    </h3>
                    <p className="text-sm text-[var(--fv-muted)] max-w-md mx-auto">
                      {isFa
                        ? 'روی «یه جلسه بساز» بزن تا اولین اتاقت آماده بشه. دو دقیقه بیشتر طول نمی‌کشه.'
                        : 'Launch your first online class, webinar, or meeting immediately.'}
                    </p>
                    {hasCap(CAPABILITIES.SESSION_CREATE) && (
                      <button
                        type="button"
                        onClick={() => setShowCreateSession(true)}
                        className="h-11 px-6 rounded-[12px] vd-btn-primary text-sm font-semibold cursor-pointer"
                      >
                        {t.startSession}
                      </button>
                    )}
                  </div>
                ) : (
                  <>
                    {/* Mobile Cards (< md) */}
                    <div className="md:hidden space-y-3">
                      {sessions.map((s) => (
                        <div key={s.id} className="fv-glass rounded-[18px] p-4 space-y-3 text-xs">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-bold text-sm truncate">{s.title}</div>
                              <div className="text-[11px] text-[var(--fv-muted)] font-mono-tabular">
                                {s.template} · {s.joinPolicy} · {formatNumber(s.participantCount ?? 0, locale)}/{formatNumber(s.maxParticipants, locale)}
                              </div>
                            </div>
                            <span className={s.status === 'active' ? 'text-emerald-600 font-semibold shrink-0' : 'text-[var(--fv-muted)] shrink-0'}>
                              {s.status === 'active' ? (isFa ? 'باز' : 'Active') : isFa ? 'بسته' : 'Closed'}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {s.status === 'active' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => navigate(`/room/${s.id}`)}
                                  className="h-9 px-3 rounded-[9px] vd-btn-primary font-semibold cursor-pointer"
                                >
                                  {t.joinRoom}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleCopyRoomLink(s.id)}
                                  className="h-9 px-2.5 rounded-[9px] fv-glass-blue inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openInvites(s.id)}
                                  className="h-9 px-2.5 rounded-[9px] fv-glass-blue cursor-pointer"
                                >
                                  {isFa ? 'دعوت' : 'Invites'}
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => openTicketing(s.id)}
                              className="h-9 px-2.5 rounded-[9px] fv-glass-blue inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Ticket className="w-3.5 h-3.5 text-[#935073] dark:text-[#F6DBC0]" />
                              <span>{isFa ? 'بلیط' : 'Tickets'}</span>
                            </button>
                            {s.status === 'active' && hasCap(CAPABILITIES.SESSION_END) && (
                              <button
                                type="button"
                                onClick={() => setCloseTargetId(s.id)}
                                className="h-9 px-2.5 rounded-[9px] text-rose-600 border border-rose-400/40 cursor-pointer"
                              >
                                {isFa ? 'بستن' : 'Close'}
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Desktop Table (>= md) */}
                    <div className="hidden md:block fv-glass rounded-[20px] overflow-x-auto fv-palette-scroll">
                      <table className="w-full text-sm text-start">
                        <thead className="border-b border-[var(--fv-border)] text-xs text-[var(--fv-muted)]">
                          <tr>
                            <th className="p-4 text-start">{isFa ? 'عنوان' : 'Title'}</th>
                            <th className="p-4 text-start">{isFa ? 'نوع / ورود' : 'Template / Policy'}</th>
                            <th className="p-4 text-start">{isFa ? 'وضعیت' : 'Status'}</th>
                            <th className="p-4 text-start">{isFa ? 'شروع' : 'Started'}</th>
                            <th className="p-4 text-end">{isFa ? 'کارها' : 'Actions'}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--fv-border)]">
                          {sessions.map((s) => (
                            <tr key={s.id} className="hover:bg-[var(--fv-glass-secondary)] transition-colors">
                              <td className="p-4">
                                <div className="font-semibold flex flex-wrap items-center gap-2">
                                  <span>{s.title}</span>
                                  {s.publicRegistrationEnabled && (
                                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-[7px] bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-400/30">
                                      {isFa ? 'ثبت‌نام عمومی' : 'Public Reg'}
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs text-[var(--fv-muted)] font-mono-tabular mt-0.5">
                                  {s.id.slice(0, 8)} · {formatNumber(s.participantCount ?? 0, locale)} / {formatNumber(s.maxParticipants, locale)}
                                  {(s.registrationCount ?? 0) > 0 &&
                                    ` · ${formatNumber(s.registrationCount ?? 0, locale)} ${isFa ? 'بلیط' : 'tickets'}`}
                                </div>
                              </td>
                              <td className="p-4 text-xs">
                                <span>{s.template}</span>
                                <span className="mx-1.5">·</span>
                                <span>{s.joinPolicy}</span>
                              </td>
                              <td className="p-4 text-xs font-medium">
                                {s.status === 'active' ? (
                                  <span className="text-emerald-600 dark:text-emerald-400">
                                    ● {isFa ? 'باز' : 'Active'}
                                  </span>
                                ) : (
                                  <span className="text-[var(--fv-muted)]">
                                    ■ {isFa ? 'بسته' : 'Closed'}
                                  </span>
                                )}
                              </td>
                              <td className="p-4 text-xs font-mono-tabular">
                                {formatDateTime(s.scheduledFor || s.startedAt, locale)}
                              </td>
                              <td className="p-4">
                                <div className="flex flex-wrap items-center justify-end gap-1.5">
                                  {s.status === 'active' && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => navigate(`/room/${s.id}`)}
                                        className="h-8 px-3 rounded-[9px] vd-btn-primary text-xs font-medium cursor-pointer"
                                      >
                                        {t.joinRoom}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleCopyRoomLink(s.id)}
                                        title={isFa ? 'لینک ورود رو کپی کن' : 'Copy room link'}
                                        className="h-8 px-2.5 rounded-[9px] fv-glass-blue text-xs inline-flex items-center gap-1 cursor-pointer"
                                      >
                                        <Copy className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => openInvites(s.id)}
                                        className="h-8 px-2.5 rounded-[9px] fv-glass-blue text-xs cursor-pointer"
                                      >
                                        {isFa ? 'دعوت' : 'Invites'}
                                      </button>
                                    </>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => openTicketing(s.id)}
                                    className="h-8 px-2.5 rounded-[9px] fv-glass-blue text-xs inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Ticket className="w-3.5 h-3.5 text-[#935073] dark:text-[#F6DBC0]" />
                                    <span>{isFa ? 'بلیط و ثبت‌نام' : 'Tickets'}</span>
                                  </button>
                                  {s.status === 'active' && s.publicRegistrationEnabled && (
                                    <button
                                      type="button"
                                      onClick={() => handleCopyPublicRegLink(s.id)}
                                      title={isFa ? 'کپی لینک ثبت‌نام عمومی' : 'Copy public registration link'}
                                      className="h-8 px-2 rounded-[9px] fv-glass-blue text-xs inline-flex items-center cursor-pointer"
                                    >
                                      <ExternalLink className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  {s.status === 'active' && hasCap(CAPABILITIES.SESSION_END) && (
                                    <button
                                      type="button"
                                      onClick={() => setCloseTargetId(s.id)}
                                      className="h-8 px-2.5 rounded-[9px] text-rose-600 dark:text-rose-300 border border-rose-400/40 text-xs cursor-pointer hover:bg-rose-500/10"
                                    >
                                      {isFa ? 'بستن' : 'Close'}
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </motion.div>
            )}

            {/* TAB 2: MEMBERS & BULK IMPORT */}
            {tab === 'members' && (
              <motion.div
                key="tab-members"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22 }}
                className="space-y-6"
              >
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {hasCap(CAPABILITIES.MEMBER_INVITE) && (
                    <form onSubmit={handleAddMember} className="fv-glass rounded-[20px] p-5 space-y-3">
                      <h2 className="text-base font-bold">{isFa ? 'یه عضو جدید دعوت کن' : 'Invite Member'}</h2>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          required
                          type="email"
                          value={memberEmail}
                          onChange={(e) => setMemberEmail(e.target.value)}
                          placeholder={isFa ? 'ایمیل' : 'Member email'}
                          className="h-10 px-3 rounded-[10px] vd-surface-input text-sm"
                        />
                        <input
                          value={memberName}
                          onChange={(e) => setMemberName(e.target.value)}
                          placeholder={isFa ? 'نام' : 'Display name'}
                          className="h-10 px-3 rounded-[10px] vd-surface-input text-sm"
                        />
                      </div>
                      <div className="flex items-center gap-3">
                        <select
                          value={memberRoleId}
                          onChange={(e) => setMemberRoleId(e.target.value)}
                          className="flex-1 h-10 px-3 rounded-[10px] vd-surface-input text-sm"
                        >
                          {roles.map((r) => (
                            <option key={r.id} value={r.id}>
                              {isFa ? r.nameFa : r.nameEn}
                            </option>
                          ))}
                        </select>
                        <button
                          type="submit"
                          className="h-10 px-5 rounded-[10px] vd-btn-primary text-sm font-semibold cursor-pointer"
                        >
                          {isFa ? 'افزودن' : 'Invite'}
                        </button>
                      </div>
                    </form>
                  )}

                  {hasCap(CAPABILITIES.MEMBER_INVITE) && (
                    <div className="fv-glass rounded-[20px] p-5 space-y-3">
                      <div className="flex items-center justify-between">
                        <h2 className="text-base font-bold">{isFa ? 'چندتا عضو رو یه‌جا اضافه کن' : 'Bulk CSV / XLSX Import'}</h2>
                        <label className="px-3 py-1.5 rounded-[9px] fv-glass-blue text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer">
                          <Upload className="w-3.5 h-3.5" />
                          <span>{isFa ? 'انتخاب فایل' : 'Upload File'}</span>
                          <input
                            type="file"
                            accept=".csv,.xlsx"
                            onChange={(e) => e.target.files?.[0] && handlePreviewCsv(e.target.files[0])}
                            className="hidden"
                          />
                        </label>
                      </div>
                      <textarea
                        rows={2}
                        value={csvPaste}
                        onChange={(e) => setCsvPaste(e.target.value)}
                        placeholder="ali@example.com,Ali Rezaei,09120000000,math|cohort1"
                        className="w-full p-2.5 rounded-[10px] vd-surface-input text-xs font-mono-tabular"
                      />
                      <button
                        type="button"
                        onClick={() => handlePreviewCsv()}
                        className="h-9 px-4 rounded-[9px] vd-btn-primary text-xs font-semibold cursor-pointer"
                      >
                        {isFa ? 'اول ردیف‌ها رو چک کن' : 'Validate & Preview Rows'}
                      </button>
                    </div>
                  )}
                </div>

                {importPreview && (
                  <div className="fv-glass rounded-[20px] p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold">{isFa ? 'پیش‌نمایش اعضا' : 'Validation Preview Before Commit'}</h3>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setImportPreview(null)}
                          className="px-3 py-1.5 rounded-[8px] text-xs fv-glass-blue cursor-pointer"
                        >
                          {isFa ? 'بستن' : 'Cancel'}
                        </button>
                        <button
                          type="button"
                          onClick={handleCommitImport}
                          className="px-4 py-1.5 rounded-[8px] text-xs vd-btn-primary font-semibold cursor-pointer"
                        >
                          {isFa ? 'تأیید و ثبت' : 'Commit Valid Rows'}
                        </button>
                      </div>
                    </div>
                    <div className="max-h-48 overflow-y-auto text-xs space-y-1">
                      {importPreview.map((r) => (
                        <div key={r.rowIndex} className="flex items-center justify-between py-1 border-b border-[var(--fv-border)]">
                          <span>{r.email || '(empty)'} · {r.displayName}</span>
                          <span className={r.valid ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}>
                            {r.valid ? (isFa ? 'معتبر' : 'Valid') : r.issue}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="fv-glass rounded-[20px] p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-base font-bold">{isFa ? 'اعضا و نقش‌هاشون' : 'Organization Members & Role Assignment'}</h2>
                    <input
                      value={memberFilter}
                      onChange={(e) => setMemberFilter(e.target.value)}
                      placeholder={isFa ? 'جستجو...' : 'Filter by name or email...'}
                      className="h-9 px-3 rounded-[9px] vd-surface-input text-xs"
                    />
                  </div>

                  {/* Mobile Member Cards (< md) */}
                  <div className="md:hidden space-y-2.5">
                    {members
                      .filter((m) =>
                        !memberFilter.trim() ||
                        m.invitedEmail.toLowerCase().includes(memberFilter.toLowerCase()) ||
                        (m.displayName || '').toLowerCase().includes(memberFilter.toLowerCase()),
                      )
                      .map((m) => (
                        <div key={m.id} className="p-3.5 rounded-[14px] fv-glass-blue space-y-2.5 text-xs">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-bold truncate">{m.displayName || m.invitedEmail}</div>
                              <div className="text-[11px] text-[var(--fv-muted)] truncate">{m.invitedEmail}</div>
                            </div>
                            <span className="font-mono-tabular shrink-0">{m.status}</span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            {hasCap(CAPABILITIES.MEMBER_MANAGE) && m.roleKey !== 'org_owner' ? (
                              <select
                                aria-label="Member role"
                                value={m.roleId || ''}
                                onChange={(e) => void handleUpdateMemberRole(m.id, e.target.value)}
                                className="flex-1 h-9 px-2.5 rounded-[9px] vd-surface-input text-xs"
                              >
                                {roles
                                  .filter((r) => r.key !== 'org_owner')
                                  .map((r) => (
                                    <option key={r.id} value={r.id}>
                                      {isFa ? r.nameFa : r.nameEn}
                                    </option>
                                  ))}
                              </select>
                            ) : (
                              <span className="font-semibold text-[#502D55] dark:text-[#F6DBC0]">
                                {isFa ? m.roleNameFa : m.roleNameEn}
                              </span>
                            )}
                            {hasCap(CAPABILITIES.MEMBER_MANAGE) && m.roleKey !== 'org_owner' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await authFetch(`/api/orgs/${activeOrg.id}/members/${m.id}`, { method: 'DELETE' });
                                  await loadTabData();
                                }}
                                className="h-9 px-3 rounded-[9px] text-rose-500 border border-rose-400/35 cursor-pointer"
                              >
                                {isFa ? 'حذف' : 'Remove'}
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                  </div>

                  {/* Desktop Member Table (>= md) */}
                  <div className="hidden md:block overflow-x-auto fv-palette-scroll">
                    <table className="w-full text-sm">
                      <thead className="border-b border-[var(--fv-border)] text-xs text-[var(--fv-muted)]">
                        <tr>
                          <th className="p-3 text-start">{isFa ? 'عضو' : 'Member'}</th>
                          <th className="p-3 text-start">{isFa ? 'نقش' : 'Role'}</th>
                          <th className="p-3 text-start">{isFa ? 'وضعیت' : 'Status'}</th>
                          <th className="p-3 text-end">{isFa ? 'حذف' : 'Action'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--fv-border)]">
                        {members
                          .filter((m) =>
                            !memberFilter.trim() ||
                            m.invitedEmail.toLowerCase().includes(memberFilter.toLowerCase()) ||
                            (m.displayName || '').toLowerCase().includes(memberFilter.toLowerCase()),
                          )
                          .map((m) => (
                            <tr key={m.id}>
                              <td className="p-3">
                                <div className="font-medium">{m.displayName || m.invitedEmail}</div>
                                <div className="text-xs text-[var(--fv-muted)]">{m.invitedEmail}</div>
                              </td>
                              <td className="p-3 text-xs">
                                {hasCap(CAPABILITIES.MEMBER_MANAGE) && m.roleKey !== 'org_owner' ? (
                                  <select
                                    aria-label="Member role"
                                    value={m.roleId || ''}
                                    onChange={(e) => void handleUpdateMemberRole(m.id, e.target.value)}
                                    className="h-9 px-2.5 rounded-[9px] vd-surface-input text-xs"
                                  >
                                    {roles
                                      .filter((r) => r.key !== 'org_owner')
                                      .map((r) => (
                                        <option key={r.id} value={r.id}>
                                          {isFa ? r.nameFa : r.nameEn}
                                        </option>
                                      ))}
                                  </select>
                                ) : (
                                  <span>{isFa ? m.roleNameFa : m.roleNameEn}</span>
                                )}
                              </td>
                              <td className="p-3 text-xs">{m.status}</td>
                              <td className="p-3 text-end">
                                {hasCap(CAPABILITIES.MEMBER_MANAGE) && m.roleKey !== 'org_owner' && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await authFetch(`/api/orgs/${activeOrg.id}/members/${m.id}`, { method: 'DELETE' });
                                      await loadTabData();
                                    }}
                                    className="text-xs text-rose-500 hover:underline cursor-pointer"
                                  >
                                    {isFa ? 'حذف' : 'Remove'}
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </motion.div>
            )}

            {/* TAB 3: ROLES & CUSTOM PERMISSION ENGINE */}
            {tab === 'roles' && (
              <motion.div
                key="tab-roles"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22 }}
                className="grid grid-cols-1 lg:grid-cols-12 gap-6"
              >
                <form onSubmit={handleSaveRole} className="lg:col-span-6 fv-glass rounded-[20px] p-5 sm:p-6 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-lg font-bold">
                      {editingRoleId
                        ? isFa ? `ویرایش نقش: ${customRoleNameFa}` : `Edit Role: ${customRoleNameEn || customRoleNameFa}`
                        : isFa ? 'یه نقش تازه بساز' : 'Create Custom Role'}
                    </h2>
                    {editingRoleId && (
                      <button
                        type="button"
                        onClick={resetRoleForm}
                        className="h-8 px-3 rounded-[9px] fv-solid-panel text-xs cursor-pointer"
                      >
                        {isFa ? 'انصراف از ویرایش' : 'New Role'}
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      required
                      disabled={editingRoleIsSystem}
                      value={customRoleNameFa}
                      onChange={(e) => setCustomRoleNameFa(e.target.value)}
                      placeholder={isFa ? 'نام فارسی نقش (مثلا: پشتیبان)' : 'Role title FA'}
                      className="w-full h-11 px-4 rounded-[12px] vd-surface-input text-sm disabled:opacity-65"
                    />
                    <input
                      disabled={editingRoleIsSystem}
                      dir="ltr"
                      value={customRoleNameEn}
                      onChange={(e) => setCustomRoleNameEn(e.target.value)}
                      placeholder="English Title (optional)"
                      className="w-full h-11 px-4 rounded-[12px] vd-surface-input text-sm disabled:opacity-65"
                    />
                  </div>

                  {editingRoleIsSystem && (
                    <div className="text-xs text-[var(--fv-muted)]">
                      {isFa
                        ? 'دسترسی‌های نقش‌های پیش‌فرض رو می‌تونی عوض کنی؛ فقط اسمشون ثابته.'
                        : 'Built-in role titles are fixed, while their capabilities can be customized.'}
                    </div>
                  )}

                  <div className="space-y-4 max-h-80 overflow-y-auto fv-palette-scroll pe-2">
                    {PERMISSION_GROUPS.map((grp) => (
                      <div key={grp.id} className="space-y-2">
                        <div className="text-xs font-bold text-[#935073] dark:text-[#F6DBC0]">{isFa ? grp.labelFa : grp.labelEn}</div>
                        <div className="grid grid-cols-1 gap-1.5">
                          {grp.items.map((cap) => {
                            const checked = customRoleCaps.includes(cap.key);
                            return (
                              <label key={cap.key} className="flex items-center gap-2 text-xs cursor-pointer py-0.5">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setCustomRoleCaps((prev) =>
                                      checked ? prev.filter((c) => c !== cap.key) : [...prev, cap.key],
                                    )
                                  }
                                />
                                <span>{isFa ? cap.labelFa : cap.labelEn}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>

                  <button
                    type="submit"
                    disabled={roleSaving || editingRoleKey === 'org_owner'}
                    className="h-11 px-6 rounded-[12px] vd-btn-primary text-sm font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {roleSaving
                      ? isFa ? 'دارم ذخیره می‌کنم…' : 'Saving...'
                      : editingRoleId
                        ? isFa ? 'ذخیره تغییرات نقش' : 'Update Role Capabilities'
                        : isFa ? 'ذخیره نقش جدید' : 'Save Custom Role'}
                  </button>
                </form>

                <div className="lg:col-span-6 space-y-3">
                  {roles.map((r) => {
                    const isSelected = editingRoleId === r.id;
                    return (
                      <div
                        key={r.id}
                        className={`fv-glass rounded-[16px] p-4 flex items-center justify-between gap-3 transition-all ${
                          isSelected ? 'ring-2 ring-[#935073] dark:ring-[#F6DBC0]' : ''
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-sm truncate">{isFa ? r.nameFa : r.nameEn}</div>
                          <div className="text-xs text-[var(--fv-muted)] font-mono-tabular">
                            {formatNumber(r.capabilities?.length || 0, locale)} {isFa ? 'دسترسی' : 'capabilities'} ·{' '}
                            {r.isSystem ? (isFa ? 'پیش‌فرض' : 'Built-in') : isFa ? 'سفارشی' : 'Custom'}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {r.key !== 'org_owner' && (
                            <button
                              type="button"
                              onClick={() => startEditRole(r)}
                              className="h-9 px-3 rounded-[9px] fv-solid-panel text-xs font-medium inline-flex items-center gap-1 cursor-pointer hover:border-[var(--fv-accent)]"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              <span>{isFa ? 'ویرایش' : 'Edit'}</span>
                            </button>
                          )}
                          {!r.isSystem && (
                            <button
                              type="button"
                              onClick={async () => {
                                setErrorMsg(null);
                                const resp = await authFetch(`/api/orgs/${activeOrg.id}/roles/${r.id}`, { method: 'DELETE' });
                                const d = await resp.json();
                                if (!resp.ok) {
                                  setErrorMsg(d.error || 'Cannot delete role');
                                  return;
                                }
                                if (editingRoleId === r.id) resetRoleForm();
                                await loadTabData();
                                setNotice(isFa ? 'نقش حذف شد.' : 'Role deleted.');
                                setTimeout(() => setNotice(null), 3000);
                              }}
                              aria-label="Delete role"
                              className="h-9 w-9 text-rose-500 hover:bg-rose-500/10 rounded-[9px] inline-flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </motion.div>
            )}

            {/* TAB 4: ATTENDANCE & BASIC REPORTING */}
            {tab === 'attendance' && (
              <motion.div
                key="tab-attendance"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22 }}
                className="space-y-6"
              >
                <div className="fv-glass rounded-[20px] p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-bold">
                      {isFa ? 'حضور تو جلسه‌ها' : 'Organization Attendance Overview'}
                    </h2>
                    <span className="text-xs text-[var(--fv-muted)]">
                      {isFa ? 'فقط بر اساس زمان اتصال؛ هیچ تحلیل چهره‌ای در کار نیست' : 'Connection duration only; no gaze scoring'}
                    </span>
                  </div>
                  {attendanceOverview.length === 0 ? (
                    <div className="text-sm text-[var(--fv-muted)]">{isFa ? 'هنوز آماری ثبت نشده. بعد از اولین جلسه اینجا پر می‌شه.' : 'No session attendance recorded yet.'}</div>
                  ) : (
                    <svg viewBox="0 0 640 160" className="w-full h-40">
                      <defs>
                        <pattern id="fvStripe" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                          <line x1="0" y1="0" x2="0" y2="6" stroke="#935073" strokeWidth="2.5" strokeOpacity="0.6" />
                        </pattern>
                      </defs>
                      {attendanceOverview.slice(0, 8).map((s, idx) => {
                        const maxCount = Math.max(1, ...attendanceOverview.map((x) => x.attendeeCount || 1));
                        const barH = Math.max(12, Math.round(((s.attendeeCount || 0) / maxCount) * 95));
                        const x = 20 + idx * 76;
                        return (
                          <g key={s.sessionId} onClick={() => loadSessionAttendance(s.sessionId)} className="cursor-pointer">
                            <rect x={x} y={115 - barH} width="44" height={barH} rx="6" fill="url(#fvStripe)" stroke="#935073" strokeWidth="1.5" />
                            <text x={x + 22} y={108 - barH} textAnchor="middle" fontSize="11" fill="currentColor">
                              {s.attendeeCount}
                            </text>
                            <text x={x + 22} y={136} textAnchor="middle" fontSize="10" fill="currentColor">
                              {s.title.slice(0, 9)}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  )}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  <div className="lg:col-span-5 fv-glass rounded-[20px] p-4 space-y-2">
                    <h3 className="text-sm font-bold px-2">{isFa ? 'یه جلسه انتخاب کن' : 'Select Session'}</h3>
                    {attendanceOverview.map((s) => (
                      <button
                        key={s.sessionId}
                        type="button"
                        onClick={() => loadSessionAttendance(s.sessionId)}
                        className={`w-full p-3 rounded-[12px] text-start border cursor-pointer transition-colors ${
                          selectedSessionId === s.sessionId
                            ? 'fv-glass-blue border-[#935073]'
                            : 'border-transparent hover:bg-[var(--fv-glass-secondary)]'
                        }`}
                      >
                        <div className="font-semibold text-sm">{s.title}</div>
                        <div className="text-xs text-[var(--fv-muted)] font-mono-tabular">
                          {formatNumber(s.attendeeCount, locale)} {isFa ? 'نفر' : 'attendees'} · {formatDuration(s.totalDurationSeconds, locale)}
                        </div>
                      </button>
                    ))}
                  </div>

                  <div className="lg:col-span-7 fv-glass rounded-[20px] p-5 space-y-4">
                    {selectedSessionId ? (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-sm font-bold">{isFa ? 'جزئیات حضور' : 'Participant Presence'}</h3>
                          {hasCap(CAPABILITIES.ATTENDANCE_EXPORT) && (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => downloadAttendanceFile(selectedSessionId, 'csv')}
                                className="px-3 py-1.5 rounded-[9px] fv-glass-blue text-xs inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5" /> CSV
                              </button>
                              <button
                                type="button"
                                onClick={() => downloadAttendanceFile(selectedSessionId, 'xlsx')}
                                className="px-3 py-1.5 rounded-[9px] fv-glass-blue text-xs inline-flex items-center gap-1 cursor-pointer"
                              >
                                <FileSpreadsheet className="w-3.5 h-3.5" /> XLSX
                              </button>
                              <button
                                type="button"
                                onClick={() => window.print()}
                                className="px-3 py-1.5 rounded-[9px] fv-glass-blue text-xs cursor-pointer"
                              >
                                {isFa ? 'چاپ' : 'Print'}
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="space-y-3">
                          {attendanceRows.map((row) => (
                            <div key={row.participantKey} className="p-3.5 rounded-[12px] fv-glass-blue space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <div>
                                  <span className="font-semibold text-sm">{row.displayName}</span>
                                  <span className="text-xs text-[var(--fv-muted)] mx-2">
                                    ({row.role}{row.isGuest ? (isFa ? ' · مهمان' : ' · Guest') : ''})
                                  </span>
                                </div>
                                <div className="flex items-center gap-2">
                                  <span className="text-xs font-mono-tabular font-bold text-[#935073] dark:text-[#F6DBC0]">
                                    {formatDuration(row.finalDurationSeconds, locale)}
                                  </span>
                                  {hasCap(CAPABILITIES.ATTENDANCE_CORRECT) && (
                                    <button
                                      type="button"
                                      onClick={() => setCorrectTarget(row)}
                                      className="text-xs text-[#502D55] dark:text-[#F6DBC0] hover:underline cursor-pointer"
                                    >
                                      {isFa ? 'ویرایش' : 'Correct'}
                                    </button>
                                  )}
                                </div>
                              </div>
                              <div className="text-[11px] text-[var(--fv-muted)] font-mono-tabular">
                                {isFa ? 'وصل مجدد:' : 'Reconnects:'} {formatNumber(row.reconnectCount, locale)} · {isFa ? 'تعداد ورود:' : 'Segments:'} {formatNumber(row.segments.length, locale)}
                                {row.corrections.length > 0 && ` · ${isFa ? 'تغییر:' : 'Correction:'} ${Math.round(row.correctionSeconds / 60)}m`}
                              </div>
                            </div>
                          ))}
                        </div>
                      </>
                    ) : (
                      <div className="text-sm text-[var(--fv-muted)]">
                        {isFa ? 'یه جلسه رو انتخاب کن تا جزئیات حضورش رو ببینی.' : 'Select a session to inspect attendance details.'}
                      </div>
                    )}
                  </div>
                </div>
              </motion.div>
            )}

            {/* TAB 5: RECORDINGS & AI ARCHIVE */}
            {tab === 'recordings' && (
              <motion.div
                key="tab-recordings"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22 }}
                className="space-y-8"
              >
                {hasCap(CAPABILITIES.RECORDING_DOWNLOAD) && (
                  <div className="fv-glass rounded-[20px] p-6 space-y-4">
                    <h2 className="text-lg font-bold">{isFa ? 'فیلم جلسه‌های ضبط‌شده' : 'Manual Recordings Library'}</h2>
                    {recordings.length === 0 ? (
                      <p className="text-sm text-[var(--fv-muted)]">{isFa ? 'هنوز چیزی ضبط نشده. تو اتاق دکمه‌ی ضبط رو بزن، فیلمش همین‌جا میاد.' : 'No manual recordings saved yet.'}</p>
                    ) : (
                      <div className="space-y-3">
                        {recordings.map((rec) => (
                          <div key={rec.id} className="p-4 rounded-[14px] fv-glass-blue flex flex-wrap items-center justify-between gap-3">
                            <div>
                              <div className="font-semibold text-sm">{rec.sessionTitle}</div>
                              <div className="text-xs text-[var(--fv-muted)] font-mono-tabular">
                                {rec.status} · {formatDuration(rec.durationSeconds, locale)} · {formatDateTime(rec.createdAt, locale)}
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              {rec.status === 'ready' && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const r = await authFetch(`/api/orgs/${activeOrg.id}/recordings/${rec.id}/download-url`);
                                    const d = await r.json();
                                    if (d.url) {
                                      const a = document.createElement('a');
                                      a.href = d.url;
                                      const ext = rec.mimeType === 'video/webm' ? 'webm' : 'mp4';
                                      a.download = `recording-${rec.id}.${ext}`;
                                      a.click();
                                    }
                                  }}
                                  className="h-9 px-3 rounded-[9px] vd-btn-primary text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                  <span>{isFa ? 'دانلود MP4' : 'Download MP4'}</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={async () => {
                                  await authFetch(`/api/orgs/${activeOrg.id}/recordings/${rec.id}`, { method: 'DELETE' });
                                  await loadTabData();
                                }}
                                className="h-9 px-3 rounded-[9px] text-rose-500 border border-rose-400/40 text-xs cursor-pointer"
                              >
                                {isFa ? 'حذف' : 'Delete'}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {hasCap(CAPABILITIES.AI_VIEW) && (
                  <div className="fv-glass rounded-[20px] p-6 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-lg font-bold">{isFa ? 'متن و خلاصه‌ی جلسه‌ها' : 'AI Transcripts & Summaries'}</h2>
                        <p className="text-xs text-[var(--fv-muted)]">{t.aiMachineNotice}</p>
                      </div>
                      <div className="relative">
                        <Search className="w-4 h-4 text-[var(--fv-muted)] absolute top-2.5 start-3" />
                        <input
                          value={aiSearchQuery}
                          onChange={(e) => setAiSearchQuery(e.target.value)}
                          placeholder={isFa ? 'جستجو در متن...' : 'Search transcripts...'}
                          className="h-9 ps-9 pe-3 rounded-[9px] vd-surface-input text-xs"
                        />
                      </div>
                    </div>
                    <div className="space-y-3">
                      {aiArtifacts.map((art) => (
                        <div key={art.id} className="p-4 rounded-[14px] fv-glass-blue space-y-2">
                          <div className="flex items-center justify-between">
                            <div className="font-semibold text-sm">
                              {art.sessionTitle} · {art.artifactType} ({art.modelId})
                            </div>
                            {hasCap(CAPABILITIES.AI_DELETE) && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await authFetch(`/api/orgs/${activeOrg.id}/ai/${art.id}`, { method: 'DELETE' });
                                  await loadTabData();
                                }}
                                className="text-xs text-rose-500 hover:underline cursor-pointer"
                              >
                                {isFa ? 'حذف' : 'Delete'}
                              </button>
                            )}
                          </div>
                          <p className="text-xs text-[var(--fv-muted)] leading-relaxed">
                            {String(art.contentJson?.summary || art.contentJson?.fullText || '').slice(0, 320)}
                          </p>
                        </div>
                      ))}
                      {aiArtifacts.length === 0 && (
                        <p className="text-sm text-[var(--fv-muted)]">{isFa ? 'چیزی پیدا نشد.' : 'No AI artifacts found.'}</p>
                      )}
                    </div>
                  </div>
                )}
              </motion.div>
            )}

            {/* TAB 6: BILLING */}
            {tab === 'billing' && (
              <motion.div
                key="tab-billing"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22 }}
                className="space-y-6"
              >
                <div className="fv-glass rounded-[20px] p-5 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="text-xs text-[var(--fv-muted)]">{isFa ? 'پلن فعلی' : 'Current Active Plan'}</div>
                    <div className="text-xl font-bold">
                      {isFa ? billingData.currentPlan?.nameFa : billingData.currentPlan?.nameEn}
                    </div>
                  </div>
                  <div className="inline-flex p-1 rounded-[12px] fv-glass-blue">
                    <button
                      type="button"
                      onClick={() => setBillingPeriod('monthly')}
                      className={`px-3 py-1.5 rounded-[8px] text-xs cursor-pointer transition-colors ${billingPeriod === 'monthly' ? 'vd-btn-primary' : ''}`}
                    >
                      {t.monthly}
                    </button>
                    <button
                      type="button"
                      onClick={() => setBillingPeriod('annual')}
                      className={`px-3 py-1.5 rounded-[8px] text-xs cursor-pointer transition-colors ${billingPeriod === 'annual' ? 'vd-btn-primary' : ''}`}
                    >
                      {t.annual}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {billingData.plans.map((p) => {
                    const amount = billingPeriod === 'annual' ? p.annualToman : p.monthlyToman;
                    const isCurrent = billingData.currentPlan?.id === p.id;
                    return (
                      <motion.div
                        key={p.id}
                        whileHover={{ y: -4 }}
                        className={`fv-glass rounded-[20px] p-5 space-y-4 ${isCurrent ? 'border-[var(--fv-border-strong)]' : ''}`}
                      >
                        <div className="font-bold text-base">{isFa ? p.nameFa : p.nameEn}</div>
                        <div className="text-2xl font-bold font-mono-tabular">{formatToman(amount, locale)}</div>
                        <div className="text-xs text-[var(--fv-muted)] space-y-1">
                          <div>{isFa ? `تا ${formatNumber(p.maxParticipants, locale)} نفر` : `Up to ${p.maxParticipants} seats`}</div>
                          <div>{isFa ? `${formatNumber(p.maxMembers, locale)} عضو` : `${p.maxMembers} org members`}</div>
                        </div>
                        <button
                          type="button"
                          disabled={
                            isCurrent ||
                            amount === 0 ||
                            (platformConfig?.paymentMode === 'unconfigured' && amount > 0)
                          }
                          onClick={() => startUpgrade(p.id)}
                          className="w-full h-10 rounded-[10px] vd-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-45"
                        >
                          {isCurrent
                            ? isFa
                              ? 'پلن فعلی'
                              : 'Current'
                            : platformConfig?.paymentMode === 'unconfigured' && amount > 0
                              ? isFa
                                ? 'پرداخت هنوز فعال نیست'
                                : 'Checkout not available yet'
                              : isFa
                                ? 'ارتقا'
                                : 'Upgrade'}
                        </button>
                      </motion.div>
                    );
                  })}
                </div>

                {billingData.payments.length > 0 && (
                  <div className="fv-glass rounded-[20px] p-5 space-y-3">
                    <h3 className="text-sm font-bold">{isFa ? 'تاریخچه پرداخت‌ها' : 'Payment history'}</h3>
                    {billingData.payments.map((pay) => (
                      <div key={pay.id} className="flex flex-wrap items-center justify-between gap-2 py-2 border-b border-[var(--fv-border)] text-xs">
                        <span className="font-mono-tabular">{pay.referenceCode} · {formatToman(pay.amountToman, locale)} · {pay.status}</span>
                        {pay.status === 'pending' && platformConfig?.paymentMode === 'simulation' && (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => verifySandboxPayment(pay.referenceCode, 'verified')}
                              className="px-3 py-1 rounded-[8px] bg-emerald-600 text-white cursor-pointer"
                            >
                              {isFa ? 'تایید پرداخت' : 'Verify Success'}
                            </button>
                            <button
                              type="button"
                              onClick={() => verifySandboxPayment(pay.referenceCode, 'failed')}
                              className="px-3 py-1 rounded-[8px] bg-rose-600 text-white cursor-pointer"
                            >
                              {isFa ? 'پرداخت ناموفق' : 'Simulate Failure'}
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </motion.div>
            )}

            {/* TAB 7: DEVELOPERS API, WEBHOOKS & AUDIT */}
            {tab === 'developers' && (
              <motion.div
                key="tab-developers"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22 }}
                className="space-y-6"
              >
                {hasCap(CAPABILITIES.API_MANAGE) && (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="fv-glass rounded-[20px] p-5 space-y-4">
                      <h2 className="text-base font-bold">{isFa ? 'کلیدهای API (/api/v1)' : 'Scoped Public API Keys (/api/v1)'}</h2>
                      <form onSubmit={createApiKey} className="flex gap-2">
                        <input
                          required
                          value={newKeyName}
                          onChange={(e) => setNewKeyName(e.target.value)}
                          placeholder={isFa ? 'نام کلید (مثلا: LMS)' : 'Key label (e.g. Moodle LMS)'}
                          className="flex-1 h-10 px-3 rounded-[10px] vd-surface-input text-xs"
                        />
                        <button type="submit" className="h-10 px-4 rounded-[10px] vd-btn-primary text-xs font-semibold cursor-pointer">
                          {isFa ? 'ساخت کلید' : 'Create Key'}
                        </button>
                      </form>
                      {revealedSecretKey && (
                        <div className="p-3 rounded-[10px] fv-glass-blue border border-amber-400/40 text-xs font-mono-tabular break-all">
                          {revealedSecretKey}
                        </div>
                      )}
                      <div className="space-y-2">
                        {apiData.apiKeys.map((k) => (
                          <div key={k.id} className="flex items-center justify-between text-xs py-1.5 border-b border-[var(--fv-border)]">
                            <span className="font-mono-tabular">{k.name} ({k.keyPrefix}...) {k.revokedAt ? '· Revoked' : ''}</span>
                            {!k.revokedAt && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await authFetch(`/api/orgs/${activeOrg.id}/api-keys/${k.id}`, { method: 'DELETE' });
                                  await loadTabData();
                                }}
                                className="text-rose-500 cursor-pointer"
                              >
                                {isFa ? 'حذف' : 'Revoke'}
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="fv-glass rounded-[20px] p-5 space-y-4">
                      <h2 className="text-base font-bold">{isFa ? 'وب‌هوک‌ها' : 'Signed Webhooks'}</h2>
                      <form onSubmit={createWebhook} className="flex gap-2">
                        <input
                          required
                          type="url"
                          value={newWebhookUrl}
                          onChange={(e) => setNewWebhookUrl(e.target.value)}
                          placeholder="https://lms.example.com/webhooks/vornroom"
                          className="flex-1 h-10 px-3 rounded-[10px] vd-surface-input text-xs"
                        />
                        <button type="submit" className="h-10 px-4 rounded-[10px] vd-btn-primary text-xs font-semibold cursor-pointer">
                          {isFa ? 'ثبت' : 'Register'}
                        </button>
                      </form>
                      {newWebhookSecret && (
                        <div className="rounded-xl border border-amber-400/40 bg-amber-400/10 p-3 space-y-2">
                          <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                            {isFa ? 'کلید امضای وب‌هوک — فقط همین یک‌بار نمایش داده می‌شود' : 'Webhook signing secret — shown only once'}
                          </p>
                          <code dir="ltr" className="block break-all rounded-lg bg-black/5 dark:bg-white/5 p-2 text-[11px]">
                            {newWebhookSecret}
                          </code>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void copyText(newWebhookSecret).then((ok) => setNotice(ok ? (isFa ? 'کلید کپی شد.' : 'Secret copied.') : (isFa ? 'کپی خودکار در دسترس نیست.' : 'Clipboard access is unavailable.')))}
                              className="h-8 px-3 rounded-lg vd-btn-primary text-xs font-semibold inline-flex items-center gap-1.5"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              {isFa ? 'کپی کلید' : 'Copy secret'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setNewWebhookSecret('')}
                              className="h-8 px-3 rounded-lg vd-surface-input text-xs"
                            >
                              {isFa ? 'بستن' : 'Dismiss'}
                            </button>
                          </div>
                        </div>
                      )}
                      <div className="space-y-1.5 text-xs">
                        {apiData.webhooks.map((w) => (
                          <div key={w.id} className="py-1 border-b border-[var(--fv-border)] font-mono-tabular truncate">
                            {w.url}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                <div className="fv-glass rounded-[20px] p-5 space-y-3">
                  <h2 className="text-base font-bold">{isFa ? 'گزارش فعالیت‌ها' : 'Security Audit Log'}</h2>
                  <div className="max-h-64 overflow-y-auto space-y-2 text-xs">
                    {auditEvents.map((ev) => (
                      <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5 border-b border-[var(--fv-border)]">
                        <span className="font-mono-tabular font-semibold">{ev.action}</span>
                        <span className="text-[var(--fv-muted)]">{ev.actorEmail} · {formatDateTime(ev.createdAt, locale)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </motion.div>
            )}

            {/* TAB 8: PLATFORM SUPER ADMIN */}
            {tab === 'admin' && profile?.isSuperAdmin && adminData && (
              <motion.div
                key="tab-admin"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22 }}
                className="fv-glass rounded-[20px] p-6 space-y-4"
              >
                <h2 className="text-lg font-bold">{isFa ? 'همه‌ی سازمان‌ها' : 'Platform Super Admin Tenants'}</h2>
                <div className="space-y-2">
                  {adminData.organizations?.map((org: any) => (
                    <div key={org.id} className="flex items-center justify-between p-3 rounded-[12px] fv-glass-blue text-sm">
                      <div>
                        <div className="font-semibold">{org.name}</div>
                        <div className="text-xs text-[var(--fv-muted)] font-mono-tabular">{org.id} · {org.workspaceType}</div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await authFetch(`/api/admin/orgs/${org.id}/toggle-emergency`, { method: 'POST' });
                          await loadTabData();
                        }}
                        className={`px-3 py-1.5 rounded-[9px] text-xs font-medium cursor-pointer ${
                          org.emergencyDisabled ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
                        }`}
                      >
                        {org.emergencyDisabled ? (isFa ? 'فعال کردن' : 'Re-enable') : (isFa ? 'توقف اضطراری' : 'Emergency Disable')}
                      </button>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      </div>

      {/* Create Instant Session Modal */}
      <AnimatePresence>
        {showCreateSession && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/50 backdrop-blur-md flex items-center justify-center p-4"
          >
            <motion.form
              initial={{ opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 12 }}
              transition={{ type: 'spring', stiffness: 360, damping: 28 }}
              onSubmit={handleCreateSession}
              className="fv-glass w-full max-w-lg rounded-[26px] p-5 sm:p-6 space-y-4 max-h-[90dvh] overflow-y-auto fv-palette-scroll pb-safe"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-bold">{t.startSession}</h2>
                <button
                  type="button"
                  onClick={() => setShowCreateSession(false)}
                  className="h-8 w-8 rounded-[9px] fv-glass-blue inline-flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { id: 'class', fa: 'کلاس', en: 'Online Class' },
                  { id: 'webinar', fa: 'وبینار', en: 'Webinar' },
                  { id: 'meeting', fa: 'جلسه', en: 'Meeting' },
                  { id: 'hybrid', fa: 'ترکیبی', en: 'Hybrid' },
                ].map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => {
                      const nextTpl = tpl.id as SessionTemplate;
                      setNewTemplate(nextTpl);
                      if (nextTpl === 'webinar') setNewPublicReg(true);
                    }}
                    className={`py-2.5 px-3 rounded-[10px] text-xs font-semibold border cursor-pointer transition-all ${
                      newTemplate === tpl.id
                        ? 'vd-btn-primary border-transparent'
                        : 'fv-glass-blue'
                    }`}
                  >
                    {isFa ? tpl.fa : tpl.en}
                  </button>
                ))}
              </div>

              <input
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder={isFa ? 'اسم جلسه' : 'Session title (required)'}
                className="w-full h-11 px-4 rounded-[12px] vd-surface-input text-sm"
              />
              <input
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder={isFa ? 'یه توضیح کوتاه (اگه خواستی)' : 'Short description (optional)'}
                className="w-full h-10 px-4 rounded-[12px] vd-surface-input text-sm"
              />

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium">{isFa ? 'روش ورود' : 'Join Policy'}</label>
                  <select
                    value={newPolicy}
                    onChange={(e) => setNewPolicy(e.target.value as JoinPolicy)}
                    className="w-full h-10 px-3 rounded-[10px] vd-surface-input text-xs"
                  >
                    <option value="open_link">{isFa ? 'با لینک آزاد' : 'Open link'}</option>
                    <option value="invite_only">{isFa ? 'فقط با دعوت' : 'Invite-only'}</option>
                    <option value="password">{isFa ? 'با رمز ورود' : 'Password protected'}</option>
                    <option value="authenticated">{isFa ? 'فقط کاربران عضو' : 'Authenticated only'}</option>
                    <option value="host_approval">{isFa ? 'با تایید میزبان' : 'Host approval lobby'}</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">{isFa ? 'حداکثر چند نفر؟' : 'Max Participants'}</label>
                  <input
                    type="number"
                    min={2}
                    max={1000}
                    value={newCap}
                    onChange={(e) => setNewCap(Math.min(1000, Math.max(2, Number(e.target.value) || 2)))}
                    className="w-full h-10 px-3 rounded-[10px] vd-surface-input text-xs font-mono-tabular"
                  />
                </div>
              </div>

              {newPolicy === 'password' && (
                <input
                  required
                  type="password"
                  minLength={4}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder={isFa ? 'رمز اتاق (حداقل ۴ حرف)' : 'Room passcode (min 4 chars)'}
                  className="w-full h-10 px-3 rounded-[10px] vd-surface-input text-sm"
                />
              )}

              <div className="space-y-1">
                <label className="text-xs font-medium inline-flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[#935073] dark:text-[#F6DBC0]" />
                  <span>{isFa ? 'کی برگزار می‌شه؟ (اگه خواستی)' : 'Scheduled Date/Time (optional)'}</span>
                </label>
                <input
                  type="datetime-local"
                  value={newScheduledFor}
                  onChange={(e) => setNewScheduledFor(e.target.value)}
                  className="w-full h-10 px-3 rounded-[10px] vd-surface-input text-xs font-mono-tabular"
                />
              </div>

              <div className="p-3.5 rounded-[14px] fv-glass-blue space-y-2.5 text-xs">
                <label className="flex items-center gap-2 font-semibold cursor-pointer">
                  <input type="checkbox" checked={newPublicReg} onChange={(e) => setNewPublicReg(e.target.checked)} />
                  <span>{isFa ? 'ثبت‌نام عمومی و فروش بلیط وبینار' : 'Enable Public Webinar Registration & Ticketing'}</span>
                </label>
                {newPublicReg && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                    <input
                      value={initTicketTitle}
                      onChange={(e) => setInitTicketTitle(e.target.value)}
                      placeholder={isFa ? 'اسم بلیط (مثلاً عادی)' : 'Ticket tier title'}
                      className="h-9 px-3 rounded-[9px] vd-surface-input text-xs"
                    />
                    <input
                      type="number"
                      min={0}
                      step={1000}
                      value={initTicketPriceToman}
                      onChange={(e) => setInitTicketPriceToman(Math.max(0, Number(e.target.value) || 0))}
                      placeholder={isFa ? 'قیمت (تومان؛ ۰ یعنی رایگان)' : 'Price (Toman, 0=Free)'}
                      className="h-9 px-3 rounded-[9px] vd-surface-input text-xs font-mono-tabular"
                    />
                    <input
                      type="number"
                      min={1}
                      value={initTicketCapacity}
                      onChange={(e) => setInitTicketCapacity(e.target.value)}
                      placeholder={isFa ? 'ظرفیت این بلیط (اگه خواستی)' : 'Tier cap (opt.)'}
                      className="h-9 px-3 rounded-[9px] vd-surface-input text-xs font-mono-tabular"
                    />
                  </div>
                )}
              </div>

              <div className="space-y-2 text-xs">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={newGuestEnabled} onChange={(e) => setNewGuestEnabled(e.target.checked)} />
                  <span>{isFa ? 'مهمان‌ها بدون ثبت‌نام بیان تو' : 'Allow guest entry without account'}</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={newWatermark} onChange={(e) => setNewWatermark(e.target.checked)} />
                  <span>{isFa ? 'اسم هر نفر روی تصویرش دیده بشه' : 'Show optional participant display watermark'}</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={newPrivateChat} onChange={(e) => setNewPrivateChat(e.target.checked)} />
                  <span>{isFa ? 'چت خصوصی بین اعضا باز باشه' : 'Enable 1:1 private chat'}</span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateSession(false)}
                  className="h-10 px-4 rounded-[10px] fv-glass-blue text-xs font-medium cursor-pointer"
                >
                  {isFa ? 'بستن' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={creatingSession}
                  className="h-10 px-5 rounded-[10px] vd-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {creatingSession ? (isFa ? 'دارم می‌سازم…' : 'Creating...') : isFa ? 'بساز و برو تو' : 'Create & Open Room'}
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Close Session Confirmation Modal (replaces window.confirm) */}
      <AnimatePresence>
        {closeTargetId && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/50 backdrop-blur-md flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94 }}
              className="fv-glass w-full max-w-sm rounded-[24px] p-6 space-y-4"
            >
              <h3 className="text-base font-bold">
                {isFa ? 'جلسه برای همه بسته بشه؟' : 'Close this session for everyone?'}
              </h3>
              <p className="text-xs text-[var(--fv-muted)] leading-relaxed">
                {isFa
                  ? 'با بستن جلسه، اتاق برای همه تموم می‌شه و لینک‌های ورودش از کار می‌افته. این کار برگشت نداره.'
                  : 'All active join links will be revoked and the room will close for everyone.'}
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCloseTargetId(null)}
                  className="h-9 px-4 rounded-[10px] fv-glass-blue text-xs font-medium cursor-pointer"
                >
                  {isFa ? 'انصراف' : 'Cancel'}
                </button>
                <button
                  type="button"
                  disabled={closingSession}
                  onClick={() => void confirmCloseSession()}
                  className="h-9 px-4 rounded-[10px] bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {closingSession ? (isFa ? 'دارم می‌بندم…' : 'Closing...') : isFa ? 'آره، ببندش' : 'Close Session'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Session Invitations Drawer */}
      <AnimatePresence>
        {inviteSessionId && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/50 backdrop-blur-md flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 12 }}
              className="fv-glass w-full max-w-md rounded-[26px] p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold">{isFa ? 'دعوت‌نامه‌های این جلسه' : 'Session Invitations'}</h3>
                <button type="button" onClick={() => setInviteSessionId(null)} className="text-xs text-[var(--fv-muted)] cursor-pointer">
                  {isFa ? 'بستن' : 'Close'}
                </button>
              </div>
              <form onSubmit={sendInvite} className="space-y-2.5">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setInviteChannel('email')}
                    className={`flex-1 py-1.5 rounded-[8px] text-xs cursor-pointer ${inviteChannel === 'email' ? 'vd-btn-primary' : 'fv-glass-blue'}`}
                  >
                    {isFa ? 'ایمیل' : 'Email'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setInviteChannel('sms')}
                    className={`flex-1 py-1.5 rounded-[8px] text-xs cursor-pointer ${inviteChannel === 'sms' ? 'vd-btn-primary' : 'fv-glass-blue'}`}
                  >
                    {isFa ? 'پیامک' : 'SMS'}
                  </button>
                </div>
                <input
                  required
                  value={inviteChannel === 'email' ? inviteEmail : invitePhone}
                  onChange={(e) => (inviteChannel === 'email' ? setInviteEmail(e.target.value) : setInvitePhone(e.target.value))}
                  placeholder={inviteChannel === 'email' ? 'student@example.com' : '09123456789'}
                  className="w-full h-10 px-3 rounded-[10px] vd-surface-input text-xs"
                />
                <button type="submit" className="w-full h-10 rounded-[10px] vd-btn-primary text-xs font-semibold cursor-pointer">
                  {isFa ? 'لینک دعوت بساز' : 'Issue Invite Token'}
                </button>
              </form>
              <div className="max-h-52 overflow-y-auto space-y-2 text-xs">
                {sessionInvites.map((inv) => (
                  <div key={inv.id} className="p-2.5 rounded-[10px] fv-glass-blue flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate font-medium">{inv.recipientEmail || inv.recipientPhone || inv.channel}</div>
                      <div className="text-[11px] text-[var(--fv-muted)]">{inv.deliveryStatus} {inv.revoked ? '· Revoked' : ''}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(`${window.location.origin}/room/${inviteSessionId}?invite=${inv.token}`).catch(() => {});
                        }}
                        className="px-2 py-1 rounded fv-glass cursor-pointer"
                      >
                        {isFa ? 'کپی' : 'Copy'}
                      </button>
                      {!inv.revoked && (
                        <button
                          type="button"
                          onClick={async () => {
                            await authFetch(`/api/orgs/${activeOrg.id}/sessions/${inviteSessionId}/invites/${inv.id}/revoke`, { method: 'POST' });
                            await openInvites(inviteSessionId);
                          }}
                          className="px-2 py-1 rounded text-rose-500 cursor-pointer"
                        >
                          {isFa ? 'لغو' : 'Revoke'}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Attendance Correction Modal */}
      <AnimatePresence>
        {correctTarget && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/50 backdrop-blur-md flex items-center justify-center p-4"
          >
            <motion.form
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94 }}
              onSubmit={submitAttendanceCorrection}
              className="fv-glass w-full max-w-sm rounded-[24px] p-5 space-y-3"
            >
              <h3 className="font-bold text-sm">{isFa ? `تغییر زمان حضور ${correctTarget.displayName}` : `Audited Correction: ${correctTarget.displayName}`}</h3>
              <input
                type="number"
                value={correctMinutes}
                onChange={(e) => setCorrectMinutes(Number(e.target.value))}
                placeholder={isFa ? 'چند دقیقه کم یا زیاد بشه؟ (+ یا -)' : 'Delta minutes (+ or -)'}
                className="w-full h-10 px-3 rounded-[10px] vd-surface-input text-xs"
              />
              <input
                required
                value={correctReason}
                onChange={(e) => setCorrectReason(e.target.value)}
                placeholder={isFa ? 'دلیلش چیه؟ (حتماً بنویس)' : 'Audit reason (required)'}
                className="w-full h-10 px-3 rounded-[10px] vd-surface-input text-xs"
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setCorrectTarget(null)} className="px-3 py-1.5 text-xs cursor-pointer">
                  {isFa ? 'انصراف' : 'Cancel'}
                </button>
                <button type="submit" className="px-4 py-1.5 rounded-[9px] vd-btn-primary text-xs font-semibold cursor-pointer">
                  {isFa ? 'ثبت' : 'Apply'}
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Webinar Ticketing & Registrations Management Drawer */}
      <AnimatePresence>
        {ticketingSessionId && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/55 backdrop-blur-md flex items-center justify-center p-3 sm:p-5"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 16 }}
              transition={{ type: 'spring', stiffness: 360, damping: 28 }}
              className="fv-glass w-full max-w-4xl rounded-[26px] p-4 sm:p-7 space-y-5 max-h-[92dvh] overflow-y-auto"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--fv-border)] pb-4">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-9 h-9 rounded-[11px] vd-btn-primary inline-flex items-center justify-center shrink-0">
                    <Ticket className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-base sm:text-lg font-bold truncate">
                      {ticketingData?.session.title || (isFa ? 'بلیط‌ها و ثبت‌نام‌ها' : 'Webinar Ticketing')}
                    </h3>
                    <p className="text-xs text-[var(--fv-muted)]">
                      {isFa ? 'بلیط تعریف کن، کد تخفیف بساز و لیست شرکت‌کننده‌ها رو ببین' : 'Ticket tiers, promo coupons & attendee check-in'}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopyPublicRegLink(ticketingSessionId)}
                    className="h-9 px-3 rounded-[10px] fv-glass-blue text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{isFa ? 'کپی لینک ثبت‌نام' : 'Copy Reg Link'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void downloadRegistrationsCsv(ticketingSessionId)}
                    className="h-9 px-3 rounded-[10px] fv-glass-blue text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{isFa ? 'خروجی CSV' : 'Export CSV'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTicketingSessionId(null);
                      setTicketingData(null);
                    }}
                    className="h-9 w-9 rounded-[10px] fv-glass-blue inline-flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {ticketingLoading || !ticketingData ? (
                <div className="py-12 text-center text-sm text-[var(--fv-muted)]">
                  {isFa ? 'دارم بلیط‌ها رو میارم…' : 'Loading ticketing workspace...'}
                </div>
              ) : (
                <div className="space-y-6">
                  {/* Top Summary & Public Toggle */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3.5 rounded-[14px] fv-glass-blue space-y-1">
                      <div className="text-[11px] text-[var(--fv-muted)]">{isFa ? 'فروش تأییدشده' : 'Confirmed Revenue'}</div>
                      <div className="text-sm sm:text-base font-bold font-mono-tabular">
                        {formatToman(ticketingData.stats.totalRevenueToman, locale)}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-[14px] fv-glass-blue space-y-1">
                      <div className="text-[11px] text-[var(--fv-muted)]">{isFa ? 'بلیط‌های صادرشده' : 'Issued Tickets'}</div>
                      <div className="text-sm sm:text-base font-bold font-mono-tabular">
                        {formatNumber(ticketingData.stats.soldTickets, locale)}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-[14px] fv-glass-blue space-y-1">
                      <div className="text-[11px] text-[var(--fv-muted)]">{isFa ? 'حاضرشده (Check-in)' : 'Checked-in'}</div>
                      <div className="text-sm sm:text-base font-bold font-mono-tabular">
                        {formatNumber(ticketingData.stats.checkedInCount, locale)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void togglePublicRegistration()}
                      className={`p-3.5 rounded-[14px] border text-start cursor-pointer transition-all space-y-1 ${
                        ticketingData.session.publicRegistrationEnabled
                          ? 'bg-emerald-500/15 border-emerald-400/45'
                          : 'fv-glass-blue border-[var(--fv-border)]'
                      }`}
                    >
                      <div className="text-[11px] text-[var(--fv-muted)]">{isFa ? 'وضعیت کاتالوگ عمومی' : 'Public Registration'}</div>
                      <div className="text-xs sm:text-sm font-bold flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>
                          {ticketingData.session.publicRegistrationEnabled
                            ? isFa
                              ? 'فعال (برای توقف کلیک کن)'
                              : 'Open (Click to Pause)'
                            : isFa
                              ? 'غیرفعال (برای فعال شدن کلیک کن)'
                              : 'Paused (Click to Open)'}
                        </span>
                      </div>
                    </button>
                  </div>

                  {/* Ticket Tiers & Promo Coupons */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    {/* Ticket Tiers */}
                    <div className="p-4 rounded-[18px] fv-glass-blue space-y-3">
                      <h4 className="text-sm font-bold flex items-center gap-2">
                        <Ticket className="w-4 h-4 text-[#935073] dark:text-[#F6DBC0]" />
                        <span>{isFa ? 'انواع بلیط' : 'Ticket Tiers'}</span>
                      </h4>

                      <form onSubmit={handleCreateTicketTier} className="space-y-2 border-b border-[var(--fv-border)] pb-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            required
                            value={tkTitleFa}
                            onChange={(e) => setTkTitleFa(e.target.value)}
                            placeholder={isFa ? 'عنوان (مثلاً بلیط VIP)' : 'Tier title (e.g. VIP)'}
                            className="h-9 px-3 rounded-[9px] vd-surface-input text-xs"
                          />
                          <input
                            type="number"
                            min={0}
                            step={1000}
                            value={tkPriceToman}
                            onChange={(e) => setTkPriceToman(Math.max(0, Number(e.target.value) || 0))}
                            placeholder={isFa ? 'قیمت به تومان (۰ = رایگان)' : 'Price in Toman (0 = Free)'}
                            className="h-9 px-3 rounded-[9px] vd-surface-input text-xs font-mono-tabular"
                          />
                        </div>
                        <div className="flex gap-2">
                          <input
                            value={tkDescFa}
                            onChange={(e) => setTkDescFa(e.target.value)}
                            placeholder={isFa ? 'یه توضیح کوتاه (اگه خواستی)' : 'Short description (optional)'}
                            className="flex-1 h-9 px-3 rounded-[9px] vd-surface-input text-xs"
                          />
                          <input
                            type="number"
                            min={1}
                            value={tkCapacity}
                            onChange={(e) => setTkCapacity(e.target.value)}
                            placeholder={isFa ? 'ظرفیت' : 'Cap'}
                            className="w-20 h-9 px-2.5 rounded-[9px] vd-surface-input text-xs font-mono-tabular"
                          />
                          <button
                            type="submit"
                            disabled={tkSubmitting}
                            className="h-9 px-3.5 rounded-[9px] vd-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-60"
                          >
                            {isFa ? 'افزودن' : 'Add'}
                          </button>
                        </div>
                      </form>

                      <div className="space-y-2 max-h-52 overflow-y-auto">
                        {ticketingData.tickets.length === 0 ? (
                          <div className="text-xs text-[var(--fv-muted)] py-2">
                            {isFa ? 'هنوز بلیطی تعریف نشده. از بالا اولین بلیط رو اضافه کن.' : 'No ticket tiers yet.'}
                          </div>
                        ) : (
                          ticketingData.tickets.map((tk) => (
                            <div key={tk.id} className="p-2.5 rounded-[11px] fv-glass flex items-center justify-between gap-2 text-xs">
                              <div className="min-w-0">
                                <div className="font-semibold truncate">{isFa ? tk.titleFa : tk.titleEn}</div>
                                <div className="text-[11px] text-[var(--fv-muted)] font-mono-tabular">
                                  {formatToman(tk.priceToman, locale)} · {formatNumber(tk.soldCount, locale)}
                                  {tk.capacity ? ` / ${formatNumber(tk.capacity, locale)}` : ''} {isFa ? 'فروخته' : 'sold'}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => void handleToggleTicketActive(tk.id, tk.isActive)}
                                  className={`px-2 py-1 rounded-[7px] text-[11px] cursor-pointer ${
                                    tk.isActive ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300' : 'fv-glass-blue text-[var(--fv-muted)]'
                                  }`}
                                >
                                  {tk.isActive ? (isFa ? 'فعال' : 'Active') : isFa ? 'متوقف' : 'Paused'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteTicketTier(tk.id)}
                                  className="p-1 text-rose-500 hover:bg-rose-500/10 rounded-[7px] cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                    {/* Promo Coupons */}
                    <div className="p-4 rounded-[18px] fv-glass-blue space-y-3">
                      <h4 className="text-sm font-bold flex items-center gap-2">
                        <Tag className="w-4 h-4 text-[#935073] dark:text-[#F6DBC0]" />
                        <span>{isFa ? 'کدهای تخفیف' : 'Discount Coupons'}</span>
                      </h4>

                      <form onSubmit={handleCreateCoupon} className="space-y-2 border-b border-[var(--fv-border)] pb-3">
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            required
                            value={cpCode}
                            onChange={(e) => setCpCode(e.target.value.toUpperCase())}
                            placeholder="VORN20"
                            dir="ltr"
                            className="h-9 px-3 rounded-[9px] vd-surface-input text-xs font-mono-tabular uppercase"
                          />
                          <select
                            value={cpType}
                            onChange={(e) => setCpType(e.target.value as 'percent' | 'fixed_toman')}
                            className="h-9 px-2.5 rounded-[9px] vd-surface-input text-xs"
                          >
                            <option value="percent">{isFa ? 'درصدی (%)' : 'Percent (%)'}</option>
                            <option value="fixed_toman">{isFa ? 'مبلغ ثابت (تومان)' : 'Fixed Toman'}</option>
                          </select>
                        </div>
                        <div className="flex gap-2">
                          <input
                            type="number"
                            min={1}
                            max={cpType === 'percent' ? 100 : 100000000}
                            value={cpValue}
                            onChange={(e) => setCpValue(Math.max(1, Number(e.target.value) || 1))}
                            placeholder={cpType === 'percent' ? '%' : 'تومان'}
                            className="flex-1 h-9 px-3 rounded-[9px] vd-surface-input text-xs font-mono-tabular"
                          />
                          <input
                            type="number"
                            min={1}
                            value={cpMaxUses}
                            onChange={(e) => setCpMaxUses(Math.max(1, Number(e.target.value) || 1))}
                            placeholder={isFa ? 'تعداد مجاز' : 'Max uses'}
                            className="w-24 h-9 px-2.5 rounded-[9px] vd-surface-input text-xs font-mono-tabular"
                          />
                          <button
                            type="submit"
                            disabled={cpSubmitting}
                            className="h-9 px-3.5 rounded-[9px] vd-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-60"
                          >
                            {isFa ? 'ساخت' : 'Add'}
                          </button>
                        </div>
                      </form>

                      <div className="space-y-2 max-h-52 overflow-y-auto">
                        {ticketingData.coupons.length === 0 ? (
                          <div className="text-xs text-[var(--fv-muted)] py-2">
                            {isFa ? 'هنوز کد تخفیفی نساختی.' : 'No discount coupons yet.'}
                          </div>
                        ) : (
                          ticketingData.coupons.map((cp) => (
                            <div key={cp.id} className="p-2.5 rounded-[11px] fv-glass flex items-center justify-between gap-2 text-xs">
                              <div>
                                <div className="font-bold font-mono-tabular">{cp.code}</div>
                                <div className="text-[11px] text-[var(--fv-muted)] font-mono-tabular">
                                  {cp.discountType === 'percent'
                                    ? `${formatNumber(cp.discountValue, locale)}%`
                                    : formatToman(cp.discountValue, locale)}{' '}
                                  · {formatNumber(cp.usedCount, locale)} / {formatNumber(cp.maxUses, locale)}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => void handleToggleCouponActive(cp.id, cp.active)}
                                className={`px-2.5 py-1 rounded-[7px] text-[11px] cursor-pointer ${
                                  cp.active ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300' : 'fv-glass-blue text-[var(--fv-muted)]'
                                }`}
                              >
                                {cp.active ? (isFa ? 'فعال' : 'Active') : isFa ? 'غیرفعال' : 'Off'}
                              </button>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Registrations Table */}
                  <div className="p-4 rounded-[18px] fv-glass-blue space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-sm font-bold">
                        {isFa ? 'فهرست ثبت‌نام‌کنندگان' : 'Attendee Registrations'} ({formatNumber(ticketingData.registrations.length, locale)})
                      </h4>
                      <input
                        value={regSearch}
                        onChange={(e) => setRegSearch(e.target.value)}
                        placeholder={isFa ? 'اسم، موبایل یا کد بلیط رو بنویس…' : 'Search name, phone, ticket code...'}
                        className="h-9 px-3 rounded-[9px] vd-surface-input text-xs w-full sm:w-64"
                      />
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="border-b border-[var(--fv-border)] text-[var(--fv-muted)]">
                          <tr>
                            <th className="p-2.5 text-start">{isFa ? 'شرکت‌کننده' : 'Attendee'}</th>
                            <th className="p-2.5 text-start">{isFa ? 'بلیط' : 'Ticket'}</th>
                            <th className="p-2.5 text-start">{isFa ? 'مبلغ' : 'Paid'}</th>
                            <th className="p-2.5 text-start">{isFa ? 'کد ورود' : 'Code'}</th>
                            <th className="p-2.5 text-start">{isFa ? 'وضعیت' : 'Status'}</th>
                            <th className="p-2.5 text-end">{isFa ? 'مدیریت' : 'Actions'}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--fv-border)]">
                          {ticketingData.registrations
                            .filter((r) => {
                              const q = regSearch.trim().toLowerCase();
                              if (!q) return true;
                              return (
                                r.fullName.toLowerCase().includes(q) ||
                                r.phone.toLowerCase().includes(q) ||
                                r.email.toLowerCase().includes(q) ||
                                r.ticketCode.toLowerCase().includes(q)
                              );
                            })
                            .map((r) => (
                              <tr key={r.id}>
                                <td className="p-2.5">
                                  <div className="font-semibold">{r.fullName}</div>
                                  <div className="text-[11px] text-[var(--fv-muted)] font-mono-tabular">
                                    {r.phone || r.email}
                                  </div>
                                </td>
                                <td className="p-2.5">
                                  <div>{isFa ? r.ticketTitleFa : r.ticketTitleEn}</div>
                                  <div className="text-[11px] text-[var(--fv-muted)]">×{formatNumber(r.quantity, locale)}</div>
                                </td>
                                <td className="p-2.5 font-mono-tabular">{formatToman(r.totalPaidToman, locale)}</td>
                                <td className="p-2.5 font-mono-tabular font-semibold">{r.ticketCode}</td>
                                <td className="p-2.5">
                                  <div className="flex flex-wrap gap-1">
                                    <span
                                      className={`px-2 py-0.5 rounded-[6px] text-[10px] font-semibold ${
                                        r.paymentStatus === 'paid' || r.paymentStatus === 'free'
                                          ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                                          : r.paymentStatus === 'pending'
                                            ? 'bg-amber-500/20 text-amber-700 dark:text-amber-200'
                                            : 'bg-rose-500/20 text-rose-600 dark:text-rose-300'
                                      }`}
                                    >
                                      {r.paymentStatus === 'free'
                                        ? isFa
                                          ? 'رایگان'
                                          : 'Free'
                                        : r.paymentStatus === 'paid'
                                          ? isFa
                                            ? 'پرداخت‌شده'
                                            : 'Paid'
                                          : r.paymentStatus === 'pending'
                                            ? isFa
                                              ? 'در انتظار'
                                              : 'Pending'
                                            : r.paymentStatus}
                                    </span>
                                    {r.checkinStatus === 'checked_in' && (
                                      <span className="px-2 py-0.5 rounded-[6px] text-[10px] font-semibold bg-sky-500/20 text-sky-700 dark:text-sky-300">
                                        {isFa ? 'واردشده' : 'Checked-in'}
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="p-2.5">
                                  <div className="flex items-center justify-end gap-1.5">
                                    {r.paymentStatus === 'pending' && (
                                      <button
                                        type="button"
                                        onClick={() => void handleUpdateRegStatus(r.id, { paymentStatus: 'paid' })}
                                        className="px-2 py-1 rounded-[7px] bg-emerald-600 text-white text-[11px] cursor-pointer"
                                      >
                                        {isFa ? 'تایید پرداخت' : 'Mark Paid'}
                                      </button>
                                    )}
                                    {(r.paymentStatus === 'paid' || r.paymentStatus === 'free') && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleUpdateRegStatus(r.id, {
                                            checkinStatus: r.checkinStatus === 'checked_in' ? 'registered' : 'checked_in',
                                          })
                                        }
                                        className="px-2 py-1 rounded-[7px] fv-glass text-[11px] cursor-pointer"
                                      >
                                        {r.checkinStatus === 'checked_in'
                                          ? isFa
                                            ? 'لغو حضور'
                                            : 'Undo Check-in'
                                          : isFa
                                            ? 'ثبت حضور'
                                            : 'Check-in'}
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            ))}
                          {ticketingData.registrations.length === 0 && (
                            <tr>
                              <td colSpan={6} className="p-4 text-center text-[var(--fv-muted)]">
                                {isFa ? 'هنوز کسی ثبت‌نام نکرده؛ لینک رو پخش کن!' : 'No registrations yet.'}
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Create New Organization Modal */}
      <AnimatePresence>
        {newOrgModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/50 backdrop-blur-md flex items-center justify-center p-4"
          >
            <motion.form
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94 }}
              onSubmit={handleCreateAdditionalOrg}
              className="fv-glass w-full max-w-sm rounded-[24px] p-5 space-y-4"
            >
              <div className="flex items-center gap-2 font-bold text-base">
                <Building2 className="w-4 h-4 text-[#935073] dark:text-[#F6DBC0]" />
                <span>{isFa ? 'یه فضای کاری جدید' : 'New Organization Workspace'}</span>
              </div>
              <input
                required
                value={newOrgName}
                onChange={(e) => setNewOrgName(e.target.value)}
                placeholder={isFa ? 'اسم آموزشگاه یا تیم' : 'Organization name'}
                className="w-full h-10 px-3 rounded-[10px] vd-surface-input text-sm"
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setNewOrgModal(false)} className="px-3 py-1.5 text-xs cursor-pointer">
                  {isFa ? 'انصراف' : 'Cancel'}
                </button>
                <button type="submit" className="px-4 py-1.5 rounded-[9px] vd-btn-primary text-xs font-semibold cursor-pointer">
                  {isFa ? 'ساخت' : 'Create'}
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
      <AccountSettingsModal open={accountOpen} onClose={() => setAccountOpen(false)} />
    </div>
  );
};
