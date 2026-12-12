import React from 'react';
import { CheckCircle2, CreditCard } from 'lucide-react';
import { COPY, formatNumber, formatToman, type Locale } from '../../shared/i18n.ts';
import type { PlanRecord } from '../../shared/types.ts';
import { authFetch } from '../../lib/authClient.ts';
import {
  Button,
  Card,
  PageHeader,
  SegmentedControl,
  StatusBadge,
} from '../ui/index.ts';

export interface BillingTabProps {
  orgId: string;
  currentPlan: PlanRecord | null;
  plans: PlanRecord[];
  payments: any[];
  billingPeriod: 'monthly' | 'annual';
  onBillingPeriodChange: (p: 'monthly' | 'annual') => void;
  paymentMode?: string;
  locale: Locale;
  onRefreshMe: () => Promise<void>;
  onReload: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export const BillingTab: React.FC<BillingTabProps> = ({
  orgId,
  currentPlan,
  plans,
  payments,
  billingPeriod,
  onBillingPeriodChange,
  paymentMode,
  locale,
  onRefreshMe,
  onReload,
  onNotice,
  onError,
}) => {
  const isFa = locale === 'fa';
  const t = COPY[locale];

  const startUpgrade = async (planId: number) => {
    const resp = await authFetch(`/api/orgs/${orgId}/billing/checkout`, {
      method: 'POST',
      body: JSON.stringify({ planId, billingPeriod }),
    });
    const data = await resp.json().catch(() => null);
    if (!resp.ok) {
      onError(data?.error || (isFa ? 'شروع پرداخت ناموفق بود.' : 'Unable to start checkout.'));
      return;
    }
    if (data?.redirectUrl) {
      window.location.assign(data.redirectUrl);
      return;
    }
    await onRefreshMe();
    await onReload();
    onNotice(isFa ? 'خرید آزمایشی ثبت شد (فقط محیط توسعه).' : 'Simulated purchase recorded (development only).');
  };

  const verifySandboxPayment = async (referenceCode: string, outcome: 'verified' | 'failed') => {
    await authFetch(`/api/orgs/${orgId}/billing/verify-sandbox`, {
      method: 'POST',
      body: JSON.stringify({ referenceCode, outcome }),
    });
    await onRefreshMe();
    await onReload();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={isFa ? 'اشتراک و مالی' : 'Billing & Plans'}
        description={
          isFa ? 'مدیریت پلن فعال، ارتقای ظرفیت اتاق و تاریخچه تراکنش‌ها' : 'Manage workspace plan, room capacity, and billing invoices'
        }
        actions={
          <SegmentedControl
            value={billingPeriod}
            onChange={onBillingPeriodChange}
            options={[
              { value: 'monthly', label: t.monthly },
              { value: 'annual', label: t.annual },
            ]}
          />
        }
      />

      <Card padding="md" className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-[var(--vr-radius-md)] bg-[var(--vr-primary-soft)] text-[var(--vr-primary)] dark:text-[var(--vr-peach)] inline-flex items-center justify-center shrink-0">
            <CreditCard className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xs text-[var(--vr-muted)]">{isFa ? 'پلن فعلی فضای کاری' : 'Current Active Plan'}</div>
            <div className="text-base sm:text-lg font-bold text-[var(--vr-ink)]">
              {isFa ? currentPlan?.nameFa : currentPlan?.nameEn}
            </div>
          </div>
        </div>
        <StatusBadge tone="primary">
          {billingPeriod === 'annual' ? t.annual : t.monthly}
        </StatusBadge>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {plans.map((p) => {
          const amount = billingPeriod === 'annual' ? p.annualToman : p.monthlyToman;
          const isCurrent = currentPlan?.id === p.id;
          return (
            <Card
              key={p.id}
              padding="lg"
              className={`flex flex-col justify-between gap-4 ${
                isCurrent ? 'border-[var(--vr-accent)] bg-[var(--vr-primary-soft)]/20' : ''
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-bold text-base text-[var(--vr-ink)]">{isFa ? p.nameFa : p.nameEn}</div>
                  {isCurrent && <StatusBadge tone="success">{isFa ? 'فعال' : 'Active'}</StatusBadge>}
                </div>
                <div className="text-2xl font-bold tabular-nums text-[var(--vr-ink)]">
                  {formatToman(amount, locale)}
                </div>
                <ul className="text-xs text-[var(--vr-muted)] space-y-1.5 pt-2 border-t border-[var(--vr-border)]">
                  <li className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[var(--vr-accent)] shrink-0" />
                    <span>{isFa ? `تا ${formatNumber(p.maxParticipants, locale)} نفر هم‌زمان` : `Up to ${p.maxParticipants} seats`}</span>
                  </li>
                  <li className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[var(--vr-accent)] shrink-0" />
                    <span>{isFa ? `${formatNumber(p.maxMembers, locale)} عضو سازمان` : `${p.maxMembers} org members`}</span>
                  </li>
                </ul>
              </div>
              <Button
                variant={isCurrent ? 'secondary' : 'primary'}
                size="md"
                disabled={
                  isCurrent ||
                  amount === 0 ||
                  (paymentMode === 'unconfigured' && amount > 0)
                }
                onClick={() => void startUpgrade(p.id)}
                className="w-full"
              >
                {isCurrent
                  ? isFa ? 'پلن فعلی' : 'Current'
                  : paymentMode === 'unconfigured' && amount > 0
                    ? isFa ? 'درگاه پرداخت فعال نیست' : 'Checkout unavailable'
                    : isFa ? 'ارتقا به این پلن' : 'Upgrade'}
              </Button>
            </Card>
          );
        })}
      </div>

      {payments.length > 0 && (
        <Card padding="md" className="space-y-3">
          <h3 className="text-sm font-bold text-[var(--vr-ink)]">
            {isFa ? 'تاریخچه پرداخت‌ها' : 'Payment History'}
          </h3>
          <div className="divide-y divide-[var(--vr-border)]">
            {payments.map((pay) => (
              <div key={pay.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono-tabular font-semibold text-[var(--vr-ink)]">{pay.referenceCode}</span>
                  <span className="tabular-nums text-[var(--vr-ink-soft)]">{formatToman(pay.amountToman, locale)}</span>
                  <StatusBadge
                    tone={
                      pay.status === 'verified' ? 'success' : pay.status === 'pending' ? 'warning' : 'danger'
                    }
                  >
                    {pay.status}
                  </StatusBadge>
                </div>
                {pay.status === 'pending' && paymentMode === 'simulation' && (
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="primary"
                      size="xs"
                      onClick={() => void verifySandboxPayment(pay.referenceCode, 'verified')}
                    >
                      {isFa ? 'تایید آزمایشی' : 'Verify Success'}
                    </Button>
                    <Button
                      variant="destructive"
                      size="xs"
                      onClick={() => void verifySandboxPayment(pay.referenceCode, 'failed')}
                    >
                      {isFa ? 'ناموفق' : 'Simulate Failure'}
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
};
