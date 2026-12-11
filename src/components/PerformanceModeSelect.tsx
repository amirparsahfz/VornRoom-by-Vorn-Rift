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
 * Small, keyboard/remote-friendly control for the rendering profile.
 * Kept as a native <select> on purpose: it works on smart-TV browsers and costs
 * nothing when closed.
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
      className={`inline-flex items-center gap-2 rounded-[12px] fv-solid-panel px-2.5 py-1.5 text-xs text-[var(--fv-muted)] ${className}`}
      title={isFa ? 'هر چی بالاتر، جلوه‌ها قشنگ‌تر ولی دستگاه بیشتر درگیر می‌شه' : 'Rendering quality and resource use'}
    >
      <Gauge className="w-3.5 h-3.5 text-[#935073] dark:text-[#F6DBC0] shrink-0" aria-hidden="true" />
      {!compact && <span className="font-medium whitespace-nowrap">{isFa ? 'سرعت و جلوه' : 'Performance'}</span>}
      <select
        value={mode}
        onChange={(e) => setPerformanceMode(e.target.value as PerfMode)}
        aria-label={isFa ? 'حالت عملکرد' : 'Performance mode'}
        className="bg-transparent text-[var(--fv-ink)] text-xs font-medium rounded-[8px] outline-none cursor-pointer focus-visible:ring-2 focus-visible:ring-[#935073] py-0.5"
      >
        <option value="auto">{isFa ? `خودکار (${effective.fa})` : `Auto (${effective.en})`}</option>
        <option value="high">{isFa ? 'کیفیت بالا' : 'High'}</option>
        <option value="balanced">{isFa ? 'متعادل' : 'Balanced'}</option>
        <option value="low">{isFa ? 'کم‌مصرف' : 'Low power'}</option>
      </select>
    </label>
  );
};
