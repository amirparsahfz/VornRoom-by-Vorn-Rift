import React, { useState } from 'react';
import { Copy, KeyRound, Webhook } from 'lucide-react';
import { formatDateTime, type Locale } from '../../shared/i18n.ts';
import { authFetch } from '../../lib/authClient.ts';
import { AlertBanner, Button, Card, EmptyState, Input, PageHeader, StatusBadge } from '../ui/index.ts';

export interface DevelopersTabProps {
  orgId: string;
  apiKeys: any[];
  webhooks: any[];
  auditEvents: any[];
  canManageApi: boolean;
  locale: Locale;
  onReload: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export const DevelopersTab: React.FC<DevelopersTabProps> = ({
  orgId,
  apiKeys,
  webhooks,
  auditEvents,
  canManageApi,
  locale,
  onReload,
  onNotice,
  onError,
}) => {
  const isFa = locale === 'fa';
  const [newKeyName, setNewKeyName] = useState('');
  const [revealedSecretKey, setRevealedSecretKey] = useState<string | null>(null);
  const [newWebhookUrl, setNewWebhookUrl] = useState('');
  const [newWebhookSecret, setNewWebhookSecret] = useState('');

  const createApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeyName.trim()) return;
    const resp = await authFetch(`/api/orgs/${orgId}/api-keys`, {
      method: 'POST',
      body: JSON.stringify({ name: newKeyName.trim(), scopes: ['sessions:read', 'attendance:read'] }),
    });
    const d = await resp.json();
    if (resp.ok) {
      setRevealedSecretKey(d.secretOnce);
      setNewKeyName('');
      await onReload();
    }
  };

  const createWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWebhookUrl.trim()) return;
    const resp = await authFetch(`/api/orgs/${orgId}/webhooks`, {
      method: 'POST',
      body: JSON.stringify({
        url: newWebhookUrl.trim(),
        events: ['session.created', 'session.ended', 'participant.joined', 'recording.ready'],
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      onError(data.error || (isFa ? 'ثبت وب‌هوک انجام نشد.' : 'Could not register webhook.'));
      return;
    }
    setNewWebhookUrl('');
    setNewWebhookSecret(String(data.signingSecretOnce || ''));
    onNotice(
      isFa
        ? 'وب‌هوک ثبت شد. کلید امضا را همین حالا ذخیره کنید؛ دیگر نمایش داده نمی‌شود.'
        : 'Webhook registered. Save the signing secret now; it will not be shown again.',
    );
    await onReload();
  };

  const copySecret = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onNotice(isFa ? 'کلید کپی شد.' : 'Secret copied.');
    } catch {
      onNotice(isFa ? 'دسترسی به کلیپ‌بورد در دسترس نیست.' : 'Clipboard access unavailable.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={isFa ? 'API، وب‌هوک‌ها و گزارش ممیزی' : 'API, Webhooks & Audit Log'}
        description={
          isFa
            ? 'اتصال سیستم‌های بیرونی (LMS)، دریافت رویدادهای زنده و بررسی گزارش فعالیت‌ها'
            : 'Integrate external LMS tools, receive signed webhook events, and review security logs'
        }
      />

      {canManageApi && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card padding="md" className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-[var(--vr-ink)]">
              <KeyRound className="w-4 h-4 text-[var(--vr-accent)]" />
              <span>{isFa ? 'کلیدهای API (/api/v1)' : 'Scoped Public API Keys (/api/v1)'}</span>
            </div>

            <form onSubmit={createApiKey} className="flex flex-col sm:flex-row gap-2">
              <Input
                required
                inputSize="sm"
                value={newKeyName}
                onChange={(e) => setNewKeyName(e.target.value)}
                placeholder={isFa ? 'برچسب کلید (مثلاً: Moodle)' : 'Key label (e.g. Moodle LMS)'}
                className="flex-1 min-w-0"
              />
              <Button type="submit" variant="primary" size="sm" className="shrink-0">
                {isFa ? 'ساخت کلید' : 'Create Key'}
              </Button>
            </form>

            {revealedSecretKey && (
              <AlertBanner tone="warning" onDismiss={() => setRevealedSecretKey(null)}>
                <code dir="ltr" className="block break-all text-[11px] font-mono-tabular">
                  {revealedSecretKey}
                </code>
              </AlertBanner>
            )}

            <div className="divide-y divide-[var(--vr-border)]">
              {apiKeys.length === 0 ? (
                <p className="text-xs text-[var(--vr-muted)] py-2">
                  {isFa ? 'هنوز کلیدی نساخته‌اید.' : 'No API keys created yet.'}
                </p>
              ) : (
                apiKeys.map((k) => (
                  <div key={k.id} className="flex items-center justify-between gap-2 text-xs py-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono-tabular font-medium text-[var(--vr-ink)] truncate">
                        {k.name} ({k.keyPrefix}…)
                      </span>
                      {k.revokedAt && <StatusBadge tone="danger">{isFa ? 'لغوشده' : 'Revoked'}</StatusBadge>}
                    </div>
                    {!k.revokedAt && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-[var(--vr-danger)]"
                        onClick={async () => {
                          await authFetch(`/api/orgs/${orgId}/api-keys/${k.id}`, { method: 'DELETE' });
                          await onReload();
                        }}
                      >
                        {isFa ? 'لغو' : 'Revoke'}
                      </Button>
                    )}
                  </div>
                ))
              )}
            </div>
          </Card>

          <Card padding="md" className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-[var(--vr-ink)]">
              <Webhook className="w-4 h-4 text-[var(--vr-accent)]" />
              <span>{isFa ? 'وب‌هوک‌های امضاشده' : 'Signed Webhooks'}</span>
            </div>

            <form onSubmit={createWebhook} className="flex flex-col sm:flex-row gap-2">
              <Input
                required
                inputSize="sm"
                type="url"
                dir="ltr"
                value={newWebhookUrl}
                onChange={(e) => setNewWebhookUrl(e.target.value)}
                placeholder="https://lms.example.com/webhooks/vornroom"
                className="flex-1 min-w-0"
              />
              <Button type="submit" variant="primary" size="sm" className="shrink-0">
                {isFa ? 'ثبت' : 'Register'}
              </Button>
            </form>

            {newWebhookSecret && (
              <AlertBanner tone="warning" onDismiss={() => setNewWebhookSecret('')}>
                <div className="space-y-2">
                  <div className="font-semibold">
                    {isFa ? 'کلید امضای وب‌هوک — فقط یک‌بار نمایش داده می‌شود' : 'Webhook signing secret — shown only once'}
                  </div>
                  <code dir="ltr" className="block break-all text-[11px] font-mono-tabular">
                    {newWebhookSecret}
                  </code>
                  <Button
                    variant="secondary"
                    size="sm"
                    leftIcon={<Copy className="w-3.5 h-3.5" />}
                    onClick={() => void copySecret(newWebhookSecret)}
                  >
                    {isFa ? 'کپی کلید' : 'Copy secret'}
                  </Button>
                </div>
              </AlertBanner>
            )}

            <div className="divide-y divide-[var(--vr-border)] text-xs">
              {webhooks.length === 0 ? (
                <p className="text-[var(--vr-muted)] py-2">
                  {isFa ? 'وب‌هوکی ثبت نشده است.' : 'No webhooks registered yet.'}
                </p>
              ) : (
                webhooks.map((w) => (
                  <div key={w.id} className="py-2 font-mono-tabular text-[var(--vr-ink)] truncate" dir="ltr">
                    {w.url}
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      )}

      <Card padding="md" className="space-y-3">
        <h2 className="text-sm sm:text-base font-bold text-[var(--vr-ink)]">
          {isFa ? 'گزارش ممیزی امنیتی' : 'Security Audit Log'}
        </h2>
        {auditEvents.length === 0 ? (
          <EmptyState title={isFa ? 'رویدادی ثبت نشده' : 'No audit events recorded'} className="py-8" />
        ) : (
          <div className="max-h-72 overflow-y-auto fv-palette-scroll divide-y divide-[var(--vr-border)] text-xs">
            {auditEvents.map((ev) => (
              <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <span className="font-mono-tabular font-semibold text-[var(--vr-ink)]">{ev.action}</span>
                <span className="text-[var(--vr-muted)] tabular-nums">
                  {ev.actorEmail} · {formatDateTime(ev.createdAt, locale)}
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};
