import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, MoreHorizontal, Search, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { handleLinearNavKeyDown } from '../lib/useSpatialNav.ts';

export interface ScrollMenuItem {
  id: string;
  label: string;
  subtitle?: string;
  icon: React.ComponentType<{ className?: string }>;
  groupId: string;
  badge?: number | string;
  accent?: 'plum' | 'rose' | 'peach' | 'emerald' | 'amber';
}

export interface ScrollMenuGroup {
  id: string;
  label: string;
  accentColor?: string;
}

export interface ScrollMenuEdgeToggle {
  collapsed: boolean;
  onToggle: () => void;
  label: string;
}

interface PaletteScrollMenuProps {
  items: ScrollMenuItem[];
  groups: ScrollMenuGroup[];
  activeId: string;
  onSelect: (id: string) => void;
  locale: 'fa' | 'en';
  layoutIdPrefix: string;
  title?: string;
  subtitle?: string;
  headerSlot?: React.ReactNode;
  footerSlot?: React.ReactNode;
  searchable?: boolean;
  collapsed?: boolean;
  /** Renders a small round handle on the island's inner edge that collapses / expands it. */
  edgeToggle?: ScrollMenuEdgeToggle;
  mobilePrimaryIds?: string[];
  className?: string;
}

/** Soft tinted icon chips for inactive rows; the active row paints its own gradient. */
const ACCENT_CHIP: Record<NonNullable<ScrollMenuItem['accent']>, string> = {
  plum: 'bg-[#502D55]/10 text-[#502D55] dark:bg-[#F6DBC0]/12 dark:text-[#F6DBC0]',
  rose: 'bg-[#935073]/12 text-[#8A4A6B] dark:bg-[#D49AB8]/16 dark:text-[#EBC3D5]',
  peach: 'bg-[#C8845B]/14 text-[#9A5F3A] dark:bg-[#E7B798]/16 dark:text-[#F6DBC0]',
  emerald: 'bg-emerald-600/12 text-emerald-700 dark:bg-emerald-400/16 dark:text-emerald-200',
  amber: 'bg-amber-600/14 text-amber-700 dark:bg-amber-400/16 dark:text-amber-200',
};

/**
 * PaletteScrollMenu — the Violet Dusk navigation.
 *
 * Desktop: a free-floating glass island. It never touches the viewport edges or the
 * workspace beside it: it hovers with its own radius, depth and glow, and a small round
 * handle on its inner edge collapses it to an icon rail. The active destination is a single
 * gradient pill that glides between rows.
 *
 * Mobile: a horizontal ribbon (tablet), a floating thumb-zone dock and a bottom sheet.
 */
export const PaletteScrollMenu: React.FC<PaletteScrollMenuProps> = ({
  items,
  groups,
  activeId,
  onSelect,
  locale,
  layoutIdPrefix,
  title,
  subtitle,
  headerSlot,
  footerSlot,
  searchable = false,
  collapsed = false,
  edgeToggle,
  mobilePrimaryIds,
  className = '',
}) => {
  const isFa = locale === 'fa';
  const scrollContainerRef = useRef<HTMLElement | null>(null);
  const mobileRibbonRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [canScrollUp, setCanScrollUp] = useState(false);
  const [canScrollDown, setCanScrollDown] = useState(false);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        (item.subtitle && item.subtitle.toLowerCase().includes(q)),
    );
  }, [items, query]);

  const groupedSections = useMemo(() => {
    return groups
      .map((g) => ({
        group: g,
        items: filteredItems.filter((item) => item.groupId === g.id),
      }))
      .filter((sec) => sec.items.length > 0);
  }, [groups, filteredItems]);

  const syncScrollIndicators = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const maxScroll = el.scrollHeight - el.clientHeight;
    if (maxScroll <= 4) {
      setCanScrollUp((v) => (v ? false : v));
      setCanScrollDown((v) => (v ? false : v));
      return;
    }
    const up = el.scrollTop > 12;
    const down = el.scrollTop < maxScroll - 12;
    setCanScrollUp((v) => (v === up ? v : up));
    setCanScrollDown((v) => (v === down ? v : down));
  }, []);

  useEffect(() => {
    syncScrollIndicators();
    const timer = window.setTimeout(syncScrollIndicators, 120);
    return () => window.clearTimeout(timer);
  }, [syncScrollIndicators, groupedSections.length, collapsed]);

  // Re-measure when the island itself is resized (window resize, header content changes).
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => syncScrollIndicators());
    ro.observe(el);
    return () => ro.disconnect();
  }, [syncScrollIndicators]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const activeBtn = el.querySelector<HTMLElement>(`[data-menu-id="${CSS.escape(activeId)}"]`);
    // `nearest` keeps the page itself still; only the list scrolls.
    activeBtn?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [activeId]);

  // "/" jumps to the menu search, like every good command palette.
  useEffect(() => {
    if (!searchable || collapsed) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      if (!searchRef.current || searchRef.current.offsetParent === null) return;
      e.preventDefault();
      searchRef.current.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [searchable, collapsed]);

  const jumpToGroup = (groupId: string) => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const target = container.querySelector<HTMLElement>(`[data-group-anchor="${CSS.escape(groupId)}"]`);
    target?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  const mobilePrimary = useMemo(() => {
    if (mobilePrimaryIds && mobilePrimaryIds.length > 0) {
      const picked = mobilePrimaryIds
        .map((id) => items.find((i) => i.id === id))
        .filter((x): x is ScrollMenuItem => Boolean(x));
      if (picked.length > 0) return picked.slice(0, 4);
    }
    return items.slice(0, 4);
  }, [items, mobilePrimaryIds]);

  const activeInMore = !mobilePrimary.some((p) => p.id === activeId);

  // Edge fades show where the list continues, instead of nudge buttons.
  const topStop = canScrollUp ? 'transparent 0px, #000 26px' : '#000 0px';
  const bottomStop = canScrollDown ? '#000 calc(100% - 26px), transparent 100%' : '#000 100%';
  const fadeMask =
    canScrollUp || canScrollDown ? `linear-gradient(to bottom, ${topStop}, ${bottomStop})` : undefined;

  // The handle points toward the island's own side when open, away from it when collapsed.
  const ToggleIcon = (isFa ? !collapsed : collapsed) ? ChevronRight : ChevronLeft;

  return (
    <>
      {/* DESKTOP: FLOATING ISLAND */}
      <div className={`relative hidden lg:block h-full min-h-0 ${className}`}>
        <div className="vd-island relative flex flex-col h-full min-h-0 overflow-hidden">
          <div aria-hidden="true" className="vd-island-glow pointer-events-none absolute inset-x-0 top-0 h-36" />

          {(title || headerSlot || searchable) && (
            <div className="relative z-10 px-3.5 pt-3.5 pb-3 space-y-3 shrink-0">
              {headerSlot}
              {!collapsed && (title || subtitle) && (
                <div className="px-1">
                  {title && (
                    <div className="text-xs font-extrabold tracking-tight text-[#502D55] dark:text-[#F6DBC0] truncate">
                      {title}
                    </div>
                  )}
                  {subtitle && <div className="text-[11px] text-[var(--fv-muted)] truncate mt-0.5">{subtitle}</div>}
                </div>
              )}

              {searchable && !collapsed && (
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#935073] dark:text-[#F6DBC0]/70 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
                  <input
                    ref={searchRef}
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setQuery('');
                        e.currentTarget.blur();
                      }
                    }}
                    aria-label={isFa ? 'جستجو در منو' : 'Search menu'}
                    placeholder={isFa ? 'دنبال چی می‌گردی؟' : 'Jump to…'}
                    className="w-full h-10 ps-10 pe-9 rounded-full vd-surface-input text-xs focus:ring-2 focus:ring-[#935073]/40"
                  />
                  {!query && (
                    <kbd
                      aria-hidden="true"
                      className="absolute top-1/2 -translate-y-1/2 end-3 h-5 min-w-5 px-1.5 rounded-md border border-[var(--fv-border)] text-[10px] leading-5 text-center text-[var(--fv-muted)] font-mono-tabular"
                    >
                      /
                    </kbd>
                  )}
                </div>
              )}

              {!collapsed && groupedSections.length > 1 && !query && (
                <div className="flex items-center gap-1.5 overflow-x-auto fv-palette-scroll-hide">
                  {groupedSections.map((sec) => (
                    <button
                      key={sec.group.id}
                      type="button"
                      onClick={() => jumpToGroup(sec.group.id)}
                      className="px-2.5 py-1 rounded-full text-[10.5px] font-semibold whitespace-nowrap shrink-0 bg-[#502D55]/8 hover:bg-[#502D55]/14 dark:bg-[#F6DBC0]/8 dark:hover:bg-[#F6DBC0]/16 text-[#502D55] dark:text-[#F6DBC0] transition-colors cursor-pointer"
                    >
                      {sec.group.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <nav
            ref={scrollContainerRef}
            onScroll={syncScrollIndicators}
            onKeyDown={(e) => handleLinearNavKeyDown(e, scrollContainerRef, { orientation: 'vertical', rtl: isFa })}
            aria-label={title || (isFa ? 'منوی ناوبری' : 'Navigation Menu')}
            style={fadeMask ? { maskImage: fadeMask, WebkitMaskImage: fadeMask } : undefined}
            className={`relative z-10 flex-1 min-h-0 overflow-y-auto fv-palette-scroll py-1.5 space-y-3.5 ${
              collapsed ? 'px-2.5' : 'px-3'
            }`}
          >
            {groupedSections.length === 0 ? (
              <div className="py-10 px-4 text-center text-xs leading-6 text-[var(--fv-muted)]">
                {isFa ? 'چیزی پیدا نکردم. یه کلمه‌ی دیگه امتحان کن.' : 'Nothing matches. Try another word.'}
              </div>
            ) : (
              groupedSections.map((section) => (
                <div key={section.group.id} data-group-anchor={section.group.id} className="space-y-1">
                  {!collapsed ? (
                    <div className="flex items-center gap-2 px-2 pt-1 pb-0.5">
                      <span className="w-1 h-1 rounded-full bg-[#935073] dark:bg-[#F6DBC0]/80" aria-hidden="true" />
                      <span className="text-[10.5px] font-bold tracking-wide text-[var(--fv-muted)] truncate">
                        {section.group.label}
                      </span>
                      <span className="flex-1 h-px bg-[var(--fv-border)]" />
                    </div>
                  ) : (
                    <span className="block h-px mx-3 my-1.5 bg-[var(--fv-border)]" aria-hidden="true" />
                  )}

                  {section.items.map((item) => {
                    const Icon = item.icon;
                    const active = activeId === item.id;
                    const chip = ACCENT_CHIP[item.accent || 'plum'];
                    const hasBadge = item.badge !== undefined && Number(item.badge) > 0;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-nav-item="true"
                        data-menu-id={item.id}
                        aria-current={active ? 'page' : undefined}
                        aria-label={collapsed ? item.label : undefined}
                        title={collapsed ? item.label : undefined}
                        onClick={() => onSelect(item.id)}
                        className={`vd-nav-row group relative w-full rounded-[18px] flex items-center text-start cursor-pointer transition-colors duration-200 ${
                          collapsed ? 'h-12 justify-center' : 'min-h-[50px] gap-3 ps-2.5 pe-3 py-1.5'
                        } ${active ? 'text-[#F8F4E9]' : 'text-[var(--fv-ink)] hover:bg-[#502D55]/7 dark:hover:bg-[#F6DBC0]/9'}`}
                      >
                        {active && (
                          <motion.span
                            layoutId={`${layoutIdPrefix}-pill`}
                            transition={{ type: 'spring', stiffness: 480, damping: 38 }}
                            aria-hidden="true"
                            className="vd-nav-pill absolute inset-0 rounded-[18px]"
                          />
                        )}

                        <span
                          className={`relative z-10 w-9 h-9 rounded-[13px] shrink-0 flex items-center justify-center transition-transform duration-200 group-hover:scale-105 ${
                            active ? 'bg-white/18 text-[#F8F4E9]' : chip
                          }`}
                        >
                          <Icon className="w-[18px] h-[18px]" />
                          {collapsed && hasBadge && (
                            <span
                              aria-hidden="true"
                              className="absolute -top-0.5 -end-0.5 w-2.5 h-2.5 rounded-full bg-[#C88A5B] ring-2 ring-[var(--fv-canvas)]"
                            />
                          )}
                        </span>

                        {!collapsed && (
                          <span className="relative z-10 min-w-0 flex-1">
                            <span className={`block text-[13px] leading-5 truncate ${active ? 'font-bold' : 'font-semibold'}`}>
                              {item.label}
                            </span>
                            {item.subtitle && (
                              <span
                                className={`block text-[10.5px] leading-4 truncate ${
                                  active ? 'text-[#F6DBC0]/90' : 'text-[var(--fv-muted)]'
                                }`}
                              >
                                {item.subtitle}
                              </span>
                            )}
                          </span>
                        )}

                        {!collapsed && hasBadge && (
                          <span
                            className={`relative z-10 text-[11px] font-mono-tabular font-bold min-w-[24px] h-6 px-2 rounded-full inline-flex items-center justify-center shrink-0 ${
                              active
                                ? 'bg-white/22 text-[#F8F4E9]'
                                : 'bg-[#502D55]/10 text-[#502D55] dark:bg-[#F6DBC0]/14 dark:text-[#F6DBC0]'
                            }`}
                          >
                            {item.badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </nav>

          {footerSlot && (
            <div className="relative z-10 px-3.5 pt-3 pb-3.5 shrink-0">
              <span className="block h-px mb-3 bg-gradient-to-r from-transparent via-[var(--fv-border-strong)] to-transparent" aria-hidden="true" />
              {footerSlot}
            </div>
          )}
        </div>

        {edgeToggle && (
          <button
            type="button"
            onClick={edgeToggle.onToggle}
            aria-label={edgeToggle.label}
            aria-expanded={!edgeToggle.collapsed}
            className="vd-edge-toggle"
          >
            <ToggleIcon className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* TABLET RIBBON + FLOATING PHONE DOCK (< lg) */}
      <div className="lg:hidden">
        <div
          ref={mobileRibbonRef}
          onKeyDown={(e) => handleLinearNavKeyDown(e, mobileRibbonRef, { orientation: 'horizontal', rtl: isFa })}
          className="hidden sm:flex items-center gap-1.5 overflow-x-auto fv-palette-scroll pb-2 pt-1"
        >
          {items.map((item) => {
            const Icon = item.icon;
            const active = activeId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-nav-item="true"
                aria-current={active ? 'page' : undefined}
                onClick={() => onSelect(item.id)}
                className={`relative min-h-[42px] px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-all ${
                  active
                    ? 'bg-gradient-to-r from-[#502D55] to-[#935073] text-[#F8F4E9] shadow-[0_10px_22px_-10px_rgba(147,80,115,0.9)]'
                    : 'fv-glass-blue text-[var(--fv-ink)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
                {item.badge !== undefined && Number(item.badge) > 0 && (
                  <span className="font-mono-tabular text-[10px] opacity-85">({item.badge})</span>
                )}
              </button>
            );
          })}
        </div>

        <nav
          aria-label={isFa ? 'ناوبری سریع موبایل' : 'Mobile quick navigation'}
          className="vd-dock fixed inset-x-3 z-40 sm:hidden px-1.5 py-1.5"
        >
          <div className="grid grid-cols-5 items-center gap-1">
            {mobilePrimary.map((item) => {
              const Icon = item.icon;
              const active = activeId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => onSelect(item.id)}
                  className={`min-h-[52px] py-1 px-1 rounded-[18px] flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
                    active
                      ? 'bg-gradient-to-br from-[#502D55] to-[#935073] text-[#F8F4E9] font-bold shadow-[0_8px_18px_-8px_rgba(147,80,115,0.9)]'
                      : 'text-[var(--fv-muted)]'
                  }`}
                >
                  <Icon className="w-[18px] h-[18px] shrink-0" />
                  <span className="text-[10px] leading-tight truncate max-w-full">{item.label}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setMobileSheetOpen(true)}
              aria-haspopup="dialog"
              className={`min-h-[52px] py-1 px-1 rounded-[18px] flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
                activeInMore
                  ? 'bg-gradient-to-br from-[#502D55] to-[#935073] text-[#F8F4E9] font-bold shadow-[0_8px_18px_-8px_rgba(147,80,115,0.9)]'
                  : 'text-[var(--fv-muted)]'
              }`}
            >
              <MoreHorizontal className="w-[18px] h-[18px] shrink-0" />
              <span className="text-[10px] leading-tight">{isFa ? 'بیشتر' : 'More'}</span>
            </button>
          </div>
        </nav>

        <AnimatePresence>
          {mobileSheetOpen && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileSheetOpen(false)}
              className="fixed inset-0 z-50 bg-[#160A1A]/65 backdrop-blur-sm flex items-end sm:hidden"
            >
              <motion.div
                role="dialog"
                aria-modal="true"
                aria-label={title || (isFa ? 'همه‌ی بخش‌ها' : 'All sections')}
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ type: 'spring', stiffness: 360, damping: 34 }}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-h-[82dvh] rounded-t-[30px] fv-glass border-t border-[#F6DBC0]/30 flex flex-col pb-safe"
              >
                <div className="w-10 h-1.5 rounded-full bg-[#935073]/40 mx-auto my-2.5 shrink-0" />
                <div className="px-4 pb-3 border-b border-[var(--fv-border)] flex items-center justify-between gap-3 shrink-0">
                  <div>
                    <div className="text-sm font-bold text-[#502D55] dark:text-[#F6DBC0]">
                      {title || (isFa ? 'همه‌ی بخش‌ها' : 'All sections')}
                    </div>
                    {subtitle && <div className="text-[11px] text-[var(--fv-muted)]">{subtitle}</div>}
                  </div>
                  <button
                    type="button"
                    onClick={() => setMobileSheetOpen(false)}
                    aria-label={isFa ? 'بستن' : 'Close'}
                    className="h-10 w-10 rounded-full fv-glass-blue inline-flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto fv-palette-scroll p-4 space-y-4">
                  {groupedSections.map((sec) => (
                    <div key={sec.group.id} className="space-y-2">
                      <div className="text-[11px] font-bold text-[#935073] dark:text-[#F6DBC0] flex items-center gap-2">
                        <span className="w-1.5 h-3.5 rounded-full bg-gradient-to-b from-[#502D55] to-[#F6DBC0]" />
                        <span>{sec.group.label}</span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {sec.items.map((item) => {
                          const Icon = item.icon;
                          const active = activeId === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              aria-current={active ? 'page' : undefined}
                              onClick={() => {
                                onSelect(item.id);
                                setMobileSheetOpen(false);
                              }}
                              className={`min-h-[52px] px-3 py-2 rounded-[18px] text-xs font-semibold flex items-center gap-2 text-start cursor-pointer transition-all ${
                                active ? 'vd-btn-primary shadow-sm' : 'fv-glass-blue text-[var(--fv-ink)]'
                              }`}
                            >
                              <Icon className="w-4 h-4 shrink-0" />
                              <span className="truncate">{item.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                  {footerSlot && <div className="pt-2 border-t border-[var(--fv-border)]">{footerSlot}</div>}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </>
  );
};
