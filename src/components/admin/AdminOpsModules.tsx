import React, { useState } from 'react';
import { Download, Lock, Trash2, Unlock } from 'lucide-react';
import { formatDateTime, type Locale } from '../../shared/i18n.ts';
import type { PlatformSettingsRecord } from '../../shared/types.ts';
import { authFetch } from '../../lib/authClient.ts';
import {
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  FormField,
  Input,
  PageHeader,
  Select,
  StatusBadge,
  TableWrapper,
  Textarea,
} from '../ui/index.ts';

export interface AnnouncementsModuleProps {
  announcementsList: any[];
  locale: Locale;
  onReload: () => Promise<void>;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

export const AnnouncementsModule: React.FC<AnnouncementsModuleProps> = ({
  announcementsList,
  locale,
  onReload,
  onSuccess,
  onError,
}) => {
  const isFa = locale === 'fa';
  const [form, setForm] = useState({ title: '', message: '', severity: 'info', targetAudience: 'all' });

  return (
    <div className="space-y-5">
      <PageHeader title={isFa ? 'اطلاعیه‌ها و اعلان‌های سراسری' : 'Platform Announcements'} />

      <Card padding="md">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await authFetch('/api/admin/announcements', { method: 'POST', body: JSON.stringify(form) });
            if (!r.ok) {
              onError((await r.json()).error || 'Failed');
              return;
            }
            setForm({ title: '', message: '', severity: 'info', targetAudience: 'all' });
            await onReload();
            onSuccess(isFa ? 'اطلاعیه منتشر شد.' : 'Announcement published.');
          }}
          className="space-y-3 text-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <Input
              required
              inputSize="sm"
              placeholder={isFa ? 'عنوان اطلاعیه' : 'Title'}
              value={form.title}
              onChange={(e) => setForm((a) => ({ ...a, title: e.target.value }))}
            />
            <Select
              selectSize="sm"
              value={form.severity}
              onChange={(e) => setForm((a) => ({ ...a, severity: e.target.value }))}
            >
              <option value="info">info</option>
              <option value="success">success</option>
              <option value="warning">warning</option>
              <option value="critical">critical</option>
            </Select>
            <Select
              selectSize="sm"
              value={form.targetAudience}
              onChange={(e) => setForm((a) => ({ ...a, targetAudience: e.target.value }))}
            >
              <option value="all">{isFa ? 'همه کاربران' : 'All users'}</option>
              <option value="organizations">{isFa ? 'سازمان‌ها' : 'Organizations'}</option>
              <option value="admins">{isFa ? 'مدیران پلتفرم' : 'Admins only'}</option>
            </Select>
          </div>
          <Textarea
            required
            placeholder={isFa ? 'متن اطلاعیه…' : 'Announcement message...'}
            value={form.message}
            onChange={(e) => setForm((a) => ({ ...a, message: e.target.value }))}
            className="min-h-[76px] text-xs"
          />
          <Button type="submit" variant="primary" size="sm">
            {isFa ? 'انتشار اطلاعیه' : 'Publish'}
          </Button>
        </form>
      </Card>

      <div className="space-y-2.5">
        {announcementsList.length === 0 ? (
          <EmptyState title={isFa ? 'اطلاعیه‌ای وجود ندارد' : 'No announcements yet'} className="py-8" />
        ) : (
          announcementsList.map((a) => (
            <Card key={a.id} padding="md" className="flex flex-wrap items-start justify-between gap-3 text-xs">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-sm text-[var(--vr-ink)]">
                    {isFa ? a.titleFa : a.titleEn || a.titleFa}
                  </span>
                  <StatusBadge tone={a.status === 'published' ? 'success' : 'neutral'}>
                    {a.audience} · {a.status}
                  </StatusBadge>
                </div>
                <p className="text-[var(--vr-muted)] leading-relaxed">{isFa ? a.bodyFa : a.bodyEn || a.bodyFa}</p>
              </div>
              <div className="flex gap-1.5 shrink-0">
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={async () => {
                    await authFetch(`/api/admin/announcements/${a.id}`, {
                      method: 'PATCH',
                      body: JSON.stringify({ status: a.status === 'published' ? 'archived' : 'published' }),
                    });
                    await onReload();
                  }}
                >
                  {a.status === 'published' ? (isFa ? 'بایگانی' : 'Archive') : isFa ? 'انتشار' : 'Publish'}
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  iconOnly
                  aria-label="Delete announcement"
                  className="text-[var(--vr-danger)]"
                  onClick={async () => {
                    await authFetch(`/api/admin/announcements/${a.id}`, { method: 'DELETE' });
                    await onReload();
                  }}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            </Card>
          ))
        )}
      </div>
    </div>
  );
};

export interface SupportModuleProps {
  supportData: any;
  locale: Locale;
  onReload: () => Promise<void>;
}

export const SupportModule: React.FC<SupportModuleProps> = ({ supportData, locale, onReload }) => {
  const isFa = locale === 'fa';
  const [form, setForm] = useState({ subject: '', description: '', category: 'incident', priority: 'medium' });

  return (
    <div className="space-y-5">
      <PageHeader title={isFa ? 'تیکت‌های پشتیبانی و رخدادها' : 'Support & Incident Management'} />

      <Card padding="md">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await authFetch('/api/admin/support', { method: 'POST', body: JSON.stringify(form) });
            setForm({ subject: '', description: '', category: 'incident', priority: 'medium' });
            await onReload();
          }}
          className="space-y-2.5 text-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <Input
              required
              inputSize="sm"
              placeholder={isFa ? 'موضوع رخداد / تیکت' : 'Subject'}
              value={form.subject}
              onChange={(e) => setForm((f) => ({ ...f, subject: e.target.value }))}
            />
            <Select
              selectSize="sm"
              value={form.category}
              onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
            >
              <option value="incident">incident</option>
              <option value="billing">billing</option>
              <option value="abuse">abuse</option>
              <option value="general">general</option>
            </Select>
            <Select
              selectSize="sm"
              value={form.priority}
              onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value }))}
            >
              <option value="low">low</option>
              <option value="medium">medium</option>
              <option value="high">high</option>
              <option value="critical">critical</option>
            </Select>
          </div>
          <Textarea
            required
            placeholder={isFa ? 'شرح رخداد یا تیکت…' : 'Description...'}
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            className="min-h-[68px] text-xs"
          />
          <Button type="submit" variant="primary" size="sm">
            {isFa ? 'ثبت رکورد' : 'Create Ticket'}
          </Button>
        </form>
      </Card>

      <div className="space-y-2.5">
        {(supportData?.tickets || []).length === 0 ? (
          <EmptyState title={isFa ? 'تیکتی ثبت نشده' : 'No support tickets'} className="py-8" />
        ) : (
          supportData.tickets.map((tk: any) => (
            <Card key={tk.id} padding="md" className="space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-sm text-[var(--vr-ink)]">{tk.subject}</span>
                  <StatusBadge tone={tk.priority === 'critical' || tk.priority === 'high' ? 'danger' : 'neutral'}>
                    {tk.category} · {tk.priority}
                  </StatusBadge>
                </div>
                <Select
                  selectSize="sm"
                  value={tk.status}
                  onChange={async (e) => {
                    await authFetch(`/api/admin/support/${tk.id}`, {
                      method: 'PATCH',
                      body: JSON.stringify({ status: e.target.value }),
                    });
                    await onReload();
                  }}
                  className="w-36"
                >
                  <option value="open">open</option>
                  <option value="in_progress">in_progress</option>
                  <option value="resolved">resolved</option>
                  <option value="closed">closed</option>
                </Select>
              </div>
              <p className="text-[var(--vr-muted)]">{tk.description}</p>
            </Card>
          ))
        )}
      </div>
    </div>
  );
};

export interface AuditModuleProps {
  auditLogs: any[];
  locale: Locale;
  onDownloadCsv: (url: string, filename: string) => void;
}

export const AuditModule: React.FC<AuditModuleProps> = ({ auditLogs, locale, onDownloadCsv }) => {
  const isFa = locale === 'fa';

  return (
    <div className="space-y-4">
      <PageHeader
        title={isFa ? 'گزارش‌های ممیزی تغییرناپذیر' : 'Immutable Audit Logs'}
        actions={
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<Download className="w-3.5 h-3.5" />}
            onClick={() => onDownloadCsv('/api/admin/audit-logs/export', 'vornroom-audit-logs.csv')}
          >
            CSV
          </Button>
        }
      />

      {auditLogs.length === 0 ? (
        <EmptyState title={isFa ? 'رویدادی یافت نشد' : 'No audit logs'} className="py-8" />
      ) : (
        <>
          <div className="md:hidden space-y-2.5">
            {auditLogs.map((ev) => (
              <Card key={ev.id} padding="sm" className="space-y-1 text-xs">
                <div className="font-mono-tabular font-bold text-[var(--vr-ink)]">{ev.action}</div>
                <div className="text-[var(--vr-muted)]">
                  {ev.actorEmail || '-'} · {ev.targetType}:{ev.targetId || '-'}
                </div>
                <div className="text-[11px] tabular-nums text-[var(--vr-muted)]">
                  {formatDateTime(ev.createdAt, locale)}
                </div>
              </Card>
            ))}
          </div>

          <TableWrapper className="hidden md:block">
            <table className="w-full text-xs">
              <thead className="border-b border-[var(--vr-border)] bg-[var(--vr-surface-subtle)] text-[var(--vr-muted)]">
                <tr>
                  <th className="p-3 text-start font-semibold">{isFa ? 'عملیات' : 'Action'}</th>
                  <th className="p-3 text-start font-semibold">{isFa ? 'عامل' : 'Actor'}</th>
                  <th className="p-3 text-start font-semibold">{isFa ? 'هدف' : 'Target'}</th>
                  <th className="p-3 text-end font-semibold">{isFa ? 'زمان' : 'Time'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--vr-border)]">
                {auditLogs.map((ev) => (
                  <tr key={ev.id} className="hover:bg-[var(--vr-surface-subtle)]/60">
                    <td className="p-3 font-mono-tabular font-semibold text-[var(--vr-ink)]">{ev.action}</td>
                    <td className="p-3">{ev.actorEmail || '-'}</td>
                    <td className="p-3 font-mono-tabular">
                      {ev.targetType}:{ev.targetId || '-'}
                    </td>
                    <td className="p-3 text-end tabular-nums text-[var(--vr-muted)]">
                      {formatDateTime(ev.createdAt, locale)}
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

export interface SecurityModuleProps {
  securityData: any;
  locale: Locale;
  onReload: () => Promise<void>;
}

export const SecurityModule: React.FC<SecurityModuleProps> = ({ securityData, locale, onReload }) => {
  const isFa = locale === 'fa';
  const [revokeTarget, setRevokeTarget] = useState<any | null>(null);
  const [revoking, setRevoking] = useState(false);

  const confirmRevoke = async () => {
    if (!revokeTarget) return;
    setRevoking(true);
    try {
      await authFetch(`/api/admin/security/sessions/${revokeTarget.id}/revoke`, { method: 'POST' });
      setRevokeTarget(null);
      await onReload();
    } finally {
      setRevoking(false);
    }
  };

  if (!securityData) return null;

  return (
    <div className="space-y-5">
      <PageHeader title={isFa ? 'امنیت و نشست‌های فعال' : 'Security & Active Sessions'} />

      {securityData.lockedAccounts?.length > 0 && (
        <Card padding="md" className="space-y-2.5 border-[var(--vr-warning)]">
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--vr-warning)]">
            <Lock className="w-4 h-4" />
            <span>{isFa ? 'حساب‌های موقتاً قفل‌شده' : 'Locked Accounts'}</span>
          </div>
          <div className="divide-y divide-[var(--vr-border)]">
            {securityData.lockedAccounts.map((u: any) => (
              <div key={u.id} className="flex items-center justify-between gap-2 text-xs py-2">
                <span>
                  {u.displayName} (@{u.username}) · {u.failedLoginAttempts} failed attempts
                </span>
                <Button
                  variant="primary"
                  size="xs"
                  leftIcon={<Unlock className="w-3 h-3" />}
                  onClick={async () => {
                    await authFetch(`/api/admin/security/users/${u.id}/unlock`, { method: 'POST' });
                    await onReload();
                  }}
                >
                  {isFa ? 'رفع قفل' : 'Unlock'}
                </Button>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card padding="md" className="space-y-3">
        <h2 className="text-sm font-bold text-[var(--vr-ink)]">
          {isFa ? 'نشست‌های فعال پلتفرم' : 'Active Sessions'}
        </h2>
        <div className="max-h-72 overflow-y-auto fv-palette-scroll divide-y divide-[var(--vr-border)] text-xs">
          {securityData.activeSessions?.map((s: any) => (
            <div key={s.id} className="flex items-center justify-between gap-2 py-2.5">
              <div className="min-w-0">
                <div className="font-semibold text-[var(--vr-ink)]">
                  @{s.username} ({s.platformRole}) {s.isGuest ? '[GUEST]' : ''}
                </div>
                <div className="text-[11px] text-[var(--vr-muted)] font-mono-tabular truncate">
                  {s.ipAddress} · {s.userAgent}
                </div>
              </div>
              <Button variant="destructive" size="xs" onClick={() => setRevokeTarget(s)}>
                {isFa ? 'لغو نشست' : 'Revoke'}
              </Button>
            </div>
          ))}
        </div>
      </Card>

      <Card padding="md" className="space-y-2">
        <h2 className="text-sm font-bold text-[var(--vr-ink)]">
          {isFa ? 'گزارش رخدادهای امنیتی' : 'Security Events Stream'}
        </h2>
        <div className="max-h-72 overflow-y-auto fv-palette-scroll divide-y divide-[var(--vr-border)] text-xs">
          {securityData.securityEvents?.map((ev: any) => (
            <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="font-mono-tabular font-semibold text-[var(--vr-ink)]">
                {ev.eventType} ({ev.severity})
              </span>
              <span className="text-[var(--vr-muted)] tabular-nums">
                {ev.username || '-'} · {ev.ipAddress} · {formatDateTime(ev.createdAt, locale)}
              </span>
            </div>
          ))}
        </div>
      </Card>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        onConfirm={() => void confirmRevoke()}
        destructive
        busy={revoking}
        title={isFa ? 'نشست کاربری لغو شود؟' : 'Revoke this active session?'}
        description={revokeTarget ? `@${revokeTarget.username} (${revokeTarget.ipAddress})` : ''}
        confirmLabel={isFa ? 'لغو نشست' : 'Revoke'}
        cancelLabel={isFa ? 'انصراف' : 'Cancel'}
      />
    </div>
  );
};

export interface SettingsModuleProps {
  settings: PlatformSettingsRecord | null;
  onChange: (next: PlatformSettingsRecord) => void;
  locale: Locale;
  onSaved: (next: PlatformSettingsRecord) => Promise<void>;
  onError: (msg: string) => void;
}

export const SettingsModule: React.FC<SettingsModuleProps> = ({
  settings,
  onChange,
  locale,
  onSaved,
  onError,
}) => {
  const isFa = locale === 'fa';
  const [saving, setSaving] = useState(false);

  if (!settings) return null;

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setSaving(true);
        try {
          const r = await authFetch('/api/admin/settings', {
            method: 'PATCH',
            body: JSON.stringify(settings),
          });
          const d = await r.json();
          if (!r.ok) {
            onError(d.error || 'Failed');
            return;
          }
          await onSaved(d.settings);
        } finally {
          setSaving(false);
        }
      }}
      className="space-y-5"
    >
      <PageHeader
        title={isFa ? 'تنظیمات و پرچم‌های سراسری پلتفرم' : 'Platform Settings & Feature Flags'}
        actions={
          <Button type="submit" variant="primary" size="md" loading={saving}>
            {isFa ? 'ذخیره تنظیمات' : 'Save Settings'}
          </Button>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
        <Card padding="lg" className="space-y-3">
          <h2 className="font-bold text-sm text-[var(--vr-ink)]">
            {isFa ? 'سیاست‌های ثبت‌نام و امنیت' : 'Registration & Auth Policy'}
          </h2>
          <Checkbox
            checked={settings.registration.allowRegistration}
            onChange={(e) =>
              onChange({
                ...settings,
                registration: { ...settings.registration, allowRegistration: e.target.checked },
              })
            }
            label={isFa ? 'امکان ثبت‌نام عمومی' : 'Allow public registration'}
          />
          <Checkbox
            checked={settings.registration.allowGuestMode}
            onChange={(e) =>
              onChange({
                ...settings,
                registration: { ...settings.registration, allowGuestMode: e.target.checked },
              })
            }
            label={isFa ? 'امکان ورود مهمان (Guest Mode)' : 'Allow Guest Mode'}
          />
          <Checkbox
            checked={settings.registration.allowOptionalGoogleOAuth}
            onChange={(e) =>
              onChange({
                ...settings,
                registration: { ...settings.registration, allowOptionalGoogleOAuth: e.target.checked },
              })
            }
            label={isFa ? 'نمایش گزینه اختیاری Google OAuth' : 'Allow optional Google OAuth'}
          />
          <div className="grid grid-cols-2 gap-3 pt-2">
            <FormField label={isFa ? 'حداقل طول رمز عبور' : 'Min Password Length'}>
              <Input
                inputSize="sm"
                type="number"
                value={settings.registration.minPasswordLength}
                onChange={(e) =>
                  onChange({
                    ...settings,
                    registration: { ...settings.registration, minPasswordLength: Number(e.target.value) },
                  })
                }
              />
            </FormField>
            <FormField label={isFa ? 'آستانه قفل ورود ناموفق' : 'Max Failed Logins'}>
              <Input
                inputSize="sm"
                type="number"
                value={settings.registration.maxFailedLogins}
                onChange={(e) =>
                  onChange({
                    ...settings,
                    registration: { ...settings.registration, maxFailedLogins: Number(e.target.value) },
                  })
                }
              />
            </FormField>
          </div>
        </Card>

        <Card padding="lg" className="space-y-2.5">
          <h2 className="font-bold text-sm text-[var(--vr-ink)]">
            {isFa ? 'پرچم‌های قابلیت (Feature Flags)' : 'Global Feature Flags'}
          </h2>
          <div className="divide-y divide-[var(--vr-border)]">
            {(Object.keys(settings.featureFlags) as (keyof PlatformSettingsRecord['featureFlags'])[]).map((flag) => (
              <div key={flag} className="py-2">
                <Checkbox
                  checked={settings.featureFlags[flag]}
                  onChange={(e) =>
                    onChange({
                      ...settings,
                      featureFlags: { ...settings.featureFlags, [flag]: e.target.checked },
                    })
                  }
                  label={<span className="font-mono-tabular">{flag}</span>}
                />
              </div>
            ))}
          </div>
        </Card>
      </div>
    </form>
  );
};
