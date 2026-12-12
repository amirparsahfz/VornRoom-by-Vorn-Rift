import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext.tsx';
import { COPY, formatNumber, formatToman } from '../../shared/i18n.ts';
import type { PlanRecord } from '../../shared/types.ts';
import { Button } from '../ui/Button.tsx';
import { SegmentedControl, TableWrapper } from '../ui/DataDisplay.tsx';
import { AlertBanner } from '../ui/Overlay.tsx';
import { Card, Skeleton } from '../ui/Surface.tsx';

export const PricingPage: React.FC<{ onOpenAuth: () => void }> = ({ onOpenAuth }) => {
  const { locale, navigate, firebaseUser, isGuest } = useApp();
  const isFa = locale === 'fa';
  const t = COPY[locale];

  const [plans, setPlans] = useState<PlanRecord[]>([]);
  const [plansLoading, setPlansLoading] = useState(true);
  const [plansError, setPlansError] = useState(false);
  const [billingPeriod, setBillingPeriod] = useState<'monthly' | 'annual'>('monthly');

  const loadPlans = useCallback(async () => {
    setPlansLoading(true);
    setPlansError(false);
    try {
      const r = await fetch('/api/public/plans');
      if (!r.ok) throw new Error('plans');
      const d = await r.json();
      setPlans(Array.isArray(d.plans) ? d.plans : []);
    } catch {
      setPlansError(true);
    } finally {
      setPlansLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPlans();
  }, [loadPlans]);

  const startAction = () => {
    if (firebaseUser && !isGuest) navigate('/dashboard');
    else onOpenAuth();
  };

  const planPrice = (plan: PlanRecord) => (billingPeriod === 'annual' ? plan.annualToman : plan.monthlyToman);
  const featureRows: {
    key: string;
    fa: string;
    en: string;
    render: (plan: PlanRecord) => string;
  }[] = [
    {
      key: 'capacity',
      fa: 'ظرفیت اتاق',
      en: 'Room capacity',
      render: (p) => `${formatNumber(p.maxParticipants, locale)} ${isFa ? 'نفر' : 'seats'}`,
    },
    {
      key: 'duration',
      fa: 'طول هر جلسه',
      en: 'Session length',
      render: (p) => `${formatNumber(p.maxDurationMinutes, locale)} ${isFa ? 'دقیقه' : 'min'}`,
    },
    {
      key: 'members',
      fa: 'اعضای سازمان',
      en: 'Org members',
      render: (p) => formatNumber(p.maxMembers, locale),
    },
    {
      key: 'recording',
      fa: 'ضبط و فضا',
      en: 'Recording',
      render: (p) =>
        p.recordingAllowed
          ? `${formatNumber(Math.round((p.storageQuotaMb / 1024) * 10) / 10, locale)} GB`
          : isFa
            ? 'ندارد'
            : 'Off',
    },
    {
      key: 'breakouts',
      fa: 'اتاق گروهی',
      en: 'Breakouts',
      render: (p) => (p.breakoutAllowed ? (isFa ? 'دارد' : 'Included') : '—'),
    },
    {
      key: 'ai',
      fa: 'اعتبار هوش مصنوعی',
      en: 'AI credits / month',
      render: (p) => formatNumber(p.aiMonthlyCredits, locale),
    },
  ];

  return (
    <div className="vr-container py-10 sm:py-14 space-y-8">
      <header className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <div className="text-xs font-semibold text-[var(--vr-accent)]">{isFa ? 'تعرفه‌ها' : 'Pricing'}</div>
          <h1 className="vr-hero-title">
            {isFa ? 'قیمت شفاف؛ بدون ستاره، بدون پاورقی' : 'Clear pricing, with nothing in fine print'}
          </h1>
          <p className="text-sm text-[var(--vr-muted)]">{t.capacityLimitNote}</p>
        </div>

        <SegmentedControl
          value={billingPeriod}
          onChange={setBillingPeriod}
          options={[
            { value: 'monthly', label: t.monthly },
            { value: 'annual', label: t.annual },
          ]}
        />
      </header>

      {plansLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[0, 1, 2].map((i) => (
            <Card key={i} padding="lg" className="space-y-3">
              <Skeleton className="h-5 w-1/3" />
              <Skeleton className="h-8 w-1/2" />
              <Skeleton className="h-24 w-full" />
            </Card>
          ))}
        </div>
      ) : plansError ? (
        <Card padding="lg" className="space-y-4">
          <h2 className="text-base font-bold text-[var(--vr-ink)]">
            {isFa ? 'تعرفه‌ها بالا نیومد' : 'Pricing did not load'}
          </h2>
          <p className="text-sm text-[var(--vr-muted)]">
            {isFa
              ? 'اینترنتت رو چک کن و دوباره بزن. اگه باز هم نشد، از راهنما یا فرم تماس بهمون خبر بده.'
              : 'Check your connection and retry, or reach out through the help page.'}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm" onClick={() => void loadPlans()}>
              {isFa ? 'تلاش دوباره' : 'Try again'}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => navigate('/help')}>
              {t.navHelp}
            </Button>
          </div>
        </Card>
      ) : plans.length === 0 ? (
        <Card padding="lg" className="space-y-4">
          <h2 className="text-base font-bold text-[var(--vr-ink)]">
            {isFa ? 'هنوز پلنی منتشر نشده' : 'No plans published yet'}
          </h2>
          <Button variant="secondary" size="sm" onClick={() => void loadPlans()}>
            {isFa ? 'بارگذاری مجدد' : 'Reload'}
          </Button>
        </Card>
      ) : (
        <>
          <div className="hidden md:block">
            <TableWrapper>
              <table className="w-full border-collapse text-sm text-start">
                <caption className="sr-only">{isFa ? 'مقایسه پلن‌ها' : 'Plan comparison'}</caption>
                <thead className="bg-[var(--vr-surface-subtle)] border-b border-[var(--vr-border)]">
                  <tr>
                    <th scope="col" className="text-start align-bottom p-4 w-1/4 text-xs font-semibold text-[var(--vr-muted)] uppercase">
                      {isFa ? 'امکانات' : 'Included'}
                    </th>
                    {plans.map((plan) => (
                      <th key={plan.id} scope="col" className="text-start align-bottom p-4 border-s border-[var(--vr-border)]">
                        <div className="text-base font-bold text-[var(--vr-ink)]">{isFa ? plan.nameFa : plan.nameEn}</div>
                        <div className="text-xs font-normal text-[var(--vr-muted)] mt-0.5">{isFa ? plan.targetFa : plan.targetEn}</div>
                        <div className="mt-3 text-xl font-bold tabular-nums text-[var(--vr-primary)] dark:text-[var(--vr-peach)]">
                          {formatToman(planPrice(plan), locale)}
                        </div>
                        <div className="text-[11px] font-normal text-[var(--vr-muted)]">
                          {billingPeriod === 'annual' ? (isFa ? 'سالانه' : 'per year') : isFa ? 'ماهانه' : 'per month'}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--vr-border)]">
                  {featureRows.map((row) => (
                    <tr key={row.key}>
                      <th scope="row" className="text-start p-4 font-medium text-xs text-[var(--vr-muted)]">
                        {isFa ? row.fa : row.en}
                      </th>
                      {plans.map((plan) => (
                        <td key={plan.id} className="p-4 border-s border-[var(--vr-border)] tabular-nums text-xs sm:text-sm font-semibold text-[var(--vr-ink)]">
                          {row.render(plan)}
                        </td>
                      ))}
                    </tr>
                  ))}
                  <tr>
                    <td className="p-4" />
                    {plans.map((plan) => (
                      <td key={plan.id} className="p-4 border-s border-[var(--vr-border)]">
                        <Button variant="primary" size="md" className="w-full" onClick={startAction}>
                          {plan.monthlyToman === 0 ? t.startFree : isFa ? 'انتخاب این پلن' : 'Select plan'}
                        </Button>
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </TableWrapper>
          </div>

          <div className="md:hidden space-y-4">
            {plans.map((plan) => (
              <Card key={plan.id} padding="md" className="space-y-3">
                <div className="flex items-baseline justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-[var(--vr-ink)]">{isFa ? plan.nameFa : plan.nameEn}</h2>
                    <p className="text-xs text-[var(--vr-muted)]">{isFa ? plan.targetFa : plan.targetEn}</p>
                  </div>
                  <div className="text-base font-bold tabular-nums text-[var(--vr-primary)] dark:text-[var(--vr-peach)] shrink-0">
                    {formatToman(planPrice(plan), locale)}
                  </div>
                </div>
                <dl className="divide-y divide-[var(--vr-border)] border-t border-[var(--vr-border)] text-xs">
                  {featureRows.map((row) => (
                    <div key={row.key} className="flex justify-between gap-4 py-2">
                      <dt className="text-[var(--vr-muted)]">{isFa ? row.fa : row.en}</dt>
                      <dd className="font-semibold tabular-nums text-[var(--vr-ink)]">{row.render(plan)}</dd>
                    </div>
                  ))}
                </dl>
                <Button variant="primary" size="md" className="w-full" onClick={startAction}>
                  {plan.monthlyToman === 0 ? t.startFree : isFa ? 'انتخاب این پلن' : 'Select plan'}
                </Button>
              </Card>
            ))}
          </div>

          <AlertBanner tone="info" className="max-w-2xl">
            {t.paymentNotice}
          </AlertBanner>
        </>
      )}
    </div>
  );
};
