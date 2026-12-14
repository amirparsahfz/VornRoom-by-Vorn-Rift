/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy, useState } from 'react';
import { AppProvider, useApp } from './context/AppContext.tsx';
import { PublicLayout } from './components/PublicLayout.tsx';
import { Button } from './components/ui/Button.tsx';
import { Card } from './components/ui/Surface.tsx';

// Code-split every route and heavy modal so initial "/" visits stay ultra-lightweight.
const HomePage = lazy(() =>
  import('./components/public/HomePage.tsx').then((m) => ({ default: m.HomePage })),
);
const ClassesPage = lazy(() =>
  import('./components/public/ClassesPage.tsx').then((m) => ({ default: m.ClassesPage })),
);
const WebinarsPage = lazy(() =>
  import('./components/public/WebinarsPage.tsx').then((m) => ({ default: m.WebinarsPage })),
);
const PricingPage = lazy(() =>
  import('./components/public/PricingPage.tsx').then((m) => ({ default: m.PricingPage })),
);
const HelpPage = lazy(() =>
  import('./components/public/HelpPage.tsx').then((m) => ({ default: m.HelpPage })),
);
const AboutPage = lazy(() =>
  import('./components/public/AboutPage.tsx').then((m) => ({ default: m.AboutPage })),
);
const NotFoundPage = lazy(() =>
  import('./components/NotFoundPage.tsx').then((m) => ({ default: m.NotFoundPage })),
);
const AuthModal = lazy(() =>
  import('./components/AuthAndOnboarding.tsx').then((m) => ({ default: m.AuthModal })),
);
const WorkspaceOnboarding = lazy(() =>
  import('./components/AuthAndOnboarding.tsx').then((m) => ({ default: m.WorkspaceOnboarding })),
);
const LiveRoom = lazy(() =>
  import('./components/LiveRoom.tsx').then((m) => ({ default: m.LiveRoom })),
);
const OrganizerDashboard = lazy(() =>
  import('./components/OrganizerDashboard.tsx').then((m) => ({ default: m.OrganizerDashboard })),
);
const SuperAdminConsole = lazy(() =>
  import('./components/SuperAdminConsole.tsx').then((m) => ({ default: m.SuperAdminConsole })),
);

const RouteFallback: React.FC = () => {
  const { locale } = useApp();
  return (
    <div
      className="min-h-[60dvh] bg-[var(--vr-bg)] text-[var(--vr-muted)] flex items-center justify-center p-6"
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-2.5 text-xs font-medium">
        <span className="w-2 h-2 rounded-full bg-[var(--vr-primary)] animate-pulse" aria-hidden="true" />
        <span>{locale === 'fa' ? 'در حال بارگذاری…' : 'Loading…'}</span>
      </div>
    </div>
  );
};

const AppRouter: React.FC = () => {
  const { locale, route, navigate, firebaseUser, isGuest, authLoading, organizations, ensureAuth, signOut } = useApp();
  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const isFa = locale === 'fa';
  const openAuth = () => {
    setAuthTab('login');
    ensureAuth();
    setAuthModalOpen(true);
  };

  const startFree = () => {
    ensureAuth();
    setAuthTab('register');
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
        <PublicLayout onOpenAuth={openAuth} onStartFree={startFree}>
          <NotFoundPage onOpenAuth={openAuth} />
          {authModalOpen && <AuthModal defaultTab={authTab} open={authModalOpen} onClose={() => setAuthModalOpen(false)} />}
        </PublicLayout>
      );
    }
    return (
      <>
        <LiveRoom key={sessionId} sessionId={sessionId} onOpenAuth={openAuth} />
        {authModalOpen && <AuthModal defaultTab={authTab} open={authModalOpen} onClose={() => setAuthModalOpen(false)} />}
      </>
    );
  }

  if (pathname === '/dashboard' || pathname.startsWith('/dashboard/')) {
    if (authLoading) return <RouteFallback />;

    if (!firebaseUser || isGuest) {
      return (
        <PublicLayout onOpenAuth={openAuth} onStartFree={startFree}>
          <div className="vr-container py-14 sm:py-20">
            <Card padding="lg" className="max-w-xl space-y-4">
              <div className="text-xs font-semibold text-[var(--vr-accent)]">{isFa ? 'داشبورد' : 'Dashboard'}</div>
              <h1 className="text-xl sm:text-2xl font-bold text-[var(--vr-ink)]">
                {isGuest
                  ? isFa
                    ? 'مهمان‌ها به داشبورد دسترسی ندارند'
                    : 'Guest sessions cannot open the dashboard'
                  : isFa
                    ? 'برای ورود به داشبورد ابتدا وارد حساب شو'
                    : 'Sign in to open your dashboard'}
              </h1>
              <p className="text-sm text-[var(--vr-muted)] leading-relaxed">
                {isGuest
                  ? isFa
                    ? 'حساب مهمان موقتی است و امکان ساخت سازمان، مدیریت اعضا یا صورت‌حساب ندارد.'
                    : 'Guest sessions are temporary and cannot manage organizations or billing.'
                  : isFa
                    ? 'با حساب کاربری خود وارد شوید تا جلسات، اعضا و گزارش‌های خود را ببینید.'
                    : 'Sign in with your account to reach your classes, members, and reports.'}
              </p>
              <div className="flex flex-wrap items-center gap-2.5 pt-2">
                <Button variant="primary" size="md" onClick={openAuth}>
                  {isFa ? 'ورود / ثبت‌نام' : 'Sign in / Register'}
                </Button>
                {isGuest && (
                  <Button variant="secondary" size="md" onClick={() => void signOut()}>
                    {isFa ? 'خروج از حالت مهمان' : 'Exit guest'}
                  </Button>
                )}
                <Button variant="ghost" size="md" onClick={() => navigate('/')}>
                  {isFa ? 'بازگشت به خانه' : 'Home'}
                </Button>
              </div>
            </Card>
          </div>
          {authModalOpen && <AuthModal defaultTab={authTab} open={authModalOpen} onClose={() => setAuthModalOpen(false)} />}
        </PublicLayout>
      );
    }

    if (organizations.length === 0) {
      return <WorkspaceOnboarding />;
    }

    return <OrganizerDashboard />;
  }

  const renderPublicPage = () => {
    switch (pathname) {
      case '/':
        return <HomePage onOpenAuth={startFree} />;
      case '/classes':
        return <ClassesPage onOpenAuth={openAuth} />;
      case '/webinars':
        return <WebinarsPage onOpenAuth={openAuth} />;
      case '/pricing':
        return <PricingPage onOpenAuth={openAuth} />;
      case '/help':
        return <HelpPage />;
      case '/about':
        return <AboutPage />;
      default:
        return <NotFoundPage onOpenAuth={openAuth} />;
    }
  };

  return (
    <PublicLayout onOpenAuth={openAuth} onStartFree={startFree}>
      {renderPublicPage()}
      {authModalOpen && <AuthModal defaultTab={authTab} open={authModalOpen} onClose={() => setAuthModalOpen(false)} />}
    </PublicLayout>
  );
};

export default function App() {
  return (
    <AppProvider>
      <Suspense fallback={<RouteFallback />}>
        <AppRouter />
      </Suspense>
    </AppProvider>
  );
}
