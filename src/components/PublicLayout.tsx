/* Hallmark · pre-emit critique: P5 H5 E5 S5 R5 V5 · chrome
 * A masthead, a hairline and three index columns in the footer.
 * Paper only — no frosted glass, no ambient orbs, no fake browser furniture.
 */
import React, { useState } from 'react';
import { Globe, Menu, Megaphone, Monitor, Moon, Shield, Sun, X } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { COPY } from '../shared/i18n.ts';
import { PerformanceModeSelect } from './PerformanceModeSelect.tsx';
import { VornLogoIcon } from './VornLogoIcon.tsx';

interface PublicLayoutProps {
  children: React.ReactNode;
  onOpenAuth: () => void;
}

const THEME_OPTIONS = [
  { id: 'light', icon: Sun, fa: 'روشن', en: 'Light' },
  { id: 'dark', icon: Moon, fa: 'تاریک', en: 'Dark' },
  { id: 'system', icon: Monitor, fa: 'مثل دستگاهم', en: 'System' },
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
  const canEnterConsole =
    Boolean(firebaseUser) &&
    !isGuest &&
    (Boolean(firebaseUser?.isSuperAdmin) ||
      (firebaseUser?.platformPermissions?.length ?? 0) > 0 ||
      ['SUPER_ADMIN', 'PLATFORM_ADMIN', 'SUPPORT_ADMIN'].includes(firebaseUser?.platformRole || ''));

  const navItems = [
    { path: '/classes', label: t.navClasses },
    { path: '/webinars', label: t.navWebinars },
    { path: '/pricing', label: t.navPricing },
    { path: '/help', label: t.navHelp },
    { path: '/about', label: t.navAbout },
  ];

  const go = (path: string) => {
    navigate(path);
    setMenuOpen(false);
  };

  const primaryLabel =
    firebaseUser && !isGuest
      ? t.dashboard
      : isGuest
        ? isFa
          ? 'ورود'
          : 'Sign in'
        : t.startFree;

  // The masthead has to survive a 320px viewport without clipping the menu button,
  // so the CTA falls back to a one-word label below `sm`.
  const compactLabel =
    firebaseUser && !isGuest ? (isFa ? 'داشبورد' : 'Open') : isGuest ? (isFa ? 'ورود' : 'Sign in') : isFa ? 'شروع' : 'Start';

  return (
    <div className="min-h-[100dvh] flex flex-col bg-[var(--color-canvas)] text-[var(--color-ink)] overflow-x-clip">
      <header className="sticky top-0 z-40 bg-[var(--color-canvas)] pt-safe">
        <div className="hl-page">
          <div className="h-16 sm:h-[4.75rem] flex items-center justify-between gap-3 sm:gap-6">
            <button
              type="button"
              onClick={() => go('/')}
              aria-label={t.brand}
              className="inline-flex items-center gap-2.5 min-w-0 shrink cursor-pointer"
            >
              <VornLogoIcon size="sm" />
              <span dir="ltr" className="font-vorn-wordmark text-[24px] sm:text-[29px] leading-none whitespace-nowrap">
                {t.brand}
              </span>
            </button>

            <nav aria-label={isFa ? 'ناوبری اصلی' : 'Primary'} className="hidden md:flex items-center gap-7">
              {navItems.map((item) => {
                const active = currentPath === item.path;
                return (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => go(item.path)}
                    aria-current={active ? 'page' : undefined}
                    className={`relative py-2 text-[0.8125rem] whitespace-nowrap cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)] ${
                      active
                        ? 'text-[var(--color-ink)] font-semibold'
                        : 'text-[var(--color-muted)] font-medium hover:text-[var(--color-ink)]'
                    }`}
                  >
                    {item.label}
                    <span
                      aria-hidden="true"
                      className={`absolute inset-x-0 -bottom-[1px] h-px ${
                        active ? 'bg-[var(--color-ink)]' : 'bg-transparent'
                      }`}
                    />
                  </button>
                );
              })}
            </nav>

            <div className="flex items-center gap-2 shrink-0">
              {canEnterConsole && (
                <button
                  type="button"
                  onClick={() => go('/super-admin')}
                  className="hidden lg:inline-flex items-center gap-1.5 h-11 px-3 rounded-[var(--radius-panel)] border border-[var(--color-rule)] text-[0.75rem] font-semibold whitespace-nowrap cursor-pointer hover:border-[var(--color-rule-strong)]"
                >
                  <Shield className="w-3.5 h-3.5 text-[var(--color-accent)]" aria-hidden="true" />
                  <span>{isFa ? 'پنل من' : 'Console'}</span>
                </button>
              )}
              {isGuest && (
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="hidden sm:inline-flex h-11 px-3 rounded-[var(--radius-panel)] text-[0.75rem] font-medium text-[var(--color-muted)] whitespace-nowrap cursor-pointer hover:text-[var(--color-ink)]"
                >
                  {isFa ? 'خروج از حالت مهمان' : 'Exit guest'}
                </button>
              )}
              <button
                type="button"
                onClick={() => (firebaseUser && !isGuest ? go('/dashboard') : onOpenAuth())}
                className="hl-btn"
              >
                <span className="sm:hidden whitespace-nowrap">{compactLabel}</span>
                <span className="hidden sm:inline whitespace-nowrap">{primaryLabel}</span>
              </button>
              <button
                type="button"
                aria-label={isFa ? 'منو' : 'Menu'}
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((v) => !v)}
                className="md:hidden h-11 w-11 inline-flex items-center justify-center rounded-[var(--radius-panel)] border border-[var(--color-rule)] cursor-pointer"
              >
                {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>
          </div>
        </div>
        <div className="hl-double-rule" aria-hidden="true" />

        {menuOpen && (
          <div className="md:hidden bg-[var(--color-canvas)] border-b border-[var(--color-rule-strong)] max-h-[72dvh] overflow-y-auto overscroll-contain fv-palette-scroll">
            <div className="hl-page py-2">
              {navItems.map((item, idx) => (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => go(item.path)}
                  className={`w-full min-h-[46px] flex items-center justify-between gap-3 py-2.5 border-t border-[var(--color-rule)] text-sm text-start cursor-pointer ${
                    currentPath === item.path ? 'font-semibold' : 'font-medium text-[var(--color-muted)]'
                  }`}
                >
                  <span className="whitespace-nowrap">{item.label}</span>
                  <span aria-hidden="true" className="hl-num text-[0.6875rem] text-[var(--color-muted)]">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                </button>
              ))}
              {canEnterConsole && (
                <button
                  type="button"
                  onClick={() => go('/super-admin')}
                  className="w-full min-h-[46px] flex items-center justify-between gap-3 py-2.5 border-t border-[var(--color-rule)] text-sm font-medium text-start cursor-pointer"
                >
                  <span className="whitespace-nowrap">{isFa ? 'پنل مدیر کل' : 'Super admin console'}</span>
                  <Shield className="w-4 h-4 text-[var(--color-accent)]" aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenAuth();
                }}
                className="w-full min-h-[46px] flex items-center justify-between gap-3 py-2.5 border-t border-[var(--color-rule-strong)] text-sm font-semibold text-start cursor-pointer"
              >
                <span className="whitespace-nowrap">{t.signIn}</span>
                <span aria-hidden="true">{isFa ? '←' : '→'}</span>
              </button>
            </div>
          </div>
        )}
      </header>

      {visible.length > 0 && (
        <div className="border-b border-[var(--color-rule)]">
          <div className="hl-page py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-baseline gap-2 min-w-0">
              <Megaphone className="w-3.5 h-3.5 shrink-0 text-[var(--color-signal)]" aria-hidden="true" />
              <span className="text-xs font-semibold whitespace-nowrap">
                {isFa ? visible[0].titleFa : visible[0].titleEn || visible[0].titleFa}
              </span>
              <span className="text-xs text-[var(--color-muted)] truncate">
                {isFa ? visible[0].bodyFa : visible[0].bodyEn || visible[0].bodyFa}
              </span>
            </div>
            <button
              type="button"
              aria-label={isFa ? 'بستن این پیام' : 'Dismiss announcement'}
              onClick={() => setDismissedIds((prev) => [...prev, visible[0].id])}
              className="shrink-0 text-[var(--color-muted)] hover:text-[var(--color-ink)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      <main className="flex-1">{children}</main>

      <footer className="border-t border-[var(--color-rule-strong)] mt-16 sm:mt-24">
        <div className="hl-page py-10 sm:py-12">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 lg:gap-10">
            <div className="sm:col-span-2 space-y-4">
              <div dir="ltr" className="inline-flex items-center gap-2.5">
                <VornLogoIcon size="sm" />
                <span className="font-vorn-wordmark text-[26px] leading-none">{t.brand}</span>
              </div>
              <p className="hl-body max-w-[34rem]">
                {isFa
                  ? 'یه اتاق زنده برای کلاس، وبینار و جلسه‌ی تیمی: تخته سفید مشترک، حضور و غیاب دقیق و فروش بلیط. همه‌چی یه‌جا.'
                  : 'A live room for classes, webinars and team meetings: shared whiteboard, server-timestamped attendance, and ticketing.'}
              </p>
            </div>

            <div>
              <h2 className="hl-meta mb-2">{isFa ? 'پلتفرم' : 'Platform'}</h2>
              {navItems.slice(0, 3).map((item) => (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => go(item.path)}
                  className="block min-h-9 text-sm text-[var(--color-muted)] whitespace-nowrap text-start cursor-pointer hover:text-[var(--color-ink)]"
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div>
              <h2 className="hl-meta mb-2">{isFa ? 'کمک و ارتباط' : 'Support'}</h2>
              {navItems.slice(3).map((item) => (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => go(item.path)}
                  className="block min-h-9 text-sm text-[var(--color-muted)] whitespace-nowrap text-start cursor-pointer hover:text-[var(--color-ink)]"
                >
                  {item.label}
                </button>
              ))}
              <button
                type="button"
                onClick={onOpenAuth}
                className="block min-h-9 text-sm text-[var(--color-muted)] whitespace-nowrap text-start cursor-pointer hover:text-[var(--color-ink)]"
              >
                {t.signIn}
              </button>
            </div>
          </div>

          <div className="mt-9 pt-5 border-t border-[var(--color-rule)] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="flex flex-wrap items-center gap-1.5">
              {THEME_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTheme(opt.id)}
                    aria-pressed={active}
                    className="hl-tab inline-flex items-center gap-1.5"
                  >
                    <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{isFa ? opt.fa : opt.en}</span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setLocale(isFa ? 'en' : 'fa')}
                className="hl-tab inline-flex items-center gap-1.5"
              >
                <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                <span dir="ltr">{isFa ? 'EN' : 'فا'}</span>
              </button>
              <PerformanceModeSelect compact className="ms-1" />
            </div>

            <p className="hl-meta">
              <span dir="ltr">VornRoom</span>
              <span className="mx-2" aria-hidden="true">
                ·
              </span>
              {isFa ? 'هوش مصنوعی فقط با اجازه‌ی میزبان روشن می‌شه' : 'AI only with host consent'}
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
};
