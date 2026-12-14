import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Globe, Menu, Megaphone, Monitor, Moon, Sun, User, X } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { COPY } from '../shared/i18n.ts';
import { PerformanceModeSelect } from './PerformanceModeSelect.tsx';
import { VornLogoIcon } from './VornLogoIcon.tsx';
import { Button } from './ui/Button.tsx';

interface PublicLayoutProps {
  children: React.ReactNode;
  onOpenAuth: () => void;
}

const THEME_OPTIONS = [
  { id: 'light', icon: Sun, fa: 'روشن', en: 'Light' },
  { id: 'dark', icon: Moon, fa: 'تاریک', en: 'Dark' },
  { id: 'system', icon: Monitor, fa: 'سیستم', en: 'System' },
] as const;

export const PublicLayout: React.FC<PublicLayoutProps> = ({ children, onOpenAuth }) => {
  const {
    locale,
    setLocale,
    theme,
    setTheme,
    route,
    navigate,
    firebaseUser,
    isGuest,
    activeAnnouncements,
    signOut,
  } = useApp();
  const isFa = locale === 'fa';
  const t = COPY[locale];
  const [menuOpen, setMenuOpen] = useState(false);
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const rawPath = route.split('?')[0] || '/';
  const currentPath = rawPath.length > 1 && rawPath.endsWith('/') ? rawPath.slice(0, -1) : rawPath;
  const isHome = currentPath === '/';
  const isDarkLanding = isHome && theme !== 'light';
  const visible = activeAnnouncements.filter((a) => !dismissedIds.includes(a.id));
  const DirArrow = isFa ? ArrowLeft : ArrowRight;

  const navItems = [
    { path: '/', label: isFa ? 'صفحه اصلی' : 'Home', shortEn: 'Home', shortFa: 'صفحه اصلی' },
    { path: '/classes', label: isFa ? 'کلاس‌ها' : 'Classes', shortEn: 'Classes', shortFa: 'کلاس‌ها' },
    { path: '/webinars', label: isFa ? 'وبینارها' : 'Webinars', shortEn: 'Webinars', shortFa: 'وبینارها' },
    { path: '/pricing', label: isFa ? 'قیمت‌گذاری' : 'Pricing', shortEn: 'Pricing', shortFa: 'قیمت‌گذاری' },
    { path: '/help', label: isFa ? 'راهنما' : 'Help', shortEn: 'Help', shortFa: 'راهنما' },
    { path: '/about', label: isFa ? 'درباره ما' : 'About', shortEn: 'About', shortFa: 'درباره ما' },
  ];

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);

  const go = (path: string) => {
    navigate(path);
    setMenuOpen(false);
  };

  const isSignedIn = Boolean(firebaseUser && !isGuest);
  const primaryLabel = isSignedIn
    ? t.dashboard
    : isGuest
      ? isFa
        ? 'ورود به حساب'
        : 'Sign In'
      : isFa
        ? 'شروع رایگان'
        : 'Start Free';
  const compactLabel = isSignedIn
    ? isFa
      ? 'داشبورد'
      : 'Open'
    : isGuest
      ? isFa
        ? 'ورود'
        : 'Sign In'
      : isFa
        ? 'شروع'
        : 'Start';

  const shellClasses = isHome
    ? `vr-landing ${isDarkLanding ? 'vr-landing-dark' : ''} min-h-[100dvh] flex flex-col overflow-x-clip`
    : 'min-h-[100dvh] flex flex-col bg-[var(--vr-bg)] text-[var(--vr-ink)] overflow-x-clip';

  return (
    <div className={shellClasses}>
      <header
        className={`sticky top-0 z-40 border-b pt-safe transition-colors ${
          isHome
            ? 'border-[var(--landing-border)] bg-[var(--landing-header-bg)] backdrop-blur-md'
            : 'border-[var(--vr-border)] bg-[var(--vr-surface)]'
        }`}
      >
        <div className="vr-container">
          <div className="h-16 flex items-center justify-between gap-4 lg:gap-8">
            {/* Zone 1: Brand Lockup */}
            <button
              type="button"
              onClick={() => go('/')}
              aria-label={t.brand}
              className="inline-flex items-center gap-2.5 min-w-0 shrink-0 cursor-pointer"
            >
              <VornLogoIcon size="sm" />
              {isHome ? (
                <span
                  dir="ltr"
                  className="text-lg sm:text-xl font-bold tracking-tight text-[var(--landing-text)] whitespace-nowrap"
                >
                  {t.brand}
                </span>
              ) : (
                <span dir="ltr" className="font-vorn-wordmark text-[24px] sm:text-[28px] leading-none whitespace-nowrap">
                  {t.brand}
                </span>
              )}
            </button>

            {/* Zone 2: Clean Single-Line Navigation Links */}
            <nav
              aria-label={isFa ? 'ناوبری اصلی' : 'Primary navigation'}
              className="hidden lg:flex items-center gap-5 xl:gap-7"
            >
              {navItems.map((item) => {
                const active = currentPath === item.path;
                return (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => go(item.path)}
                    aria-current={active ? 'page' : undefined}
                    className={`relative h-16 px-1 inline-flex items-center text-[13px] whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      active
                        ? isHome
                          ? 'text-[var(--landing-text)] font-semibold'
                          : 'text-[var(--vr-primary)] dark:text-[var(--vr-peach)] font-semibold'
                        : isHome
                          ? 'text-[var(--landing-muted)] font-medium hover:text-[var(--landing-text)]'
                          : 'text-[var(--vr-muted)] font-medium hover:text-[var(--vr-ink)]'
                    }`}
                  >
                    <span>{item.label}</span>
                    {active && (
                      <span
                        aria-hidden="true"
                        className={`absolute bottom-0 inset-x-0 h-[2px] rounded-full ${
                          isHome ? 'bg-[var(--landing-violet)]' : 'bg-[var(--vr-primary)]'
                        }`}
                      />
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Zone 3: Auth & Primary CTA + Mobile Trigger */}
            <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
              {isGuest && (
                <Button variant="ghost" size="sm" onClick={() => void signOut()} className="hidden sm:inline-flex">
                  {isFa ? 'خروج مهمان' : 'Exit guest'}
                </Button>
              )}

              {!isSignedIn && (
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className={`hidden md:inline-flex h-10 px-4 rounded-xl border text-xs font-semibold items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    isHome
                      ? 'border-[var(--landing-border-strong)] bg-[var(--landing-surface)]/80 text-[var(--landing-text)] hover:border-[var(--landing-violet)] hover:bg-[var(--landing-surface-elevated)]'
                      : 'border-[var(--vr-border-strong)] bg-[var(--vr-surface)] text-[var(--vr-ink)] hover:bg-[var(--vr-surface-subtle)]'
                  }`}
                >
                  <User className="w-3.5 h-3.5 opacity-80 shrink-0" aria-hidden="true" />
                  <span>{isFa ? 'ورود به حساب' : 'Sign In'}</span>
                </button>
              )}

              <Button
                variant="primary"
                size="md"
                onClick={() => (isSignedIn ? go('/dashboard') : onOpenAuth())}
                rightIcon={<DirArrow className="w-3.5 h-3.5 hidden sm:inline-block" aria-hidden="true" />}
                className={
                  isHome
                    ? 'rounded-xl bg-[var(--landing-violet)] hover:bg-[#9333EA] text-white shadow-[0_8px_22px_-8px_rgba(168,85,247,0.6)]'
                    : ''
                }
              >
                <span className="sm:hidden">{compactLabel}</span>
                <span className="hidden sm:inline">{primaryLabel}</span>
              </Button>

              <button
                type="button"
                aria-label={
                  menuOpen
                    ? isFa
                      ? 'بستن منو'
                      : 'Close menu'
                    : isFa
                      ? 'باز کردن منو'
                      : 'Open menu'
                }
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((v) => !v)}
                className={`lg:hidden h-11 w-11 inline-flex items-center justify-center rounded-xl border cursor-pointer transition-colors ${
                  isHome
                    ? 'border-[var(--landing-border-strong)] bg-[var(--landing-surface)] text-[var(--landing-text)]'
                    : 'border-[var(--vr-border)] bg-[var(--vr-surface)] text-[var(--vr-ink)]'
                }`}
              >
                {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>
          </div>
        </div>

        {/* Mobile & Tablet Nav Drawer */}
        {menuOpen && (
          <div
            className={`lg:hidden border-t max-h-[82dvh] overflow-y-auto fv-palette-scroll vr-animate-sheet pb-safe ${
              isHome
                ? 'border-[var(--landing-border)] bg-[var(--landing-surface)] text-[var(--landing-text)]'
                : 'border-[var(--vr-border)] bg-[var(--vr-surface)] text-[var(--vr-ink)]'
            }`}
          >
            <div className="vr-container py-3 space-y-1.5">
              {navItems.map((item) => {
                const active = currentPath === item.path;
                return (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => go(item.path)}
                    className={`w-full min-h-[44px] px-3 rounded-xl flex items-center justify-between text-sm text-start cursor-pointer transition-colors ${
                      active
                        ? 'bg-[var(--vr-primary-soft)] text-[var(--vr-primary)] font-semibold'
                        : 'hover:bg-[var(--vr-surface-subtle)]'
                    }`}
                  >
                    <span>{item.label}</span>
                  </button>
                );
              })}

              <div className="pt-2.5 mt-1 border-t border-[var(--vr-border)] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1 p-1 rounded-[var(--vr-radius-md)] bg-[var(--vr-surface-subtle)] border border-[var(--vr-border)]">
                    {THEME_OPTIONS.map((opt) => {
                      const Icon = opt.icon;
                      const active = theme === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setTheme(opt.id)}
                          aria-pressed={active}
                          aria-label={isFa ? opt.fa : opt.en}
                          className={`min-h-[38px] px-2.5 rounded-[6px] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                            active
                              ? 'bg-[var(--vr-surface)] text-[var(--vr-ink)] shadow-[var(--vr-shadow-xs)]'
                              : 'text-[var(--vr-muted)] hover:text-[var(--vr-ink)]'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{isFa ? opt.fa : opt.en}</span>
                        </button>
                      );
                    })}
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setLocale(isFa ? 'en' : 'fa')}
                    leftIcon={<Globe className="w-3.5 h-3.5 text-[var(--vr-accent)]" />}
                  >
                    <span dir="ltr">{isFa ? 'EN' : 'فا'}</span>
                  </Button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {!isSignedIn && (
                    <Button
                      variant="secondary"
                      size="md"
                      className="w-full"
                      leftIcon={<User className="w-4 h-4" />}
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenAuth();
                      }}
                    >
                      {isFa ? 'ورود به حساب' : 'Sign In'}
                    </Button>
                  )}
                  <Button
                    variant="primary"
                    size="md"
                    className={`w-full ${isSignedIn ? 'sm:col-span-2' : ''}`}
                    onClick={() => {
                      setMenuOpen(false);
                      if (isSignedIn) go('/dashboard');
                      else onOpenAuth();
                    }}
                  >
                    {primaryLabel}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Active Platform Announcement */}
      {visible.length > 0 && (
        <div className="border-b border-[var(--vr-border)] bg-[var(--vr-warm-soft)]">
          <div className="vr-container py-2 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <Megaphone className="w-3.5 h-3.5 shrink-0 text-[var(--vr-warm)]" aria-hidden="true" />
              <span className="text-xs font-semibold text-[var(--vr-ink)] whitespace-nowrap">
                {isFa ? visible[0].titleFa : visible[0].titleEn || visible[0].titleFa}
              </span>
              <span className="text-xs text-[var(--vr-ink-soft)] truncate">
                {isFa ? visible[0].bodyFa : visible[0].bodyEn || visible[0].bodyFa}
              </span>
            </div>
            <button
              type="button"
              aria-label={isFa ? 'بستن اعلان' : 'Dismiss announcement'}
              onClick={() => setDismissedIds((prev) => [...prev, visible[0].id])}
              className="shrink-0 min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center text-[var(--vr-muted)] hover:text-[var(--vr-ink)] cursor-pointer p-1.5 sm:p-1"
            >
              <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
            </button>
          </div>
        </div>
      )}

      <main className="flex-1">{children}</main>

      <footer
        className={`border-t pb-safe ${
          isHome
            ? 'border-[var(--landing-border)] bg-[var(--landing-surface)] mt-8 sm:mt-14'
            : 'border-[var(--vr-border)] bg-[var(--vr-surface)] mt-14 sm:mt-20'
        }`}
      >
        <div className="vr-container py-10 sm:py-12">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
            <div className="sm:col-span-2 space-y-3">
              <div dir="ltr" className="inline-flex items-center gap-2.5">
                <VornLogoIcon size="sm" />
                {isHome ? (
                  <span className="text-xl font-bold tracking-tight text-[var(--landing-text)]">{t.brand}</span>
                ) : (
                  <span className="font-vorn-wordmark text-[26px] leading-none">{t.brand}</span>
                )}
              </div>
              <p className="text-xs sm:text-sm text-[var(--vr-muted)] max-w-md leading-relaxed">
                {isFa
                  ? 'پلتفرم کلاس آنلاین، وبینار و جلسه‌ی تیمی: تخته سفید مشترک، حضور و غیاب دقیق و فروش بلیط در یک محیط یکپارچه.'
                  : 'A unified platform for live classes, webinars, and team sessions: shared whiteboard, server-stamped attendance, and ticketing.'}
              </p>
            </div>

            <div className="space-y-1">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--vr-muted)] mb-2">
                {isFa ? 'پلتفرم' : 'Platform'}
              </h2>
              {navItems.slice(1, 4).map((item) => (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => go(item.path)}
                  className="block w-full py-2 sm:py-1 text-sm text-[var(--vr-ink-soft)] hover:text-[var(--vr-primary)] text-start cursor-pointer"
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="space-y-1">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--vr-muted)] mb-2">
                {isFa ? 'پشتیبانی و ارتباط' : 'Support & Contact'}
              </h2>
              {navItems.slice(4).map((item) => (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => go(item.path)}
                  className="block w-full py-2 sm:py-1 text-sm text-[var(--vr-ink-soft)] hover:text-[var(--vr-primary)] text-start cursor-pointer"
                >
                  {item.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => go('/about')}
                className="block w-full py-2 sm:py-1 text-sm text-[var(--vr-ink-soft)] hover:text-[var(--vr-primary)] text-start cursor-pointer"
              >
                {isFa ? 'تماس با ما' : 'Contact'}
              </button>
              <button
                type="button"
                onClick={onOpenAuth}
                className="block w-full py-2 sm:py-1 text-sm text-[var(--vr-ink-soft)] hover:text-[var(--vr-primary)] text-start cursor-pointer"
              >
                {isFa ? 'ورود به حساب' : t.signIn}
              </button>
            </div>
          </div>

          <div className="mt-8 pt-6 border-t border-[var(--vr-border)] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1 p-1 rounded-[var(--vr-radius-md)] bg-[var(--vr-surface-subtle)] border border-[var(--vr-border)]">
                {THEME_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = theme === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setTheme(opt.id)}
                      aria-pressed={active}
                      className={`min-h-[40px] sm:min-h-0 sm:h-7 px-3 sm:px-2.5 rounded-[6px] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        active
                          ? 'bg-[var(--vr-surface)] text-[var(--vr-ink)] shadow-[var(--vr-shadow-xs)]'
                          : 'text-[var(--vr-muted)] hover:text-[var(--vr-ink)]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{isFa ? opt.fa : opt.en}</span>
                    </button>
                  );
                })}
              </div>

              <Button
                variant="secondary"
                size="sm"
                onClick={() => setLocale(isFa ? 'en' : 'fa')}
                leftIcon={<Globe className="w-3.5 h-3.5 text-[var(--vr-accent)]" />}
              >
                <span dir="ltr">{isFa ? 'EN' : 'فا'}</span>
              </Button>

              <PerformanceModeSelect compact />
            </div>

            <p className="text-xs text-[var(--vr-muted)]">
              <span dir="ltr" className="font-semibold text-[var(--vr-ink-soft)]">
                © {new Date().getFullYear()} VornRoom
              </span>
              <span className="mx-2" aria-hidden="true">·</span>
              {isFa ? 'هوش مصنوعی فقط با اجازه‌ی میزبان فعال می‌شود' : 'AI runs only with explicit host consent'}
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
};
