import React, { useMemo, useState } from 'react';
import { CalendarDays, Check, Copy, ExternalLink, Plus, Ticket, Users, Video } from 'lucide-react';
import { CAPABILITIES } from '../../shared/capabilities.ts';
import { COPY, formatDateTime, formatNumber, type Locale } from '../../shared/i18n.ts';
import type { SessionRecord } from '../../shared/types.ts';
import {
  Button,
  Card,
  EmptyState,
  FilterBar,
  MetricCard,
  PageHeader,
  SearchInput,
  SegmentedControl,
  StatusBadge,
  TableWrapper,
} from '../ui/index.ts';

export interface SessionsTabProps {
  sessions: SessionRecord[];
  membersCount: number;
  planName: string;
  locale: Locale;
  canCreate: boolean;
  canEnd: boolean;
  checklist: Record<string, boolean>;
  onMarkChecklist: (key: string) => void;
  onOpenCreate: () => void;
  onJoinRoom: (sessionId: string) => void;
  onCopyRoomLink: (sessionId: string) => void;
  onCopyPublicRegLink: (sessionId: string) => void;
  onOpenInvites: (sessionId: string) => void;
  onOpenTicketing: (sessionId: string) => void;
  onRequestClose: (sessionId: string) => void;
  onSwitchToRoles: () => void;
}

export const SessionsTab: React.FC<SessionsTabProps> = ({
  sessions,
  membersCount,
  planName,
  locale,
  canCreate,
  canEnd,
  checklist,
  onMarkChecklist,
  onOpenCreate,
  onJoinRoom,
  onCopyRoomLink,
  onCopyPublicRegLink,
  onOpenInvites,
  onOpenTicketing,
  onRequestClose,
  onSwitchToRoles,
}) => {
  const isFa = locale === 'fa';
  const t = COPY[locale];
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'closed'>('all');

  const checklistDoneCount = ['firstRoom', 'copyLink', 'deviceCheck', 'moderationCheck'].filter(
    (k) => checklist[k],
  ).length;

  const activeCount = useMemo(() => sessions.filter((s) => s.status === 'active').length, [sessions]);
  const totalTickets = useMemo(
    () => sessions.reduce((acc, s) => acc + (s.registrationCount ?? 0), 0),
    [sessions],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sessions.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        s.template.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q)
      );
    });
  }, [sessions, search, statusFilter]);

  return (
    <div className="space-y-5">
      <PageHeader
        className="session-masthead"
        eyebrow={new Intl.DateTimeFormat(isFa ? 'fa-IR' : 'en-GB', {weekday: 'long', day: 'numeric', month: 'long'}).format(new Date())}
        title={isFa ? 'جلسه‌ها و وبینارها' : 'Sessions & Webinars'}
        description={isFa ? 'کلاس‌ها، لینک دعوت و بلیط‌های خود را مدیریت کنید.' : 'Manage your classes, invitations and tickets.'}
        actions={
          canCreate && (
            <Button variant="primary" size="md" leftIcon={<Plus className="w-4 h-4" />} onClick={onOpenCreate}>
              {t.startSession}
            </Button>
          )
        }
      />

      {/* Workspace Summary Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <MetricCard
          label={isFa ? 'جلسه‌های باز' : 'Active Sessions'}
          value={formatNumber(activeCount, locale)}
          icon={<Video className="w-4 h-4" />}
          tone="primary"
        />
        <MetricCard
          label={isFa ? 'کل جلسه‌ها' : 'Total Sessions'}
          value={formatNumber(sessions.length, locale)}
          icon={<CalendarDays className="w-4 h-4" />}
          tone="neutral"
        />
        <MetricCard
          label={isFa ? 'بلیط‌های ثبت‌شده' : 'Tickets Issued'}
          value={formatNumber(totalTickets, locale)}
          icon={<Ticket className="w-4 h-4" />}
          tone="info"
        />
        <MetricCard
          label={isFa ? 'اعضا و پلن' : 'Members & Plan'}
          value={formatNumber(membersCount, locale)}
          hint={planName}
          icon={<Users className="w-4 h-4" />}
          tone="success"
        />
      </div>

      {/* Onboarding Quick-Start Checklist when incomplete */}
      {checklistDoneCount < 4 && (
        <Card padding="md" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[var(--vr-ink)]">
              {isFa ? 'راه‌اندازی سریع در چهار قدم' : 'Quick-Start Checklist'}
            </h2>
            <StatusBadge tone="primary">
              {formatNumber(checklistDoneCount, locale)} / {formatNumber(4, locale)}
            </StatusBadge>
          </div>
          <div className="h-1.5 rounded-full bg-[var(--vr-surface-subtle)]" aria-hidden="true">
            <div className="h-full rounded-full bg-[var(--vr-accent)]" style={{width: checklistDoneCount * 25 + '%'}} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
            {[
              {
                key: 'firstRoom',
                labelFa: '۱. اولین جلسه را بسازید',
                labelEn: '1. Create first room',
                action: onOpenCreate,
              },
              {
                key: 'copyLink',
                labelFa: '۲. لینک دعوت را کپی کنید',
                labelEn: '2. Copy invite link',
                action: () => sessions[0] && onCopyRoomLink(sessions[0].id),
              },
              {
                key: 'deviceCheck',
                labelFa: '۳. دوربین و میکروفن را تست کنید',
                labelEn: '3. Test camera & mic',
                action: () => {
                  onMarkChecklist('deviceCheck');
                  if (sessions[0]) onJoinRoom(sessions[0].id);
                },
              },
              {
                key: 'moderationCheck',
                labelFa: '۴. نقش‌ها و دسترسی‌ها را ببینید',
                labelEn: '4. Review roles',
                action: () => {
                  onMarkChecklist('moderationCheck');
                  onSwitchToRoles();
                },
              },
            ].map((step) => {
              const done = Boolean(checklist[step.key]);
              return (
                <button
                  key={step.key}
                  type="button"
                  onClick={step.action}
                  disabled={
                    (step.key === 'firstRoom' && !canCreate) ||
                    (['copyLink', 'deviceCheck'].includes(step.key) && !sessions[0])
                  }
                  className={`disabled:opacity-60 disabled:cursor-not-allowed p-3 rounded-[var(--vr-radius-md)] border text-start flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                    done
                      ? 'bg-[var(--vr-success-soft)] border-[var(--vr-success)]/35 text-[var(--vr-ink)]'
                      : 'bg-[var(--vr-surface-subtle)] border-[var(--vr-border)] hover:border-[var(--vr-border-strong)] text-[var(--vr-ink)]'
                  }`}
                >
                  <span className="font-medium">{isFa ? step.labelFa : step.labelEn}</span>
                  {done && <Check className="w-4 h-4 text-[var(--vr-success)] shrink-0" />}
                </button>
              );
            })}
          </div>
        </Card>
      )}

      {/* Search & Status Filter */}
      {sessions.length > 0 && (
        <FilterBar>
          <div className="flex-1 min-w-[200px]">
            <SearchInput
              inputSize="sm"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onClear={() => setSearch('')}
              placeholder={isFa ? 'جستجوی عنوان یا شناسه جلسه…' : 'Search session title or ID...'}
            />
          </div>
          <SegmentedControl
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { value: 'all', label: isFa ? 'همه' : 'All' },
              { value: 'active', label: isFa ? 'فعال' : 'Active' },
              { value: 'closed', label: isFa ? 'بسته' : 'Closed' },
            ]}
          />
        </FilterBar>
      )}

      {sessions.length === 0 ? (
        <EmptyState
          icon={<Video className="w-5 h-5" />}
          title={isFa ? 'هنوز جلسه‌ای نساخته‌اید' : 'No live sessions yet'}
          description={
            isFa
              ? 'اولین کلاس آنلاین، وبینار یا جلسه را بسازید و لینک دعوت را با شرکت‌کنندگان به اشتراک بگذارید.'
              : 'Launch your first online class, webinar, or meeting immediately.'
          }
          action={
            canCreate && (
              <Button variant="primary" size="md" leftIcon={<Plus className="w-4 h-4" />} onClick={onOpenCreate}>
                {t.startSession}
              </Button>
            )
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title={isFa ? 'جلسه‌ای با این فیلتر پیدا نشد' : 'No matching sessions'}
          description={isFa ? 'عبارت جستجو یا فیلتر وضعیت را تغییر دهید.' : 'Adjust search or status filter.'}
        />
      ) : (
        <>
          {/* Mobile Cards (< md) */}
          <div className="md:hidden space-y-3">
            {filtered.map((s) => (
              <Card key={s.id} padding="md" className="space-y-3 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-bold text-sm text-[var(--vr-ink)] truncate">{s.title}</div>
                    <div className="text-[11px] text-[var(--vr-muted)] tabular-nums">
                      {s.template} · {s.joinPolicy} · {formatNumber(s.participantCount ?? 0, locale)}/
                      {formatNumber(s.maxParticipants, locale)}
                    </div>
                  </div>
                  <StatusBadge tone={s.status === 'active' ? 'success' : 'neutral'}>
                    {s.status === 'active' ? (isFa ? 'باز' : 'Active') : isFa ? 'بسته' : 'Closed'}
                  </StatusBadge>
                </div>

                <div className="flex flex-wrap gap-2">
                  {s.status === 'active' && (
                    <>
                      <Button variant="primary" size="sm" onClick={() => onJoinRoom(s.id)}>
                        {t.joinRoom}
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        iconOnly
                        aria-label={isFa ? 'کپی لینک' : 'Copy link'}
                        onClick={() => onCopyRoomLink(s.id)}
                      >
                        <Copy className="w-4 h-4" />
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => onOpenInvites(s.id)}>
                        {isFa ? 'دعوت' : 'Invites'}
                      </Button>
                    </>
                  )}
                  <Button
                    variant="secondary"
                    size="sm"
                    leftIcon={<Ticket className="w-4 h-4 text-[var(--vr-accent)]" />}
                    onClick={() => onOpenTicketing(s.id)}
                  >
                    {isFa ? 'بلیط' : 'Tickets'}
                  </Button>
                  {s.status === 'active' && canEnd && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-[var(--vr-danger)]"
                      onClick={() => onRequestClose(s.id)}
                    >
                      {isFa ? 'بستن' : 'Close'}
                    </Button>
                  )}
                </div>
              </Card>
            ))}
          </div>

          {/* Desktop Table (>= md) */}
          <TableWrapper className="hidden md:block">
            <table className="w-full text-sm text-start">
              <thead className="border-b border-[var(--vr-border)] bg-[var(--vr-surface-subtle)] text-xs text-[var(--vr-muted)]">
                <tr>
                  <th className="p-3.5 text-start font-semibold">{isFa ? 'عنوان' : 'Title'}</th>
                  <th className="p-3.5 text-start font-semibold">{isFa ? 'قالب / ورود' : 'Template / Policy'}</th>
                  <th className="p-3.5 text-start font-semibold">{isFa ? 'وضعیت' : 'Status'}</th>
                  <th className="p-3.5 text-start font-semibold">{isFa ? 'زمان' : 'Started'}</th>
                  <th className="p-3.5 text-end font-semibold">{isFa ? 'عملیات' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--vr-border)]">
                {filtered.map((s) => (
                  <tr key={s.id} className="hover:bg-[var(--vr-surface-subtle)]/60 transition-colors">
                    <td className="p-3.5">
                      <div className="font-semibold text-[var(--vr-ink)] flex flex-wrap items-center gap-2">
                        <span>{s.title}</span>
                        {s.publicRegistrationEnabled && (
                          <StatusBadge tone="success">{isFa ? 'ثبت‌نام عمومی' : 'Public Reg'}</StatusBadge>
                        )}
                      </div>
                      <div className="text-xs text-[var(--vr-muted)] tabular-nums mt-0.5">
                        {s.id.slice(0, 8)} · {formatNumber(s.participantCount ?? 0, locale)} /{' '}
                        {formatNumber(s.maxParticipants, locale)}
                        {(s.registrationCount ?? 0) > 0 &&
                          ` · ${formatNumber(s.registrationCount ?? 0, locale)} ${isFa ? 'بلیط' : 'tickets'}`}
                      </div>
                    </td>
                    <td className="p-3.5 text-xs text-[var(--vr-ink-soft)]">
                      <span>{s.template}</span>
                      <span className="mx-1.5 text-[var(--vr-muted)]">·</span>
                      <span>{s.joinPolicy}</span>
                    </td>
                    <td className="p-3.5 text-xs">
                      <StatusBadge tone={s.status === 'active' ? 'success' : 'neutral'}>
                        {s.status === 'active' ? (isFa ? 'باز' : 'Active') : isFa ? 'بسته' : 'Closed'}
                      </StatusBadge>
                    </td>
                    <td className="p-3.5 text-xs tabular-nums text-[var(--vr-muted)]">
                      {formatDateTime(s.scheduledFor || s.startedAt, locale)}
                    </td>
                    <td className="p-3.5">
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        {s.status === 'active' && (
                          <>
                            <Button variant="primary" size="xs" onClick={() => onJoinRoom(s.id)}>
                              {t.joinRoom}
                            </Button>
                            <Button
                              variant="secondary"
                              size="xs"
                              iconOnly
                              title={isFa ? 'کپی لینک اتاق' : 'Copy room link'}
                              aria-label={isFa ? 'کپی لینک اتاق' : 'Copy room link'}
                              onClick={() => onCopyRoomLink(s.id)}
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </Button>
                            <Button variant="secondary" size="xs" onClick={() => onOpenInvites(s.id)}>
                              {isFa ? 'دعوت' : 'Invites'}
                            </Button>
                          </>
                        )}
                        <Button
                          variant="secondary"
                          size="xs"
                          leftIcon={<Ticket className="w-3.5 h-3.5 text-[var(--vr-accent)]" />}
                          onClick={() => onOpenTicketing(s.id)}
                        >
                          {isFa ? 'بلیط و ثبت‌نام' : 'Tickets'}
                        </Button>
                        {s.status === 'active' && s.publicRegistrationEnabled && (
                          <Button
                            variant="secondary"
                            size="xs"
                            iconOnly
                            title={isFa ? 'کپی لینک ثبت‌نام عمومی' : 'Copy public registration link'}
                            aria-label={isFa ? 'کپی لینک ثبت‌نام عمومی' : 'Copy public registration link'}
                            onClick={() => onCopyPublicRegLink(s.id)}
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </Button>
                        )}
                        {s.status === 'active' && canEnd && (
                          <Button
                            variant="ghost"
                            size="xs"
                            className="text-[var(--vr-danger)]"
                            onClick={() => onRequestClose(s.id)}
                          >
                            {isFa ? 'بستن' : 'Close'}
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
  );
};
