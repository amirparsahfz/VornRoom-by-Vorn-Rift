import React, { useState } from 'react';
import { CheckCircle2, Copy, Download, Tag, Ticket, Trash2 } from 'lucide-react';
import { formatNumber, formatToman, type Locale } from '../../shared/i18n.ts';
import type {
  SessionRecord,
  WebinarCouponRecord,
  WebinarRegistrationRecord,
  WebinarTicketTier,
} from '../../shared/types.ts';
import { authFetch } from '../../lib/authClient.ts';
import {
  Button,
  EmptyState,
  Input,
  MetricCard,
  Modal,
  SearchInput,
  Select,
  Skeleton,
  StatusBadge,
  TableWrapper,
} from '../ui/index.ts';

export interface TicketingData {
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
}

export interface TicketingDrawerProps {
  sessionId: string | null;
  orgId: string;
  loading: boolean;
  data: TicketingData | null;
  locale: Locale;
  onClose: () => void;
  onReload: (sessionId: string) => Promise<void>;
  onCopyPublicRegLink: (sessionId: string) => void;
  onRefreshSessions: () => Promise<void>;
  onError: (msg: string) => void;
}

export const TicketingDrawer: React.FC<TicketingDrawerProps> = ({
  sessionId,
  orgId,
  loading,
  data,
  locale,
  onClose,
  onReload,
  onCopyPublicRegLink,
  onRefreshSessions,
  onError,
}) => {
  const isFa = locale === 'fa';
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

  const togglePublicRegistration = async () => {
    if (!sessionId || !data) return;
    const nextVal = !data.session.publicRegistrationEnabled;
    const resp = await authFetch(`/api/orgs/${orgId}/sessions/${sessionId}/public-registration`, {
      method: 'PATCH',
      body: JSON.stringify({ publicRegistrationEnabled: nextVal }),
    });
    if (resp.ok) {
      await onReload(sessionId);
      await onRefreshSessions();
    }
  };

  const handleCreateTicketTier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionId || !tkTitleFa.trim()) return;
    setTkSubmitting(true);
    try {
      const resp = await authFetch(`/api/orgs/${orgId}/sessions/${sessionId}/tickets`, {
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
      await onReload(sessionId);
      await onRefreshSessions();
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Failed to create ticket');
    } finally {
      setTkSubmitting(false);
    }
  };

  const handleToggleTicketActive = async (ticketId: string, isActive: boolean) => {
    if (!sessionId) return;
    const resp = await authFetch(`/api/orgs/${orgId}/sessions/${sessionId}/tickets/${ticketId}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: !isActive }),
    });
    if (resp.ok) await onReload(sessionId);
  };

  const handleDeleteTicketTier = async (ticketId: string) => {
    if (!sessionId) return;
    const resp = await authFetch(`/api/orgs/${orgId}/sessions/${sessionId}/tickets/${ticketId}`, {
      method: 'DELETE',
    });
    const d = await resp.json();
    if (!resp.ok) {
      onError(d.error || 'Cannot delete ticket tier.');
      return;
    }
    await onReload(sessionId);
  };

  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionId || !cpCode.trim()) return;
    setCpSubmitting(true);
    try {
      const resp = await authFetch(`/api/orgs/${orgId}/sessions/${sessionId}/coupons`, {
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
      await onReload(sessionId);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Failed to create coupon');
    } finally {
      setCpSubmitting(false);
    }
  };

  const handleToggleCouponActive = async (couponId: string, active: boolean) => {
    if (!sessionId) return;
    const resp = await authFetch(`/api/orgs/${orgId}/sessions/${sessionId}/coupons/${couponId}`, {
      method: 'PATCH',
      body: JSON.stringify({ active: !active }),
    });
    if (resp.ok) await onReload(sessionId);
  };

  const handleUpdateRegStatus = async (
    regId: string,
    patch: { paymentStatus?: 'paid' | 'refunded' | 'cancelled'; checkinStatus?: 'checked_in' | 'registered' },
  ) => {
    if (!sessionId) return;
    const resp = await authFetch(`/api/orgs/${orgId}/sessions/${sessionId}/registrations/${regId}/status`, {
      method: 'POST',
      body: JSON.stringify(patch),
    });
    if (resp.ok) await onReload(sessionId);
  };

  const downloadRegistrationsCsv = async () => {
    if (!sessionId) return;
    const resp = await authFetch(`/api/orgs/${orgId}/sessions/${sessionId}/registrations/export`);
    if (!resp.ok) return;
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `webinar-registrations-${sessionId}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredRegs = (data?.registrations || []).filter((r) => {
    const q = regSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      r.fullName.toLowerCase().includes(q) ||
      r.phone.toLowerCase().includes(q) ||
      r.email.toLowerCase().includes(q) ||
      r.ticketCode.toLowerCase().includes(q)
    );
  });

  return (
    <Modal
      open={Boolean(sessionId)}
      onClose={onClose}
      title={data?.session.title || (isFa ? 'بلیط‌ها و ثبت‌نام‌ها' : 'Webinar Ticketing')}
      description={isFa ? 'تعریف انواع بلیط، کد تخفیف و مدیریت حضور شرکت‌کنندگان' : 'Ticket tiers, promo coupons & attendee check-in'}
      size="xl"
      closeLabel={isFa ? 'بستن' : 'Close'}
      footer={
        sessionId && (
          <>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Copy className="w-3.5 h-3.5" />}
              onClick={() => onCopyPublicRegLink(sessionId)}
            >
              {isFa ? 'کپی لینک ثبت‌نام' : 'Copy Reg Link'}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Download className="w-3.5 h-3.5" />}
              onClick={() => void downloadRegistrationsCsv()}
            >
              {isFa ? 'خروجی CSV' : 'Export CSV'}
            </Button>
            <Button variant="primary" size="sm" onClick={onClose}>
              {isFa ? 'بستن' : 'Done'}
            </Button>
          </>
        )
      }
    >
      {loading || !data ? (
        <div className="space-y-4 py-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Skeleton className="h-20" />
            <Skeleton className="h-20" />
            <Skeleton className="h-20" />
            <Skeleton className="h-20" />
          </div>
          <Skeleton className="h-44" />
        </div>
      ) : (
        <div className="space-y-5">
          {/* Summary metrics & public catalog toggle */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <MetricCard
              label={isFa ? 'فروش تأییدشده' : 'Confirmed Revenue'}
              value={formatToman(data.stats.totalRevenueToman, locale)}
              tone="primary"
            />
            <MetricCard
              label={isFa ? 'بلیط‌های صادرشده' : 'Issued Tickets'}
              value={formatNumber(data.stats.soldTickets, locale)}
            />
            <MetricCard
              label={isFa ? 'حاضرشده (Check-in)' : 'Checked-in'}
              value={formatNumber(data.stats.checkedInCount, locale)}
              tone="success"
            />
            <button
              type="button"
              onClick={() => void togglePublicRegistration()}
              className={`vr-card p-3.5 text-start flex flex-col justify-between gap-2 cursor-pointer transition-colors ${
                data.session.publicRegistrationEnabled
                  ? 'border-[var(--vr-success)] bg-[var(--vr-success-soft)]'
                  : 'hover:bg-[var(--vr-surface-subtle)]'
              }`}
            >
              <span className="text-xs font-medium text-[var(--vr-muted)]">
                {isFa ? 'وضعیت کاتالوگ عمومی' : 'Public Registration'}
              </span>
              <span className="text-xs sm:text-sm font-bold text-[var(--vr-ink)] flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-[var(--vr-success)]" />
                <span>
                  {data.session.publicRegistrationEnabled
                    ? isFa ? 'فعال (برای توقف کلیک کن)' : 'Open (Click to Pause)'
                    : isFa ? 'غیرفعال (برای فعال‌سازی کلیک کن)' : 'Paused (Click to Open)'}
                </span>
              </span>
            </button>
          </div>

          {/* Tiers & Coupons */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Ticket Tiers */}
            <div className="vr-card-subtle p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-[var(--vr-ink)]">
                <Ticket className="w-4 h-4 text-[var(--vr-accent)]" />
                <span>{isFa ? 'انواع بلیط' : 'Ticket Tiers'}</span>
              </div>

              <form onSubmit={handleCreateTicketTier} className="space-y-2 pb-3 border-b border-[var(--vr-border)]">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Input
                    required
                    inputSize="sm"
                    value={tkTitleFa}
                    onChange={(e) => setTkTitleFa(e.target.value)}
                    placeholder={isFa ? 'عنوان (مثلاً بلیط VIP)' : 'Tier title (e.g. VIP)'}
                  />
                  <Input
                    inputSize="sm"
                    type="number"
                    min={0}
                    step={1000}
                    value={tkPriceToman}
                    onChange={(e) => setTkPriceToman(Math.max(0, Number(e.target.value) || 0))}
                    placeholder={isFa ? 'قیمت به تومان (۰ = رایگان)' : 'Price in Toman (0 = Free)'}
                    className="tabular-nums"
                  />
                </div>
                <div className="flex flex-wrap sm:flex-nowrap gap-2">
                  <Input
                    inputSize="sm"
                    value={tkDescFa}
                    onChange={(e) => setTkDescFa(e.target.value)}
                    placeholder={isFa ? 'توضیح کوتاه (اختیاری)' : 'Short description (opt.)'}
                    className="flex-1 min-w-0"
                  />
                  <Input
                    inputSize="sm"
                    type="number"
                    min={1}
                    value={tkCapacity}
                    onChange={(e) => setTkCapacity(e.target.value)}
                    placeholder={isFa ? 'ظرفیت' : 'Cap'}
                    className="w-24 tabular-nums"
                  />
                  <Button type="submit" variant="primary" size="sm" loading={tkSubmitting}>
                    {isFa ? 'افزودن' : 'Add'}
                  </Button>
                </div>
              </form>

              <div className="space-y-2 max-h-52 overflow-y-auto fv-palette-scroll">
                {data.tickets.length === 0 ? (
                  <p className="text-xs text-[var(--vr-muted)] py-2">
                    {isFa ? 'هنوز بلیطی تعریف نشده.' : 'No ticket tiers yet.'}
                  </p>
                ) : (
                  data.tickets.map((tk) => (
                    <div key={tk.id} className="vr-card p-2.5 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-semibold text-[var(--vr-ink)] truncate">{isFa ? tk.titleFa : tk.titleEn}</div>
                        <div className="text-[11px] text-[var(--vr-muted)] tabular-nums">
                          {formatToman(tk.priceToman, locale)} · {formatNumber(tk.soldCount, locale)}
                          {tk.capacity ? ` / ${formatNumber(tk.capacity, locale)}` : ''} {isFa ? 'فروخته' : 'sold'}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          size="sm"
                          variant={tk.isActive ? 'tertiary' : 'secondary'}
                          onClick={() => void handleToggleTicketActive(tk.id, tk.isActive)}
                        >
                          {tk.isActive ? (isFa ? 'فعال' : 'Active') : isFa ? 'متوقف' : 'Paused'}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          iconOnly
                          aria-label={isFa ? 'حذف بلیط' : 'Delete tier'}
                          className="text-[var(--vr-danger)]"
                          onClick={() => void handleDeleteTicketTier(tk.id)}
                        >
                          <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Promo Coupons */}
            <div className="vr-card-subtle p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-[var(--vr-ink)]">
                <Tag className="w-4 h-4 text-[var(--vr-accent)]" />
                <span>{isFa ? 'کدهای تخفیف' : 'Discount Coupons'}</span>
              </div>

              <form onSubmit={handleCreateCoupon} className="space-y-2 pb-3 border-b border-[var(--vr-border)]">
                <div className="grid grid-cols-2 gap-2">
                  <Input
                    required
                    inputSize="sm"
                    dir="ltr"
                    value={cpCode}
                    onChange={(e) => setCpCode(e.target.value.toUpperCase())}
                    placeholder="VORN20"
                    className="uppercase tabular-nums"
                  />
                  <Select
                    selectSize="sm"
                    value={cpType}
                    onChange={(e) => setCpType(e.target.value as 'percent' | 'fixed_toman')}
                  >
                    <option value="percent">{isFa ? 'درصدی (%)' : 'Percent (%)'}</option>
                    <option value="fixed_toman">{isFa ? 'مبلغ ثابت (تومان)' : 'Fixed Toman'}</option>
                  </Select>
                </div>
                <div className="flex flex-wrap sm:flex-nowrap gap-2">
                  <Input
                    inputSize="sm"
                    type="number"
                    min={1}
                    max={cpType === 'percent' ? 100 : 100000000}
                    value={cpValue}
                    onChange={(e) => setCpValue(Math.max(1, Number(e.target.value) || 1))}
                    placeholder={cpType === 'percent' ? '%' : 'تومان'}
                    className="flex-1 min-w-[5rem] tabular-nums"
                  />
                  <Input
                    inputSize="sm"
                    type="number"
                    min={1}
                    value={cpMaxUses}
                    onChange={(e) => setCpMaxUses(Math.max(1, Number(e.target.value) || 1))}
                    placeholder={isFa ? 'سقف استفاده' : 'Max uses'}
                    className="w-24 tabular-nums"
                  />
                  <Button type="submit" variant="primary" size="sm" loading={cpSubmitting}>
                    {isFa ? 'ساخت' : 'Add'}
                  </Button>
                </div>
              </form>

              <div className="space-y-2 max-h-52 overflow-y-auto fv-palette-scroll">
                {data.coupons.length === 0 ? (
                  <p className="text-xs text-[var(--vr-muted)] py-2">
                    {isFa ? 'هنوز کد تخفیفی نساخته‌اید.' : 'No discount coupons yet.'}
                  </p>
                ) : (
                  data.coupons.map((cp) => (
                    <div key={cp.id} className="vr-card p-2.5 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-bold font-mono-tabular text-[var(--vr-ink)]">{cp.code}</div>
                        <div className="text-[11px] text-[var(--vr-muted)] tabular-nums">
                          {cp.discountType === 'percent'
                            ? `${formatNumber(cp.discountValue, locale)}%`
                            : formatToman(cp.discountValue, locale)}{' '}
                          · {formatNumber(cp.usedCount, locale)} / {formatNumber(cp.maxUses, locale)}
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant={cp.active ? 'tertiary' : 'secondary'}
                        onClick={() => void handleToggleCouponActive(cp.id, cp.active)}
                      >
                        {cp.active ? (isFa ? 'فعال' : 'Active') : isFa ? 'غیرفعال' : 'Off'}
                      </Button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Registrations Table */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-[var(--vr-ink)]">
                {isFa ? 'فهرست ثبت‌نام‌کنندگان' : 'Attendee Registrations'} ({formatNumber(data.registrations.length, locale)})
              </h4>
              <div className="w-full sm:w-64">
                <SearchInput
                  inputSize="sm"
                  value={regSearch}
                  onChange={(e) => setRegSearch(e.target.value)}
                  onClear={() => setRegSearch('')}
                  placeholder={isFa ? 'نام، موبایل یا کد بلیط…' : 'Search name, phone, ticket...'}
                />
              </div>
            </div>

            {filteredRegs.length === 0 ? (
              <EmptyState
                title={isFa ? 'ثبت‌نامی پیدا نشد' : 'No registrations found'}
                description={isFa ? 'لینک ثبت‌نام عمومی را برای شرکت‌کنندگان ارسال کنید.' : 'Share the public registration link to collect sign-ups.'}
                className="py-6"
              />
            ) : (
              <>
                {/* Mobile Stacked Cards (< md) */}
                <div className="md:hidden space-y-2.5">
                  {filteredRegs.map((r) => (
                    <div key={r.id} className="vr-card p-3 space-y-2.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-[var(--vr-ink)] truncate">{r.fullName}</div>
                          <div className="text-[11px] text-[var(--vr-muted)] tabular-nums truncate">
                            {r.phone || r.email}
                          </div>
                        </div>
                        <span className="font-mono-tabular font-semibold text-[var(--vr-ink-soft)] shrink-0">
                          {r.ticketCode}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="text-[var(--vr-ink-soft)]">
                          {isFa ? r.ticketTitleFa : r.ticketTitleEn} ×{formatNumber(r.quantity, locale)} ·{' '}
                          <span className="font-semibold text-[var(--vr-ink)] tabular-nums">
                            {formatToman(r.totalPaidToman, locale)}
                          </span>
                        </span>
                        <div className="flex flex-wrap gap-1">
                          <StatusBadge
                            tone={
                              r.paymentStatus === 'paid' || r.paymentStatus === 'free'
                                ? 'success'
                                : r.paymentStatus === 'pending'
                                  ? 'warning'
                                  : 'danger'
                            }
                          >
                            {r.paymentStatus === 'free'
                              ? isFa ? 'رایگان' : 'Free'
                              : r.paymentStatus === 'paid'
                                ? isFa ? 'پرداخت‌شده' : 'Paid'
                                : r.paymentStatus === 'pending'
                                  ? isFa ? 'در انتظار' : 'Pending'
                                  : r.paymentStatus}
                          </StatusBadge>
                          {r.checkinStatus === 'checked_in' && (
                            <StatusBadge tone="info">{isFa ? 'واردشده' : 'Checked-in'}</StatusBadge>
                          )}
                        </div>
                      </div>

                      {(r.paymentStatus === 'pending' || r.paymentStatus === 'paid' || r.paymentStatus === 'free') && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {r.paymentStatus === 'pending' && (
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={() => void handleUpdateRegStatus(r.id, { paymentStatus: 'paid' })}
                            >
                              {isFa ? 'تایید پرداخت' : 'Mark Paid'}
                            </Button>
                          )}
                          {(r.paymentStatus === 'paid' || r.paymentStatus === 'free') && (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() =>
                                void handleUpdateRegStatus(r.id, {
                                  checkinStatus: r.checkinStatus === 'checked_in' ? 'registered' : 'checked_in',
                                })
                              }
                            >
                              {r.checkinStatus === 'checked_in'
                                ? isFa ? 'لغو حضور' : 'Undo Check-in'
                                : isFa ? 'ثبت حضور' : 'Check-in'}
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {/* Desktop Table (>= md) */}
                <TableWrapper className="hidden md:block">
                  <table className="w-full text-xs">
                    <thead className="border-b border-[var(--vr-border)] bg-[var(--vr-surface-subtle)] text-[var(--vr-muted)]">
                      <tr>
                        <th className="p-3 text-start font-semibold">{isFa ? 'شرکت‌کننده' : 'Attendee'}</th>
                        <th className="p-3 text-start font-semibold">{isFa ? 'بلیط' : 'Ticket'}</th>
                        <th className="p-3 text-start font-semibold">{isFa ? 'مبلغ' : 'Paid'}</th>
                        <th className="p-3 text-start font-semibold">{isFa ? 'کد ورود' : 'Code'}</th>
                        <th className="p-3 text-start font-semibold">{isFa ? 'وضعیت' : 'Status'}</th>
                        <th className="p-3 text-end font-semibold">{isFa ? 'مدیریت' : 'Actions'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--vr-border)]">
                      {filteredRegs.map((r) => (
                        <tr key={r.id} className="hover:bg-[var(--vr-surface-subtle)]/60">
                          <td className="p-3">
                            <div className="font-semibold text-[var(--vr-ink)]">{r.fullName}</div>
                            <div className="text-[11px] text-[var(--vr-muted)] tabular-nums">{r.phone || r.email}</div>
                          </td>
                          <td className="p-3">
                            <div className="text-[var(--vr-ink)]">{isFa ? r.ticketTitleFa : r.ticketTitleEn}</div>
                            <div className="text-[11px] text-[var(--vr-muted)] tabular-nums">
                              ×{formatNumber(r.quantity, locale)}
                            </div>
                          </td>
                          <td className="p-3 tabular-nums font-medium">{formatToman(r.totalPaidToman, locale)}</td>
                          <td className="p-3 font-mono-tabular font-semibold">{r.ticketCode}</td>
                          <td className="p-3">
                            <div className="flex flex-wrap gap-1">
                              <StatusBadge
                                tone={
                                  r.paymentStatus === 'paid' || r.paymentStatus === 'free'
                                    ? 'success'
                                    : r.paymentStatus === 'pending'
                                      ? 'warning'
                                      : 'danger'
                                }
                              >
                                {r.paymentStatus === 'free'
                                  ? isFa ? 'رایگان' : 'Free'
                                  : r.paymentStatus === 'paid'
                                    ? isFa ? 'پرداخت‌شده' : 'Paid'
                                    : r.paymentStatus === 'pending'
                                      ? isFa ? 'در انتظار' : 'Pending'
                                      : r.paymentStatus}
                              </StatusBadge>
                              {r.checkinStatus === 'checked_in' && (
                                <StatusBadge tone="info">{isFa ? 'واردشده' : 'Checked-in'}</StatusBadge>
                              )}
                            </div>
                          </td>
                          <td className="p-3">
                            <div className="flex items-center justify-end gap-1.5">
                              {r.paymentStatus === 'pending' && (
                                <Button
                                  size="xs"
                                  variant="primary"
                                  onClick={() => void handleUpdateRegStatus(r.id, { paymentStatus: 'paid' })}
                                >
                                  {isFa ? 'تایید پرداخت' : 'Mark Paid'}
                                </Button>
                              )}
                              {(r.paymentStatus === 'paid' || r.paymentStatus === 'free') && (
                                <Button
                                  size="xs"
                                  variant="secondary"
                                  onClick={() =>
                                    void handleUpdateRegStatus(r.id, {
                                      checkinStatus: r.checkinStatus === 'checked_in' ? 'registered' : 'checked_in',
                                    })
                                  }
                                >
                                  {r.checkinStatus === 'checked_in'
                                    ? isFa ? 'لغو حضور' : 'Undo Check-in'
                                    : isFa ? 'ثبت حضور' : 'Check-in'}
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableWrapper>
              </>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
};
