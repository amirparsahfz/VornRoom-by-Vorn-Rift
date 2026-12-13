import React, { useEffect, useState } from 'react';
import { formatDuration } from '../../shared/i18n.ts';

interface SessionClockProps {
  startedAt?: string | null;
  locale: 'fa' | 'en';
  className?: string;
}

export const SessionClock: React.FC<SessionClockProps> = React.memo(({ startedAt, locale, className = '' }) => {
  const [elapsedSeconds, setElapsedSeconds] = useState(() => {
    if (!startedAt) return 0;
    const startMs = new Date(startedAt).getTime();
    return Number.isFinite(startMs) ? Math.max(0, Math.floor((Date.now() - startMs) / 1000)) : 0;
  });

  useEffect(() => {
    if (!startedAt) return;
    const updateClock = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const startMs = new Date(startedAt).getTime();
      if (Number.isFinite(startMs)) {
        setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
      }
    };
    updateClock();
    const id = window.setInterval(updateClock, 1000);
    const onVisibility = () => {
      if (!document.hidden) updateClock();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [startedAt]);

  return <span className={`font-mono-tabular shrink-0 ${className}`}>{formatDuration(elapsedSeconds, locale)}</span>;
});

SessionClock.displayName = 'SessionClock';
