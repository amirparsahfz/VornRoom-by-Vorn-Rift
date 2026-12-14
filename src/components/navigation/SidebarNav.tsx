import React, { useRef } from 'react';
import { handleLinearNavKeyDown } from '../../lib/useSpatialNav.ts';

export interface NavItem {
  id: string;
  label: string;
  icon: React.FC<{ className?: string }>;
  badge?: string | number;
  disabled?: boolean;
}

export interface NavGroup {
  id: string;
  label?: string;
  items: NavItem[];
}

export interface SidebarNavProps {
  groups: NavGroup[];
  activeId: string;
  onSelect: (id: string) => void;
  collapsed?: boolean;
  rtl?: boolean;
  ariaLabel?: string;
}

export const SidebarNav: React.FC<SidebarNavProps> = ({
  groups,
  activeId,
  onSelect,
  collapsed = false,
  rtl = false,
  ariaLabel = 'Workspace navigation',
}) => {
  const navRef = useRef<HTMLElement>(null);

  return (
    <nav
      ref={navRef}
      aria-label={ariaLabel}
      onKeyDown={(e) => handleLinearNavKeyDown(e, navRef, { orientation: 'vertical', rtl })}
      className="flex-1 overflow-y-auto fv-palette-scroll px-2.5 py-2 space-y-4"
    >
      {groups.map((group, gIdx) => {
        if (group.items.length === 0) return null;
        return (
          <div key={group.id} className="space-y-1">
            {group.label && !collapsed ? (
              <div className="px-2.5 pt-1 pb-0.5 text-[11px] font-semibold tracking-wide text-[var(--vr-muted)] uppercase">
                {group.label}
              </div>
            ) : (
              gIdx > 0 && collapsed && <div className="mx-2 my-2 border-t border-[var(--vr-border)]" aria-hidden="true" />
            )}

            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = item.id === activeId;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      data-nav-item="true"
                      disabled={item.disabled}
                      aria-current={active ? 'page' : undefined}
                      title={collapsed ? item.label : undefined}
                      onClick={() => onSelect(item.id)}
                      className={`group relative w-full flex items-center gap-2.5 min-h-[44px] sm:min-h-0 h-11 sm:h-10 rounded-[var(--vr-radius-md)] text-xs sm:text-[13px] font-medium transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                        collapsed ? 'justify-center px-0' : 'px-3 text-start'
                      } ${
                        active
                          ? 'bg-[var(--vr-primary-soft)] text-[var(--vr-primary)] dark:text-[var(--vr-peach)] font-semibold'
                          : 'text-[var(--vr-muted)] hover:text-[var(--vr-ink)] hover:bg-[var(--vr-surface-subtle)]'
                      }`}
                    >
                      {active && (
                        <span
                          aria-hidden="true"
                          className="absolute start-0 top-2 bottom-2 w-[3px] rounded-full bg-[var(--vr-primary)] dark:bg-[var(--vr-peach)]"
                        />
                      )}
                      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      {!collapsed && <span className="truncate flex-1">{item.label}</span>}
                      {!collapsed && item.badge !== undefined && item.badge !== '' && (
                        <span className="ms-auto px-1.5 py-0.5 rounded-[5px] bg-[var(--vr-surface-subtle)] border border-[var(--vr-border)] text-[10px] font-semibold tabular-nums text-[var(--vr-ink-soft)]">
                          {item.badge}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
};
