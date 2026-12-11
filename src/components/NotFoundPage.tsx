/* Hallmark · pre-emit critique: P5 H5 E5 S5 R5 V5 · not-found
 * A missing leaf in the index: the numeral, the address, three ways back.
 * No glow orbs, no glass card — the page is a printed erratum.
 */
import React from 'react';
import { ArrowLeft, ArrowRight, Compass, Home, LayoutDashboard } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { COPY, formatNumber } from '../shared/i18n.ts';

interface NotFoundPageProps {
  onOpenAuth?: () => void;
}

export const NotFoundPage: React.FC<NotFoundPageProps> = ({ onOpenAuth }) => {
  const { locale, route, navigate, firebaseUser } = useApp();
  const isFa = locale === 'fa';
  const t = COPY[locale];
  const BackArrow = isFa ? ArrowRight : ArrowLeft;
  const requestedPath = route.split('?')[0] || '/';

  return (
    <section className="hl-page py-14 sm:py-20">
      <div className="max-w-[44rem]">
        <p className="hl-meta">{isFa ? 'ای وای، ۴۰۴ · این صفحه رو پیدا نکردم' : 'Error 404 · page not found'}</p>
        <hr className="hl-rule-strong mt-3" />

        <div className="flex flex-col sm:flex-row sm:items-end gap-4 sm:gap-8 mt-6">
          <div
            className="hl-num text-[clamp(4rem,17vw,8rem)] leading-[0.9] font-bold tracking-tight text-[var(--color-accent)]"
            aria-hidden="true"
          >
            {isFa ? formatNumber(404, 'fa') : '404'}
          </div>
          <div className="min-w-0">
            <h1 className="hl-headline">
              {isFa ? 'این صفحه یا اتاق، دیگه اینجا نیست' : 'This page or room does not exist'}
            </h1>
            <p className="hl-body mt-2">
              {isFa
                ? 'شاید آدرس عوض شده، شاید جلسه تموم شده، یا یه حرف از لینک افتاده. یه بار دیگه لینک رو چک کن یا برگرد خونه.'
                : 'The address may have moved, the session may have ended, or the link may be wrong.'}
            </p>
          </div>
        </div>

        <div className="mt-7 flex items-start gap-2.5 border border-[var(--color-rule)] rounded-[var(--radius-plate)] px-3 py-2.5">
          <Compass className="w-4 h-4 shrink-0 mt-0.5 text-[var(--color-muted)]" aria-hidden="true" />
          <span className="sr-only">{isFa ? 'آدرسی که زدی' : 'Requested address'}</span>
          <span dir="ltr" className="hl-num text-xs text-[var(--color-muted)] break-all">
            {requestedPath}
          </span>
        </div>

        <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-[var(--color-rule)] pt-6">
          <button type="button" onClick={() => navigate('/')} className="hl-btn">
            <Home className="w-4 h-4" aria-hidden="true" />
            <span>{isFa ? 'برگرد خونه' : 'Home'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (firebaseUser) navigate('/dashboard');
              else if (onOpenAuth) onOpenAuth();
              else navigate('/');
            }}
            className="hl-btn-quiet"
          >
            <LayoutDashboard className="w-4 h-4 text-[var(--color-accent)]" aria-hidden="true" />
            <span>{firebaseUser ? t.dashboard : t.signIn}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (window.history.length > 1) window.history.back();
              else navigate('/');
            }}
            className="inline-flex items-center gap-1.5 min-h-11 px-2 text-[0.8125rem] font-medium text-[var(--color-muted)] whitespace-nowrap cursor-pointer hover:text-[var(--color-ink)]"
          >
            <BackArrow className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{isFa ? 'یه قدم عقب‌تر' : 'Go back'}</span>
          </button>
        </div>
      </div>
    </section>
  );
};
