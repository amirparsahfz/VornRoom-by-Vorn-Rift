import React, { useState } from 'react';
import type { Locale } from '../../shared/i18n.ts';
import { authFetch } from '../../lib/authClient.ts';
import { Button, Card, ConfirmDialog, EmptyState, PageHeader, StatusBadge } from '../ui/index.ts';

export interface TenantControlsTabProps {
  organizations: any[];
  locale: Locale;
  onReload: () => Promise<void>;
}

export const TenantControlsTab: React.FC<TenantControlsTabProps> = ({
  organizations,
  locale,
  onReload,
}) => {
  const isFa = locale === 'fa';
  const [confirmOrg, setConfirmOrg] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);

  const handleConfirmToggle = async () => {
    if (!confirmOrg) return;
    setBusy(true);
    try {
      await authFetch(`/api/admin/orgs/${confirmOrg.id}/toggle-emergency`, { method: 'POST' });
      setConfirmOrg(null);
      await onReload();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={isFa ? 'همه سازمان‌های پلتفرم' : 'Platform Super Admin Tenants'}
        description={
          isFa ? 'نظارت سریع و توقف یا فعال‌سازی اضطراری سازمان‌ها' : 'Quick platform tenant oversight and emergency switches'
        }
      />

      <Card padding="md" className="space-y-2.5">
        {organizations.length === 0 ? (
          <EmptyState title={isFa ? 'سازمانی یافت نشد' : 'No organizations found'} className="py-8" />
        ) : (
          organizations.map((org: any) => (
            <div
              key={org.id}
              className="vr-card-subtle p-3.5 flex flex-wrap items-center justify-between gap-3 text-sm"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-[var(--vr-ink)] truncate">{org.name}</span>
                  <StatusBadge tone={org.emergencyDisabled ? 'danger' : 'success'}>
                    {org.emergencyDisabled ? (isFa ? 'متوقف‌شده' : 'Disabled') : isFa ? 'فعال' : 'Active'}
                  </StatusBadge>
                </div>
                <div className="text-xs text-[var(--vr-muted)] font-mono-tabular mt-0.5 truncate">
                  {org.id} · {org.workspaceType}
                </div>
              </div>
              <Button
                variant={org.emergencyDisabled ? 'primary' : 'destructive'}
                size="xs"
                onClick={() => setConfirmOrg(org)}
              >
                {org.emergencyDisabled
                  ? isFa ? 'فعال کردن' : 'Re-enable'
                  : isFa ? 'توقف اضطراری' : 'Emergency Disable'}
              </Button>
            </div>
          ))
        )}
      </Card>

      <ConfirmDialog
        open={Boolean(confirmOrg)}
        onClose={() => setConfirmOrg(null)}
        onConfirm={() => void handleConfirmToggle()}
        destructive={!confirmOrg?.emergencyDisabled}
        busy={busy}
        title={
          confirmOrg?.emergencyDisabled
            ? isFa ? 'سازمان دوباره فعال شود؟' : 'Re-enable organization?'
            : isFa ? 'توقف اضطراری برای این سازمان فعال شود؟' : 'Emergency disable this organization?'
        }
        description={confirmOrg ? `${confirmOrg.name} (${confirmOrg.id})` : ''}
        confirmLabel={
          confirmOrg?.emergencyDisabled
            ? isFa ? 'بله، فعال کن' : 'Re-enable'
            : isFa ? 'توقف اضطراری' : 'Disable'
        }
        cancelLabel={isFa ? 'انصراف' : 'Cancel'}
      />
    </div>
  );
};
