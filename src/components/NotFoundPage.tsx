import React from 'react';
import { ArrowLeft, ArrowRight, Compass, Home, LayoutDashboard } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { COPY, formatNumber } from '../shared/i18n.ts';
import { Button } from './ui/Button.tsx';
import { Card } from './ui/Surface.tsx';

interface NotFoundPageProps {
  onOpenAuth?: () => void;
}

export const NotFoundPage: React.FC<NotFoundPageProps> = ({ onOpenAuth }) => {
  const { locale, route, navigate, firebaseUser, isGuest } = useApp();
  const isFa = locale === 'fa';
  const t = COPY[locale];
  const BackArrow = isFa ? ArrowRight : ArrowLeft;
  const requestedPath = route.split('?')[0] || '/';

  return (
    <section className="vr-container py-14 sm:py-20">
      <Card padding="lg" className="max-w-2xl space-y-6">
        <div className="text-xs font-semibold uppercase tracking-wide text-[var(--vr-accent)]">
          {isFa ? 'خطای ۴۰۴ · صفحه پیدا نشد' : 'Error 404 · Page not found'}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-6">
          <div className="text-5xl sm:text-6xl font-bold tabular-nums text-[var(--vr-primary)] dark:text-[var(--vr-peach)] leading-none">
            {isFa ? formatNumber(404, 'fa') : '404'}
          </div>
          <div className="space-y-1.5 min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold text-[var(--vr-ink)]">
              {isFa ? 'این صفحه یا اتاق، دیگه اینجا نیست' : 'This page or room does not exist'}
            </h1>
            <p className="text-sm text-[var(--vr-muted)] leading-relaxed">
              {isFa
                ? 'شاید آدرس عوض شده، شاید جلسه تموم شده، یا یه حرف از لینک افتاده. یه بار دیگه لینک رو چک کن یا برگرد خونه.'
                : 'The address may have moved, the session may have ended, or the link may have a typo.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 px-3 py-2.5 rounded-[var(--vr-radius-md)] bg-[var(--vr-surface-subtle)] border border-[var(--vr-border)] text-xs text-[var(--vr-muted)]">
          <Compass className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span dir="ltr" className="font-mono-tabular break-all">{requestedPath}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-[var(--vr-border)]">
          <Button variant="primary" size="md" onClick={() => navigate('/')} leftIcon={<Home className="w-4 h-4" />}>
            {isFa ? 'برگرد خونه' : 'Home'}
          </Button>
          <Button
            variant="secondary"
            size="md"
            onClick={() => {
              if (firebaseUser && !isGuest) navigate('/dashboard');
              else if (onOpenAuth) onOpenAuth();
              else navigate('/');
            }}
            leftIcon={<LayoutDashboard className="w-4 h-4 text-[var(--vr-accent)]" />}
          >
            {firebaseUser && !isGuest ? t.dashboard : t.signIn}
          </Button>
          <Button
            variant="ghost"
            size="md"
            onClick={() => {
              if (window.history.length > 1) window.history.back();
              else navigate('/');
            }}
            leftIcon={<BackArrow className="w-4 h-4" />}
          >
            {isFa ? 'یه قدم عقب‌تر' : 'Go back'}
          </Button>
        </div>
      </Card>
    </section>
  );
};
