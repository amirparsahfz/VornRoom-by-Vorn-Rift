import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface SegmentedOption<T extends string> {
  value: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
  disabled?: boolean;
}

export interface SegmentedControlProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  options: SegmentedOption<T>[];
  className?: string;
  fullWidth?: boolean;
}

export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  className = '',
  fullWidth = false,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="tablist"
      className={`vr-segment inline-flex items-center gap-1 p-1 rounded-[var(--vr-radius-md)] bg-[var(--vr-surface-subtle)] border border-[var(--vr-border)] overflow-x-auto fv-palette-scroll-hide ${
        fullWidth ? 'w-full' : ''
      } ${className}`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            disabled={opt.disabled}
            onClick={() => onChange(opt.value)}
            className={`min-h-[40px] sm:min-h-0 sm:h-8 px-3 rounded-[7px] text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
              fullWidth ? 'flex-1' : ''
            } ${
              active
                ? 'bg-[var(--vr-surface)] text-[var(--vr-ink)] shadow-[var(--vr-shadow-xs)] border border-[var(--vr-border)]'
                : 'text-[var(--vr-muted)] hover:text-[var(--vr-ink)] border border-transparent'
            }`}
          >
            {opt.icon}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export interface PaginationProps {
  page: number;
  totalPages: number;
  onPageChange: (nextPage: number) => void;
  rtl?: boolean;
  summary?: React.ReactNode;
}

export const Pagination: React.FC<PaginationProps> = ({
  page,
  totalPages,
  onPageChange,
  rtl = false,
  summary,
}) => {
  if (totalPages <= 1 && !summary) return null;
  const safeTotal = Math.max(1, totalPages);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--vr-border)] text-xs text-[var(--vr-muted)]">
      <div>{summary}</div>
      {safeTotal > 1 && (
        <div className="inline-flex items-center gap-1.5">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
            aria-label="Previous page"
            className="h-11 w-11 sm:h-8 sm:w-8 rounded-[var(--vr-radius-sm)] border border-[var(--vr-border)] bg-[var(--vr-surface)] inline-flex items-center justify-center disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed hover:bg-[var(--vr-surface-subtle)]"
          >
            {rtl ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
          <span className="px-2 tabular-nums font-medium text-[var(--vr-ink)]">
            {page} / {safeTotal}
          </span>
          <button
            type="button"
            disabled={page >= safeTotal}
            onClick={() => onPageChange(page + 1)}
            aria-label="Next page"
            className="h-11 w-11 sm:h-8 sm:w-8 rounded-[var(--vr-radius-sm)] border border-[var(--vr-border)] bg-[var(--vr-surface)] inline-flex items-center justify-center disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed hover:bg-[var(--vr-surface-subtle)]"
          >
            {rtl ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </button>
        </div>
      )}
    </div>
  );
};

export const FilterBar: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className = '',
}) => (
  <div className={`vr-card-subtle p-3 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 ${className}`}>
    {children}
  </div>
);

export const TableWrapper: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className = '',
}) => (
  <div className={`vr-card overflow-hidden ${className}`}>
    <div className="overflow-x-auto fv-palette-scroll">{children}</div>
  </div>
);
