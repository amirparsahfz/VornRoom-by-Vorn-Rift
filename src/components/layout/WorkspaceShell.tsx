import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Globe,
  Home,
  LogOut,
  Menu,
  Moon,
  MoreHorizontal,
  Settings,
  Sun,
  Monitor,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { VornLogoIcon } from '../VornLogoIcon.tsx';
import { PerformanceModeSelect } from '../PerformanceModeSelect.tsx';
import { SidebarNav, type NavGroup, type NavItem } from '../navigation/SidebarNav.tsx';
import { Avatar } from '../ui/Surface.tsx';

export interface WorkspaceShellProps {
  title: string;
  subtitle?: string;
  groups: NavGroup[];
  activeId: string;
  onSelect: (id: string) => void;
  /** Up to 4 primary items pinned in the mobile bottom bar */
  mobilePrimaryIds?: string[];
  workspaceHeaderSlot?: React.ReactNode | ((collapsed: boolean) => React.ReactNode);
  topBarActions?: React.ReactNode;
  onOpenSettings?: () => void;
  onNavigateHome?: () => void;
  children: React.ReactNode;
}

const COLLAPSE_STORAGE_KEY = 'fv_sidebar_collapsed';

export const WorkspaceShell: React.FC<WorkspaceShellProps> = ({
  title,
  subtitle,
  groups,
  activeId,
  onSelect,
  mobilePrimaryIds,
  workspaceHeaderSlot,
  topBarActions,
  onOpenSettings,
  onNavigateHome,
  children,
}) => {
  const { locale, setLocale, theme, setTheme, profile, signOut, navigate } = useApp();
  const isFa = locale === 'fa';

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(COLLAPSE_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [drawerOpen, setDrawerOpen] = useState(false);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(COLLAPSE_STORAGE_KEY, next ? '1' : '0');
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  useEffect(() => {
    if (!drawerOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [drawerOpen]);

  const handleSelectNav = (id: string) => {
    onSelect(id);
    setDrawerOpen(false);
  };

  const allItems: NavItem[] = groups.flatMap((g) => g.items);
  const pinnedMobileItems: NavItem[] = (
    mobilePrimaryIds && mobilePrimaryIds.length > 0
      ? mobilePrimaryIds.map((id) => allItems.find((i) => i.id === id)).filter((i): i is NavItem => Boolean(i))
      : allItems.slice(0, 4)
  ).slice(0, 4);

  const activeItem = allItems.find((i) => i.id === activeId);

  const cycleTheme = () => {
    if (theme === 'light') setTheme('dark');
    else if (theme === 'dark') setTheme('system');
    else setTheme('light');
  };

  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor;
  const themeLabel =
    theme === 'dark'
      ? isFa
        ? 'تاریک'
        : 'Dark'
      : theme === 'light'
        ? isFa
          ? 'روشن'
          : 'Light'
        : isFa
          ? 'سیستم'
          : 'System';

  const CollapseChevron = isFa
    ? collapsed
      ? ChevronLeft
      : ChevronRight
    : collapsed
      ? ChevronRight
      : ChevronLeft;

  const renderSidebarContent = (isDrawer: boolean) => {
    const isMini = collapsed && !isDrawer;
    return (
      <div className="workspace-rail flex flex-col h-full bg-[var(--vr-surface)]">
        {/* Brand Header */}
        <div
          className={`flex items-center gap-2.5 h-14 border-b border-[var(--vr-border)] shrink-0 ${
            isMini ? 'justify-center px-2' : 'justify-between px-3.5'
          }`}
        >
          <button
            type="button"
            onClick={() => (onNavigateHome ? onNavigateHome() : navigate('/'))}
            className="inline-flex items-center gap-2.5 min-w-0 cursor-pointer"
            title={isFa ? 'صفحه اصلی VornRoom' : 'VornRoom Home'}
          >
            <VornLogoIcon size="xs" />
            {!isMini && (
              <div className="min-w-0 text-start">
                <div className="text-sm font-bold text-[var(--vr-ink)] truncate leading-tight">{title}</div>
                {subtitle && <div className="text-[10px] text-[var(--vr-muted)] truncate">{subtitle}</div>}
              </div>
            )}
          </button>

          {isDrawer ? (
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label={isFa ? 'بستن منو' : 'Close menu'}
              className="h-11 w-11 sm:h-9 sm:w-9 rounded-[var(--vr-radius-md)] border border-[var(--vr-border)] text-[var(--vr-muted)] hover:text-[var(--vr-ink)] inline-flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5 sm:w-4 sm:h-4" />
            </button>
          ) : (
            !isMini && (
              <button
                type="button"
                onClick={toggleCollapsed}
                aria-label={isFa ? 'جمع‌کردن منو' : 'Collapse sidebar'}
                title={isFa ? 'جمع‌کردن منو' : 'Collapse sidebar'}
                className="h-8 w-8 rounded-[var(--vr-radius-md)] text-[var(--vr-muted)] hover:text-[var(--vr-ink)] hover:bg-[var(--vr-surface-subtle)] inline-flex items-center justify-center cursor-pointer shrink-0"
              >
                <CollapseChevron className="w-4 h-4" />
              </button>
            )
          )}
        </div>

        {/* Workspace Switcher / Context Slot */}
        {workspaceHeaderSlot && (
          <div className={`border-b border-[var(--vr-border)] shrink-0 ${isMini ? 'p-2' : 'p-3'}`}>
            {typeof workspaceHeaderSlot === 'function' ? workspaceHeaderSlot(isMini) : workspaceHeaderSlot}
          </div>
        )}

        {/* Navigation Links */}
        <SidebarNav
          groups={groups}
          activeId={activeId}
          onSelect={handleSelectNav}
          collapsed={isMini}
          rtl={isFa}
          ariaLabel={title}
        />

        {/* Fixed Footer */}
        <div className={`border-t border-[var(--vr-border)] shrink-0 ${isDrawer ? 'pb-safe' : ''} ${isMini ? 'p-2 space-y-1.5' : 'p-3 space-y-2.5'}`}>
          {isMini && (
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label={isFa ? 'بازکردن منو' : 'Expand sidebar'}
              title={isFa ? 'بازکردن منو' : 'Expand sidebar'}
              className="w-full h-9 rounded-[var(--vr-radius-md)] text-[var(--vr-muted)] hover:text-[var(--vr-ink)] hover:bg-[var(--vr-surface-subtle)] inline-flex items-center justify-center cursor-pointer"
            >
              <CollapseChevron className="w-4 h-4" />
            </button>
          )}

          {!isMini && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={cycleTheme}
                title={isFa ? 'تغییر پوسته' : 'Switch theme'}
                className="min-h-[42px] sm:min-h-0 sm:h-8 px-2.5 rounded-[var(--vr-radius-sm)] border border-[var(--vr-border)] bg-[var(--vr-surface-subtle)] text-[11px] font-medium text-[var(--vr-ink)] inline-flex items-center gap-1.5 cursor-pointer flex-1 justify-center"
              >
                <ThemeIcon className="w-3.5 h-3.5 text-[var(--vr-accent)]" />
                <span>{themeLabel}</span>
              </button>
              <button
                type="button"
                onClick={() => setLocale(isFa ? 'en' : 'fa')}
                title={isFa ? 'تغییر زبان' : 'Switch language'}
                className="min-h-[42px] sm:min-h-0 sm:h-8 px-2.5 rounded-[var(--vr-radius-sm)] border border-[var(--vr-border)] bg-[var(--vr-surface-subtle)] text-[11px] font-medium text-[var(--vr-ink)] inline-flex items-center gap-1.5 cursor-pointer flex-1 justify-center"
              >
                <Globe className="w-3.5 h-3.5 text-[var(--vr-accent)]" />
                <span>{isFa ? 'EN' : 'فا'}</span>
              </button>
            </div>
          )}

          {!isMini && <PerformanceModeSelect className="w-full justify-between" compact />}

          {/* Account row */}
          <div className={`flex items-center gap-2 ${isMini ? 'flex-col' : 'justify-between'}`}>
            <button
              type="button"
              onClick={() => {
                setDrawerOpen(false);
                onOpenSettings?.();
              }}
              title={profile?.displayName || profile?.username || (isFa ? 'تنظیمات حساب' : 'Account settings')}
              className={`flex items-center gap-2 min-w-0 rounded-[var(--vr-radius-md)] hover:bg-[var(--vr-surface-subtle)] cursor-pointer transition-colors ${
                isMini ? 'p-1 justify-center' : 'p-1.5 flex-1 text-start'
              }`}
            >
              <Avatar
                name={profile?.displayName || profile?.username || 'V'}
                src={profile?.avatarUrl}
                size="xs"
              />
              {!isMini && (
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-[var(--vr-ink)] truncate">
                    {profile?.displayName || profile?.username || 'User'}
                  </div>
                  <div className="text-[10px] text-[var(--vr-muted)] truncate font-mono-tabular">
                    @{profile?.username || 'account'}
                  </div>
                </div>
              )}
              {!isMini && onOpenSettings && (
                <Settings className="w-3.5 h-3.5 text-[var(--vr-muted)] shrink-0" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void signOut()}
              aria-label={isFa ? 'خروج' : 'Sign out'}
              title={isFa ? 'خروج از حساب' : 'Sign out'}
              className="h-10 w-10 sm:h-8 sm:w-8 rounded-[var(--vr-radius-md)] text-[var(--vr-muted)] hover:text-[var(--vr-danger)] hover:bg-[var(--vr-danger-soft)] inline-flex items-center justify-center shrink-0 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="workspace min-h-[100dvh] bg-[var(--vr-bg)] text-[var(--vr-ink)] flex flex-col lg:flex-row">
      {/* Desktop Sticky Sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 border-e border-[var(--vr-border)] bg-[var(--vr-surface)] sticky top-0 h-[100dvh] transition-[width] duration-150 ${
          collapsed ? 'w-[72px]' : 'w-[256px]'
        }`}
      >
        {renderSidebarContent(false)}
      </aside>

      {/* Tablet & Mobile Slide-over Drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-[var(--vr-scrim)] flex vr-animate-fade"
          role="dialog"
          aria-modal="true"
          aria-label={title}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setDrawerOpen(false);
          }}
        >
          <div className="w-[min(86vw,300px)] h-full border-e border-[var(--vr-border-strong)] shadow-[var(--vr-shadow-lg)]">
            {renderSidebarContent(true)}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Compact Top Bar (Mobile/Tablet Menu + Active Breadcrumb + Global Actions) */}
        <header className="workspace-bar sticky top-0 z-30 min-h-14 py-1.5 pt-safe border-b border-[var(--vr-border)] bg-[var(--vr-surface)] px-3 sm:px-6 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label={isFa ? 'باز کردن منو' : 'Open menu'}
              className="lg:hidden h-11 w-11 sm:h-9 sm:w-9 rounded-[var(--vr-radius-md)] border border-[var(--vr-border)] bg-[var(--vr-surface)] text-[var(--vr-ink)] inline-flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Menu className="w-5 h-5 sm:w-4 sm:h-4" />
            </button>
            <div className="min-w-0 flex items-center gap-2">
              <span className="lg:hidden text-xs font-bold text-[var(--vr-primary)] dark:text-[var(--vr-peach)] shrink-0">
                {title}
              </span>
              {activeItem && (
                <>
                  <span className="lg:hidden text-[var(--vr-muted)]">/</span>
                  <span className="text-xs sm:text-sm font-semibold text-[var(--vr-ink)] truncate">
                    {activeItem.label}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {topBarActions}
            <button
              type="button"
              onClick={() => (onNavigateHome ? onNavigateHome() : navigate('/'))}
              title={isFa ? 'سایت اصلی' : 'Public site'}
              aria-label={isFa ? 'سایت اصلی' : 'Public site'}
              className="hidden sm:inline-flex h-9 px-2.5 rounded-[var(--vr-radius-md)] border border-[var(--vr-border)] text-xs font-medium text-[var(--vr-muted)] hover:text-[var(--vr-ink)] hover:bg-[var(--vr-surface-subtle)] items-center gap-1.5 cursor-pointer"
            >
              <Home className="w-3.5 h-3.5" />
              <span>{isFa ? 'خانه' : 'Home'}</span>
            </button>
          </div>
        </header>

        {/* Scrollable Workspace Body */}
        <main className="flex-1 min-w-0 p-3 sm:p-5 lg:p-7 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:pb-8">
          <div className="max-w-[82rem] mx-auto space-y-6">{children}</div>
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (< md) */}
      <nav
        aria-label={isFa ? 'دسترسی سریع موبایل' : 'Mobile quick navigation'}
        className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-[var(--vr-border-strong)] bg-[var(--vr-surface)]/95 backdrop-blur-md pb-safe"
      >
        <div className="grid grid-cols-5 min-h-[56px] px-1">
          {pinnedMobileItems.map((item) => {
            const Icon = item.icon;
            const active = item.id === activeId;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectNav(item.id)}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 px-1 min-w-0 cursor-pointer rounded-xl transition-colors ${
                  active ? 'text-[var(--vr-primary)] dark:text-[var(--vr-peach)] font-semibold' : 'text-[var(--vr-muted)]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="text-[10px] truncate w-full text-center">{item.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="min-h-[48px] flex flex-col items-center justify-center gap-0.5 px-1 min-w-0 text-[var(--vr-muted)] cursor-pointer rounded-xl"
          >
            <MoreHorizontal className="w-4 h-4 shrink-0" />
            <span className="text-[10px] truncate w-full text-center">{isFa ? 'بیشتر' : 'More'}</span>
          </button>
        </div>
      </nav>
    </div>
  );
};
