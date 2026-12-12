import React, { useEffect, useState } from 'react';
import { Gauge } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import {
  getPerformanceState,
  setPerformanceMode,
  subscribePerformance,
  type PerfMode,
  type PerfTier,
} from '../lib/performance.ts';

const TIER_LABEL: Record<PerfTier, { fa: string; en: string }> = {
  ultra: { fa: 'سبک', en: 'Light' },
  low: { fa: 'سبک', en: 'Light' },
  balanced: { fa: 'متعادل', en: 'Balanced' },
  high: { fa: 'کامل', en: 'Full' },
};

/**
 * Keyboard/remote-friendly control for the adaptive rendering profile.
 */
export const PerformanceModeSelect: React.FC<{ className?: string; compact?: boolean }> = ({
  className = '',
  compact = false,
}) => {
  const { locale } = useApp();
  const isFa = locale === 'fa';
  const [mode, setMode] = useState<PerfMode>(() => getPerformanceState().mode);
  const [tier, setTier] = useState<PerfTier>(() => getPerformanceState().tier);

  useEffect(
    () =>
      subscribePerformance((next) => {
        setMode(next.mode);
        setTier(next.tier);
      }),
    [],
  );

  const effective = TIER_LABEL[tier];

  return (
    <label
      className={`inline-flex items-center gap-2 h-9 rounded-[var(--vr-radius-md)] border border-[var(--vr-border)] bg-[var(--vr-surface)] px-2.5 text-xs text-[var(--vr-muted)] ${className}`}
      title={isFa ? 'تنظیم کیفیت نمایش متناسب با توان دستگاه' : 'Rendering quality and resource use'}
    >
      <Gauge className="w-3.5 h-3.5 text-[var(--vr-accent)] shrink-0" aria-hidden="true" />
      {!compact && (
        <span className="font-medium whitespace-nowrap">{isFa ? 'کیفیت نمایش' : 'Performance'}</span>
      )}
      <select
        value={mode}
        onChange={(e) => setPerformanceMode(e.target.value as PerfMode)}
        aria-label={isFa ? 'حالت عملکرد' : 'Performance mode'}
        className="bg-transparent text-[var(--vr-ink)] text-xs font-semibold rounded-[6px] outline-none cursor-pointer py-0.5 min-w-0"
      >
        <option value="auto">{isFa ? `خودکار (${effective.fa})` : `Auto (${effective.en})`}</option>
        <option value="high">{isFa ? 'کامل' : 'Full'}</option>
        <option value="balanced">{isFa ? 'متعادل' : 'Balanced'}</option>
        <option value="low">{isFa ? 'سبک' : 'Low power'}</option>
      </select>
    </label>
  );
};
