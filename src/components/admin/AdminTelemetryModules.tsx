import React from 'react';
import { Activity, BarChart3, Building2, Wallet, Layers, Radio, RefreshCw } from 'lucide-react';
import { formatDateTime, formatNumber, formatToman, type Locale } from '../../shared/i18n.ts';
import {
  Card,
  EmptyState,
  Input,
  MetricCard,
  PageHeader,
  Select,
  StatusBadge,
} from '../ui/index.ts';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export interface OverviewModuleProps {
  overview: any;
  locale: Locale;
  dateFrom: string;
  dateTo: string;
  onDateFromChange: (v: string) => void;
  onDateToChange: (v: string) => void;
}

export const OverviewModule: React.FC<OverviewModuleProps> = ({
  overview,
  locale,
  dateFrom,
  dateTo,
  onDateFromChange,
  onDateToChange,
}) => {
  const isFa = locale === 'fa';
  const revenue = (amount: number) => amount === 0
    ? (isFa ? '۰ تومان' : '0 Toman')
    : formatToman(amount, locale);

  return (
    <div className="space-y-6">
      <PageHeader
        title={isFa ? 'نمای کلی پلتفرم' : 'Platform Overview'}
        description={
          isFa
            ? 'روند ثبت‌نام، درآمد و فعالیت اتاق‌های زنده'
            : 'Registrations, recurring revenue and live room activity'
        }
        actions={
          <div className="date-filter">
            <label>
              {isFa ? 'از تاریخ' : 'From'}
              <Input
                inputSize="sm"
                type="date"
                aria-label={isFa ? 'از تاریخ' : 'From date'}
                value={dateFrom}
                onChange={(e) => onDateFromChange(e.target.value)}
                className="w-36"
              />
            </label>
            <label>
              {isFa ? 'تا تاریخ' : 'To'}
              <Input
                inputSize="sm"
                type="date"
                aria-label={isFa ? 'تا تاریخ' : 'To date'}
                value={dateTo}
                onChange={(e) => onDateToChange(e.target.value)}
                className="w-36"
              />
            </label>
          </div>
        }
      />

      {!overview ? (
        <EmptyState title={isFa ? 'در حال بارگذاری آمار…' : 'Loading metrics...'} />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <MetricCard
              label={isFa ? 'کل کاربران دائمی' : 'Total Users'}
              value={formatNumber(overview.metrics.totalUsers, locale)}
              hint={`${isFa ? 'فعال:' : 'Active:'} ${formatNumber(overview.metrics.activeUsers, locale)} · ${
                isFa ? 'مهمان:' : 'Guests:'
              } ${formatNumber(overview.metrics.activeGuestSessions, locale)}`}
              icon={<Layers className="w-4 h-4" />}
              tone="primary"
            />
            <MetricCard
              label={isFa ? 'سازمان‌ها و آموزشگاه‌ها' : 'Organizations'}
              value={formatNumber(overview.metrics.totalOrganizations, locale)}
              hint={`${isFa ? 'فعال:' : 'Active:'} ${formatNumber(overview.metrics.activeOrganizations, locale)} · ${
                isFa ? 'پولی:' : 'Paid:'
              } ${formatNumber(overview.metrics.paidOrganizations, locale)}`}
              icon={<Building2 size={16} />}
              tone="info"
            />
            <MetricCard
              label={isFa ? 'درآمد ماهانه تکرارشونده (MRR)' : 'Monthly Recurring Revenue'}
              value={revenue(overview.metrics.mrrToman)}
              hint={`${isFa ? 'درآمد تاییدشده:' : 'Verified:'} ${revenue(overview.metrics.verifiedRevenueToman)}`}
              icon={<Wallet size={16} />}
              tone="success"
            />
            <MetricCard
              label={isFa ? 'اتاق‌ها و اتصالات زنده' : 'Live Rooms & WS'}
              value={`${formatNumber(overview.metrics.activeWsRooms, locale)} / ${formatNumber(overview.metrics.activeWsConnections, locale)}`}
              hint={`${isFa ? 'فضای ذخیره‌سازی:' : 'Storage:'} ${formatBytes(overview.metrics.storageBytes)}`}
              icon={<Radio className="w-4 h-4" />}
              tone="warning"
            />
          </div>

          <Card padding="lg" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[var(--vr-ink)]">
                {isFa ? 'روند ۱۴ روز اخیر (کاربران و جلسه‌ها)' : '14-Day Activity (Users & Sessions)'}
              </h2>
              <StatusBadge tone="neutral">
                {isFa
                  ? `نشست‌های فعال احراز هویت: ${formatNumber(overview.metrics.activeAuthSessions, locale)}`
                  : `Active Auth Sessions: ${overview.metrics.activeAuthSessions}`}
              </StatusBadge>
            </div>
            <div className="activity-chart h-44 flex items-end gap-1.5 sm:gap-2 pt-4">
              {(() => {
                const maxVal = Math.max(1, ...overview.dailyTrends.map((d: any) => d.users + d.sessions));
                return overview.dailyTrends.map((d: any, index: number) => {
                  const hPct = ((d.users + d.sessions) / maxVal) * 100;
                  return (
                    <div
                      key={d.date}
                      className="flex-1 flex flex-col items-center gap-1 min-w-0"
                      title={`${d.date}: ${d.users} users, ${d.sessions} events`}
                    >
                      <div className="w-full h-32 flex items-end">
                        <div
                          style={{ height: `${hPct}%` }}
                          className="activity-bar w-full rounded-t-[4px] bg-[var(--vr-accent)] opacity-85 hover:opacity-100 transition-opacity"
                        />
                      </div>
                      <span className={`text-[10px] text-[var(--vr-muted)] font-mono-tabular ${index % 3 ? 'invisible sm:visible' : ''}`}>
                        {d.date.slice(5)}
                      </span>
                    </div>
                  );
                });
              })()}
            </div>
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card padding="md" className="space-y-3">
              <h3 className="text-sm font-bold text-[var(--vr-ink)]">
                {isFa ? 'رخدادهای امنیتی اخیر' : 'Recent Security Events'}
              </h3>
              <div className="space-y-1 max-h-64 overflow-y-auto fv-palette-scroll divide-y divide-[var(--vr-border)] text-xs">
                {overview.recentSecurityEvents?.map((ev: any) => (
                  <div key={ev.id} className="flex items-center justify-between gap-2 py-2">
                    <span className="font-mono-tabular font-semibold text-[var(--vr-ink)]">{ev.eventType}</span>
                    <span className="text-[var(--vr-muted)] tabular-nums">
                      {ev.username || '-'} · {formatDateTime(ev.createdAt, locale)}
                    </span>
                  </div>
                ))}
              </div>
            </Card>

            <Card padding="md" className="space-y-3">
              <h3 className="text-sm font-bold text-[var(--vr-ink)]">
                {isFa ? 'آخرین گزارش‌های ممیزی' : 'Recent Audit Logs'}
              </h3>
              <div className="space-y-1 max-h-64 overflow-y-auto fv-palette-scroll divide-y divide-[var(--vr-border)] text-xs">
                {overview.recentAuditEvents?.map((ev: any) => (
                  <div key={ev.id} className="flex items-center justify-between gap-2 py-2">
                    <span className="font-mono-tabular font-semibold text-[var(--vr-ink)]">{ev.action}</span>
                    <span className="text-[var(--vr-muted)] tabular-nums">
                      {ev.actorEmail} · {formatDateTime(ev.createdAt, locale)}
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
};

export interface AnalyticsModuleProps {
  analyticsData: any;
  analyticsDays: number;
  onDaysChange: (d: number) => void;
  locale: Locale;
}

export const AnalyticsModule: React.FC<AnalyticsModuleProps> = ({
  analyticsData,
  analyticsDays,
  onDaysChange,
  locale,
}) => {
  const isFa = locale === 'fa';

  return (
    <div className="space-y-5">
      <PageHeader
        title={isFa ? 'تحلیل رشد و تعامل پلتفرم' : 'Platform Analytics'}
        actions={
          <Select
            selectSize="sm"
            value={analyticsDays}
            onChange={(e) => onDaysChange(Number(e.target.value))}
          >
            <option value={7}>{isFa ? '۷ روز اخیر' : 'Last 7 days'}</option>
            <option value={30}>{isFa ? '۳۰ روز اخیر' : 'Last 30 days'}</option>
            <option value={90}>{isFa ? '۹۰ روز اخیر' : 'Last 90 days'}</option>
          </Select>
        }
      />

      {!analyticsData ? (
        <EmptyState icon={<BarChart3 className="w-5 h-5" />} title={isFa ? 'در حال محاسبه…' : 'Loading analytics...'} />
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <MetricCard label="DAU" value={formatNumber(analyticsData.engagement.dau, locale)} tone="primary" />
            <MetricCard label="WAU" value={formatNumber(analyticsData.engagement.wau, locale)} tone="info" />
            <MetricCard label="MAU" value={formatNumber(analyticsData.engagement.mau, locale)} tone="neutral" />
            <MetricCard
              label={isFa ? 'نرخ تبدیل پولی' : 'Conversion'}
              value={`${analyticsData.engagement.conversionRatePercent}%`}
              tone="success"
            />
            <MetricCard
              label={isFa ? 'نرخ ریزش' : 'Churn Rate'}
              value={`${analyticsData.engagement.churnRatePercent}%`}
              tone="warning"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card padding="md" className="space-y-2 text-xs">
              <h3 className="font-bold text-sm text-[var(--vr-ink)] pb-1">
                {isFa ? 'توزیع نوع جلسات' : 'Session Template Breakdown'}
              </h3>
              <div className="divide-y divide-[var(--vr-border)]">
                {analyticsData.templateBreakdown?.map((item: any) => (
                  <div key={item.template} className="flex justify-between py-2 tabular-nums">
                    <span className="font-medium text-[var(--vr-ink)]">{item.template}</span>
                    <span className="font-bold">{formatNumber(item.count, locale)}</span>
                  </div>
                ))}
              </div>
            </Card>

            <Card padding="md" className="space-y-2 text-xs">
              <h3 className="font-bold text-sm text-[var(--vr-ink)] pb-1">
                {isFa ? 'توزیع اشتراک پلن‌ها' : 'Plan Distribution'}
              </h3>
              <div className="divide-y divide-[var(--vr-border)]">
                {analyticsData.planDistribution?.map((p: any) => (
                  <div key={p.slug} className="flex justify-between py-2 tabular-nums">
                    <span className="font-medium text-[var(--vr-ink)]">{isFa ? p.nameFa : p.nameEn}</span>
                    <span className="font-bold">{formatNumber(p.activeSubscriptions, locale)}</span>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
};

export interface HealthModuleProps {
  healthData: any;
  locale: Locale;
}

export const HealthModule: React.FC<HealthModuleProps> = ({ healthData, locale }) => {
  const isFa = locale === 'fa';

  return (
    <div className="space-y-5">
      <PageHeader
        title={isFa ? 'سلامت سیستم و تله‌متری زیرساخت' : 'System Health & Infrastructure'}
        description={
          isFa ? 'وضعیت اتصال پایگاه‌داده، وب‌سوکت و مصرف حافظه سرور' : 'Database connectivity, WebSocket gateway, and runtime telemetry'
        }
      />

      {!healthData ? (
        <EmptyState icon={<Activity className="w-5 h-5" />} title={isFa ? 'در حال دریافت وضعیت…' : 'Loading health data...'} />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <MetricCard
              label={isFa ? 'پایگاه داده' : 'Database'}
              value={healthData.database.connected ? 'CONNECTED' : 'ERROR'}
              hint={`${healthData.database.mode} · ${healthData.database.latencyMs}ms`}
              tone={healthData.database.connected ? 'success' : 'danger'}
            />
            <MetricCard
              label={isFa ? 'وب‌سوکت زنده' : 'WebSocket Gateway'}
              value={`${healthData.websocket.activeRooms} rooms`}
              hint={`${healthData.websocket.totalConnections} active sockets`}
              tone="primary"
            />
            <MetricCard
              label={isFa ? 'کارایی API' : 'API Telemetry'}
              value={`${healthData.api.avgLatencyMs}ms avg`}
              hint={`${healthData.api.totalApiRequests} reqs · ${healthData.api.errorRatePercent}% err`}
              icon={<RefreshCw className="w-4 h-4" />}
              tone="info"
            />
            <MetricCard
              label={isFa ? 'حافظه و زمان اجرا' : 'Runtime & Memory'}
              value={`${healthData.memory.heapUsedMb} MB heap`}
              hint={`${healthData.nodeVersion} · uptime ${healthData.uptimeSeconds}s`}
              tone="neutral"
            />
          </div>

          <Card padding="md" className="space-y-3 text-xs">
            <h2 className="font-bold text-sm text-[var(--vr-ink)]">
              {isFa ? 'وضعیت سرویس‌های جانبی و زیرساختی' : 'External Infrastructure Availability'}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 font-mono-tabular">
              <div className="vr-card-subtle p-3">
                Local Disk Storage: {formatBytes(healthData.storage.localDiskBytes)}
              </div>
              <div className="vr-card-subtle p-3">
                Email Provider Queue:{' '}
                {healthData.unavailableMetrics.emailSmtpQueue
                  ? 'Unavailable (EMAIL_PROVIDER_API_KEY not set)'
                  : 'Configured'}
              </div>
              <div className="vr-card-subtle p-3">
                SMS Provider Queue:{' '}
                {healthData.unavailableMetrics.smsGatewayQueue
                  ? 'Unavailable (SMS_PROVIDER_API_KEY not set)'
                  : 'Configured'}
              </div>
              <div className="vr-card-subtle p-3">
                External Object Storage: Unavailable (Using local disk storage)
              </div>
            </div>
          </Card>
        </>
      )}
    </div>
  );
};
