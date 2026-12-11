/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy, useEffect, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { AppProvider, useApp } from './context/AppContext.tsx';
import { AuthModal, WorkspaceOnboarding } from './components/AuthAndOnboarding.tsx';
import { NotFoundPage } from './components/NotFoundPage.tsx';
import { PublicLayout } from './components/PublicLayout.tsx';
import { PublicPages } from './components/PublicPages.tsx';
import {
  getPerformanceState,
  getPerformanceTier,
  subscribePerformance,
} from './lib/performance.ts';

// Route-level boundaries. The landing page and the shell stay in the initial graph;
// the live-room engine and the dashboard (8 tabs + charts) load on demand.
const LiveRoom = lazy(() =>
  import('./components/LiveRoom.tsx').then((m) => ({ default: m.LiveRoom })),
);
const OrganizerDashboard = lazy(() =>
  import('./components/OrganizerDashboard.tsx').then((m) => ({ default: m.OrganizerDashboard })),
);
const SuperAdminConsole = lazy(() =>
  import('./components/SuperAdminConsole.tsx').then((m) => ({ default: m.SuperAdminConsole })),
);

const PUBLIC_ROUTES = new Set(['/', '/classes', '/webinars', '/pricing', '/help', '/about']);

/** A deliberately plain fallback: no blur, no motion, paints instantly on weak GPUs. */
const RouteFallback: React.FC = () => {
  const { locale } = useApp();
  return (
    <div
      className="min-h-[100dvh] bg-[var(--color-canvas)] text-[var(--color-muted)] flex items-center justify-center p-6"
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-3 text-sm">
        <span className="w-2.5 h-2.5 rounded-full bg-[var(--color-accent)] animate-pulse" aria-hidden="true" />
        <span>{locale === 'fa' ? 'یه لحظه، داره باز می‌شه…' : 'Loading...'}</span>
      </div>
    </div>
  );
};

/** Keeps Motion low-motion on the cheapest profiles without touching component code. */
const AdaptiveMotion: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState(() => getPerformanceState());
  useEffect(() => subscribePerformance(setState), []);
  const reducedMotion = state.reducedMotion || getPerformanceTier() === 'ultra' ? 'always' : 'user';
  return <MotionConfig reducedMotion={reducedMotion}>{children}</MotionConfig>;
};

const AppRouter: React.FC = () => {
  const { locale, route, navigate, firebaseUser, isGuest, authLoading, organizations, ensureAuth, signOut } = useApp();
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const isFa = locale === 'fa';
  const openAuth = () => {
    ensureAuth();
    setAuthModalOpen(true);
  };

  const rawPathname = route.split('?')[0] || '/';
  const pathname = rawPathname.length > 1 && rawPathname.endsWith('/') ? rawPathname.slice(0, -1) : rawPathname;

  if (pathname === '/super-admin' || pathname.startsWith('/super-admin/')) {
    return <SuperAdminConsole />;
  }

  if (pathname === '/room' || pathname.startsWith('/room/')) {
    const rest = pathname.slice('/room'.length).replace(/^\/+/, '');
    const segments = rest.split('/').filter(Boolean);
    const sessionId = segments[0] || '';
    if (!sessionId || segments.length > 1) {
      return (
        <PublicLayout onOpenAuth={openAuth}>
          <NotFoundPage onOpenAuth={openAuth} />
          <AuthModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} />
        </PublicLayout>
      );
    }
    return (
      <>
        <LiveRoom sessionId={sessionId} onOpenAuth={openAuth} />
        <AuthModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} />
      </>
    );
  }

  if (pathname === '/dashboard' || pathname.startsWith('/dashboard/')) {
    if (authLoading) {
      return (
        <div
          className="min-h-[100dvh] bg-[var(--color-canvas)] text-[var(--color-muted)] flex items-center justify-center p-6"
          role="status"
          aria-live="polite"
        >
          <div className="flex items-center gap-3 text-sm">
            <span className="w-2 h-2 rounded-full bg-[var(--color-accent)] animate-pulse" aria-hidden="true" />
            <span>{isFa ? 'داریم داشبوردت رو آماده می‌کنیم…' : 'Preparing your dashboard…'}</span>
          </div>
        </div>
      );
    }

    if (!firebaseUser || isGuest) {
      return (
        <PublicLayout onOpenAuth={openAuth}>
          <div className="hl-page py-16 sm:py-20">
            <div className="max-w-[38rem]">
              <p className="hl-meta">{isFa ? 'داشبورد' : 'Dashboard'}</p>
              <hr className="hl-rule-strong mt-3" />
              <h1 className="hl-headline mt-5">
                {isGuest
                  ? isFa
                    ? 'مهمان‌ها به داشبورد راه ندارن'
                    : 'A guest session cannot open the dashboard'
                  : isFa
                    ? 'اول وارد شو، بعد بریم سراغ داشبورد'
                    : 'Sign in to open your dashboard'}
              </h1>
              <p className="hl-body mt-3">
                {isGuest
                  ? isFa
                    ? 'حساب مهمان موقتیه و نمی‌تونه سازمان بسازه، صورت‌حساب ببینه یا اعضا رو مدیریت کنه.'
                    : 'Guest sessions are temporary and cannot create workspaces, bill, or manage members.'
                  : isFa
                    ? 'با حساب خودت وارد شو تا کلاس‌ها، اعضا و گزارش‌های آموزشگاهت رو ببینی.'
                    : 'Sign in with your own account to reach your classes, members and reports.'}
              </p>
              <div className="mt-7 flex flex-wrap items-center gap-3">
                <button type="button" onClick={openAuth} className="hl-btn">
                  {isFa ? 'ورود / ثبت‌نام' : 'Sign in / Register'}
                </button>
                {isGuest && (
                  <button type="button" onClick={() => void signOut()} className="hl-btn-quiet">
                    {isFa ? 'خروج از حالت مهمان' : 'Exit guest'}
                  </button>
                )}
                <button type="button" onClick={() => navigate('/')} className="hl-btn-quiet">
                  {isFa ? 'برگرد خونه' : 'Home'}
                </button>
              </div>
            </div>
          </div>
          <AuthModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} />
        </PublicLayout>
      );
    }

    if (organizations.length === 0) {
      return <WorkspaceOnboarding />;
    }

    return <OrganizerDashboard />;
  }

  if (!PUBLIC_ROUTES.has(pathname)) {
    return (
      <PublicLayout onOpenAuth={openAuth}>
        <NotFoundPage onOpenAuth={openAuth} />
        <AuthModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} />
      </PublicLayout>
    );
  }

  return (
    <PublicLayout onOpenAuth={openAuth}>
      <PublicPages onOpenAuth={openAuth} />
      <AuthModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} />
    </PublicLayout>
  );
};

export default function App() {
  return (
    <AppProvider>
      <AdaptiveMotion>
        <Suspense fallback={<RouteFallback />}>
          <AppRouter />
        </Suspense>
      </AdaptiveMotion>
    </AppProvider>
  );
}

