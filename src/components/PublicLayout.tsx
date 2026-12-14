import React, { useEffect, useState } from 'react';
import { Globe, Menu, Megaphone, Monitor, Moon, Sun, X } from 'lucide-react';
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
  const currentPath = route.split('?')[0];
  const visible = activeAnnouncements.filter((a) => !dismissedIds.includes(a.id));

  const navItems = [
    { path: '/classes', label: t.navClasses },
    { path: '/webinars', label: t.navWebinars },
    { path: '/pricing', label: t.navPricing },
    { path: '/help', label: t.navHelp },
    { path: '/about', label: t.navAbout },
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

  const primaryLabel =
    firebaseUser && !isGuest ? t.dashboard : isGuest ? (isFa ? 'ورود' : 'Sign in') : t.startFree;
  const compactLabel =
    firebaseUser && !isGuest ? (isFa ? 'داشبورد' : 'Open') : isGuest ? (isFa ? 'ورود' : 'Sign in') : isFa ? 'شروع' : 'Start';

  return (
    <div className="min-h-[100dvh] flex flex-col bg-[var(--vr-bg)] text-[var(--vr-ink)] overflow-x-clip">
      <header className="sticky top-0 z-40 border-b border-[var(--vr-border)] bg-[var(--vr-surface)] pt-safe">
        <div className="vr-container">
          <div className="h-16 flex items-center justify-between gap-3">
            {/* Brand */}
            <button
              type="button"
              onClick={() => go('/')}
              aria-label={t.brand}
              className="inline-flex items-center gap-2.5 min-w-0 shrink cursor-pointer"
            >
              <VornLogoIcon size="sm" />
              <span dir="ltr" className="font-vorn-wordmark text-[24px] sm:text-[28px] leading-none whitespace-nowrap">
                {t.brand}
              </span>
            </button>

            {/* Primary Links */}
            <nav aria-label={isFa ? 'ناوبری اصلی' : 'Primary navigation'} className="hidden md:flex items-center gap-1 lg:gap-2">
              {navItems.map((item) => {
                const active = currentPath === item.path;
                return (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => go(item.path)}
                    aria-current={active ? 'page' : undefined}
                    className={`h-9 px-3 rounded-[var(--vr-radius-md)] text-[13px] whitespace-nowrap cursor-pointer transition-colors ${
                      active
                        ? 'bg-[var(--vr-primary-soft)] text-[var(--vr-primary)] dark:text-[var(--vr-peach)] font-semibold'
                        : 'text-[var(--vr-muted)] font-medium hover:text-[var(--vr-ink)] hover:bg-[var(--vr-surface-subtle)]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>

            {/* Actions */}
            <div className="flex items-center gap-2 shrink-0">
              {isGuest && (
                <Button variant="ghost" size="sm" onClick={() => void signOut()} className="hidden sm:inline-flex">
                  {isFa ? 'خروج مهمان' : 'Exit guest'}
                </Button>
              )}
              <Button
                variant="primary"
                size="md"
                onClick={() => (firebaseUser && !isGuest ? go('/dashboard') : onOpenAuth())}
              >
                <span className="sm:hidden">{compactLabel}</span>
                <span className="hidden sm:inline">{primaryLabel}</span>
              </Button>
              <button
                type="button"
                aria-label={isFa ? 'منو' : 'Menu'}
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((v) => !v)}
                className="md:hidden h-11 w-11 inline-flex items-center justify-center rounded-[var(--vr-radius-md)] border border-[var(--vr-border)] bg-[var(--vr-surface)] text-[var(--vr-ink)] cursor-pointer"
              >
                {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>
          </div>
        </div>

        {/* Mobile Nav Drawer */}
        {menuOpen && (
          <div className="md:hidden border-t border-[var(--vr-border)] bg-[var(--vr-surface)] max-h-[78dvh] overflow-y-auto fv-palette-scroll vr-animate-sheet pb-safe">
            <div className="vr-container py-3 space-y-1.5">
              {navItems.map((item) => {
                const active = currentPath === item.path;
                return (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => go(item.path)}
                    className={`w-full min-h-[44px] px-3 rounded-[var(--vr-radius-md)] flex items-center justify-between text-sm text-start cursor-pointer ${
                      active
                        ? 'bg-[var(--vr-primary-soft)] text-[var(--vr-primary)] dark:text-[var(--vr-peach)] font-semibold'
                        : 'text-[var(--vr-ink-soft)] hover:bg-[var(--vr-surface-subtle)]'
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
                <Button
                  variant="primary"
                  size="md"
                  className="w-full"
                  onClick={() => {
                    setMenuOpen(false);
                    if (firebaseUser && !isGuest) go('/dashboard');
                    else onOpenAuth();
                  }}
                >
                  {primaryLabel}
                </Button>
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

      <footer className="border-t border-[var(--vr-border)] bg-[var(--vr-surface)] mt-14 sm:mt-20 pb-safe">
        <div className="vr-container py-10 sm:py-12">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
            <div className="sm:col-span-2 space-y-3">
              <div dir="ltr" className="inline-flex items-center gap-2.5">
                <VornLogoIcon size="sm" />
                <span className="font-vorn-wordmark text-[26px] leading-none">{t.brand}</span>
              </div>
              <p className="text-xs sm:text-sm text-[var(--vr-muted)] max-w-md leading-relaxed">
                {isFa
                  ? 'یه اتاق زنده برای کلاس، وبینار و جلسه‌ی تیمی: تخته سفید مشترک، حضور و غیاب دقیق و فروش بلیط. همه‌چی یه‌جا.'
                  : 'A unified platform for live classes, webinars, and team sessions: shared whiteboard, server-stamped attendance, and ticketing.'}
              </p>
            </div>

            <div className="space-y-1">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--vr-muted)] mb-2">
                {isFa ? 'پلتفرم' : 'Platform'}
              </h2>
              {navItems.slice(0, 3).map((item) => (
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
                {isFa ? 'کمک و ارتباط' : 'Support'}
              </h2>
              {navItems.slice(3).map((item) => (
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
                onClick={onOpenAuth}
                className="block w-full py-2 sm:py-1 text-sm text-[var(--vr-ink-soft)] hover:text-[var(--vr-primary)] text-start cursor-pointer"
              >
                {t.signIn}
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
              <span dir="ltr" className="font-semibold text-[var(--vr-ink-soft)]">VornRoom</span>
              <span className="mx-2" aria-hidden="true">·</span>
              {isFa ? 'هوش مصنوعی فقط با اجازه‌ی میزبان روشن می‌شه' : 'AI runs only with explicit host consent'}
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
};
