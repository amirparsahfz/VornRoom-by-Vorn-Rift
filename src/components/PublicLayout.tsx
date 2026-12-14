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
  onStartFree: () => void;
}

const THEME_OPTIONS = [
  { id: 'light', icon: Sun, fa: 'روشن', en: 'Light' },
  { id: 'dark', icon: Moon, fa: 'تاریک', en: 'Dark' },
  { id: 'system', icon: Monitor, fa: 'سیستم', en: 'System' },
] as const;

export const PublicLayout: React.FC<PublicLayoutProps> = ({ children, onOpenAuth, onStartFree }) => {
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
  const visible = activeAnnouncements.filter((a) => !dismissedIds.includes(a.id));
  const DirArrow = isFa ? ArrowLeft : ArrowRight;

  const navItems = [
    { path: '/', label: isFa ? 'صفحه اصلی' : 'Home' },
    { path: '/classes', label: isFa ? 'کلاس‌ها' : 'Classes' },
    { path: '/webinars', label: isFa ? 'وبینارها' : 'Webinars' },
    { path: '/pricing', label: isFa ? 'قیمت‌گذاری' : 'Pricing' },
    { path: '/help', label: isFa ? 'راهنما' : 'Help' },
    { path: '/about', label: isFa ? 'درباره ما' : 'About' },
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

  const start = () => {
    setMenuOpen(false);
    if (isSignedIn) go('/dashboard');
    else if (isGuest) onOpenAuth();
    else onStartFree();
  };

  return (
    <div className="vr-public min-h-dvh flex flex-col" data-page={currentPath}>
      <a className="site-skip" href="#main">{isFa ? 'رفتن به محتوا' : 'Skip to content'}</a>
      <header className="site-head">
        <div className="vr-container site-nav">
          <button type="button" onClick={() => go('/')} aria-label={t.brand} dir="ltr" className="site-brand">
            <VornLogoIcon />{t.brand}
          </button>
          <nav aria-label={isFa ? 'ناوبری اصلی' : 'Primary navigation'}>
            {navItems.map(({path,label}) => (
              <button key={path} type="button" onClick={() => go(path)}
                aria-current={currentPath === path ? 'page' : undefined}>{label}</button>
            ))}
          </nav>
          <div className="site-actions">
            <button type="button" className="lang-switch" onClick={() => setLocale(isFa ? 'en' : 'fa')}
              aria-label={isFa ? 'EN · English' : 'فا · فارسی'}><Globe size={16}/>{isFa ? 'EN' : 'فا'}</button>
            {isGuest ? (
              <button className="site-login" type="button" onClick={() => void signOut()}>{isFa ? 'خروج مهمان' : 'Exit guest'}</button>
            ) : !isSignedIn && (
              <button className="site-login" type="button" onClick={onOpenAuth}>{isFa ? 'ورود' : 'Sign in'}</button>
            )}
            <button type="button" onClick={start} className="site-start">
              <span className="sm:hidden">{compactLabel}</span><span className="hidden sm:inline">{primaryLabel}</span>
              <DirArrow size={16}/>
            </button>
            <button type="button" className="site-menu" onClick={() => setMenuOpen(v => !v)}
              aria-label={menuOpen ? (isFa ? 'بستن منو' : 'Close menu') : (isFa ? 'باز کردن منو' : 'Open menu')}
              aria-expanded={menuOpen}>{menuOpen ? <X/> : <Menu/>}</button>
          </div>
        </div>

        {/* Mobile & Tablet Nav Drawer */}
        {menuOpen && (
          <div
            className="site-drawer lg:hidden max-h-[82dvh] overflow-y-auto fv-palette-scroll vr-animate-sheet pb-safe"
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
                  {isGuest ? (
                    <Button onClick={() => { setMenuOpen(false); void signOut(); }}>{isFa ? 'خروج مهمان' : 'Exit guest'}</Button>
                  ) : !isSignedIn && (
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
                    onClick={start}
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

      <main className="flex-1" id="main">{children}</main>

      <footer className="site-footer pb-safe">
        <div className="vr-container py-10 sm:py-12">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
            <div className="sm:col-span-2 space-y-3">
              <div dir="ltr" className="inline-flex items-center gap-2.5">
                <VornLogoIcon size="sm" />
                <span className="site-brand">{t.brand}</span>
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
                onClick={isSignedIn ? start : onOpenAuth}
                className="block w-full py-2 sm:py-1 text-sm text-[var(--vr-ink-soft)] hover:text-[var(--vr-primary)] text-start cursor-pointer"
              >
                {isSignedIn ? t.dashboard : isFa ? 'ورود به حساب' : t.signIn}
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
