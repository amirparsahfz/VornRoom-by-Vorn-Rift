import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'subtle' | 'elevated';
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

const PAD_MAP = {
  none: '',
  sm: 'p-3.5',
  md: 'p-4 sm:p-5',
  lg: 'p-5 sm:p-6',
};

export const Card: React.FC<CardProps> = ({
  variant = 'default',
  padding = 'md',
  className = '',
  children,
  ...rest
}) => {
  const variantCls =
    variant === 'elevated' ? 'vr-card-elevated' : variant === 'subtle' ? 'vr-card-subtle' : 'vr-card';
  return (
    <div className={`${variantCls} ${PAD_MAP[padding]} ${className}`} {...rest}>
      {children}
    </div>
  );
};

export interface MetricCardProps {
  label: React.ReactNode;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: React.ReactNode;
  tone?: 'neutral' | 'primary' | 'success' | 'warning' | 'danger' | 'info';
  className?: string;
}

const TONE_ICON_CLS: Record<NonNullable<MetricCardProps['tone']>, string> = {
  neutral: 'bg-[var(--vr-surface-subtle)] text-[var(--vr-ink-soft)]',
  primary: 'bg-[var(--vr-primary-soft)] text-[var(--vr-primary)] dark:text-[var(--vr-peach)]',
  success: 'bg-[var(--vr-success-soft)] text-[var(--vr-success)]',
  warning: 'bg-[var(--vr-warning-soft)] text-[var(--vr-warning)]',
  danger: 'bg-[var(--vr-danger-soft)] text-[var(--vr-danger)]',
  info: 'bg-[var(--vr-info-soft)] text-[var(--vr-info)]',
};

export const MetricCard: React.FC<MetricCardProps> = ({
  label,
  value,
  hint,
  icon,
  tone = 'neutral',
  className = '',
}) => (
  <Card padding="md" className={`vr-metric flex flex-col justify-between gap-2 min-w-0 ${className}`}>
    <div className="flex items-start justify-between gap-2">
      <span className="text-xs font-medium text-[var(--vr-muted)] truncate">{label}</span>
      {icon && (
        <span className={`w-8 h-8 rounded-[var(--vr-radius-md)] inline-flex items-center justify-center shrink-0 ${TONE_ICON_CLS[tone]}`}>
          {icon}
        </span>
      )}
    </div>
    <div className="text-xl sm:text-2xl font-bold tabular-nums text-[var(--vr-ink)] leading-tight truncate">
      {value}
    </div>
    {hint && <div className="text-[11px] text-[var(--vr-muted)] truncate">{hint}</div>}
  </Card>
);

export interface PageHeaderProps {
  title: React.ReactNode;
  description?: React.ReactNode;
  eyebrow?: React.ReactNode;
  actions?: React.ReactNode;
  breadcrumbs?: React.ReactNode;
  className?: string;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  description,
  eyebrow,
  actions,
  breadcrumbs,
  className = '',
}) => (
  <header className={`workspace-title flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-[var(--vr-border)] pb-4 ${className}`}>
    <div className="min-w-0 space-y-1">
      {breadcrumbs}
      {eyebrow && <div className="text-xs font-semibold text-[var(--vr-accent)]">{eyebrow}</div>}
      <h1 className="vr-page-title">{title}</h1>
      {description && <p className="text-xs sm:text-sm text-[var(--vr-muted)] max-w-2xl leading-relaxed">{description}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
  </header>
);

export interface SectionHeaderProps {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

export const SectionHeader: React.FC<SectionHeaderProps> = ({
  title,
  description,
  actions,
  className = '',
}) => (
  <div className={`flex flex-wrap items-center justify-between gap-3 ${className}`}>
    <div className="min-w-0">
      <h2 className="text-sm sm:text-base font-bold text-[var(--vr-ink)]">{title}</h2>
      {description && <p className="text-xs text-[var(--vr-muted)] mt-0.5">{description}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
  </div>
);

export interface BreadcrumbItem {
  label: string;
  onClick?: () => void;
}

export const Breadcrumbs: React.FC<{ items: BreadcrumbItem[]; rtl?: boolean }> = ({ items, rtl = false }) => (
  <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-[var(--vr-muted)] flex-wrap">
    {items.map((item, idx) => {
      const isLast = idx === items.length - 1;
      return (
        <React.Fragment key={`${item.label}-${idx}`}>
          {idx > 0 &&
            (rtl ? (
              <ChevronLeft className="w-3.5 h-3.5 opacity-60 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 opacity-60 shrink-0" aria-hidden="true" />
            ))}
          {item.onClick && !isLast ? (
            <button type="button" onClick={item.onClick} className="hover:text-[var(--vr-ink)] cursor-pointer">
              {item.label}
            </button>
          ) : (
            <span className={isLast ? 'font-semibold text-[var(--vr-ink)]' : ''}>{item.label}</span>
          )}
        </React.Fragment>
      );
    })}
  </nav>
);

export interface AvatarProps {
  name: string;
  src?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const AVATAR_SIZE = {
  xs: 'w-7 h-7 text-[11px]',
  sm: 'w-8 h-8 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-12 h-12 text-base',
};

export const Avatar: React.FC<AvatarProps> = ({ name, src, size = 'sm', className = '' }) => {
  const initial = (name || 'V').trim().slice(0, 1).toUpperCase();
  if (src) {
    return (
      <img
        src={src}
        alt={name}
        className={`rounded-full object-cover border border-[var(--vr-border)] shrink-0 ${AVATAR_SIZE[size]} ${className}`}
        loading="lazy"
        decoding="async"
      />
    );
  }
  return (
    <div
      aria-hidden="true"
      className={`rounded-full bg-[var(--vr-primary)] text-[var(--vr-primary-ink)] font-bold inline-flex items-center justify-center shrink-0 select-none ${AVATAR_SIZE[size]} ${className}`}
    >
      {initial}
    </div>
  );
};

export type StatusTone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger' | 'info';

export interface StatusBadgeProps {
  tone?: StatusTone;
  icon?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

const BADGE_CLS: Record<StatusTone, string> = {
  neutral: 'bg-[var(--vr-surface-subtle)] text-[var(--vr-ink-soft)] border-[var(--vr-border)]',
  primary: 'bg-[var(--vr-primary-soft)] text-[var(--vr-primary)] dark:text-[var(--vr-peach)] border-transparent',
  success: 'bg-[var(--vr-success-soft)] text-[var(--vr-success)] border-transparent',
  warning: 'bg-[var(--vr-warning-soft)] text-[var(--vr-warning)] border-transparent',
  danger: 'bg-[var(--vr-danger-soft)] text-[var(--vr-danger)] border-transparent',
  info: 'bg-[var(--vr-info-soft)] text-[var(--vr-info)] border-transparent',
};

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  tone = 'neutral',
  icon,
  children,
  className = '',
}) => (
  <span
    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--vr-radius-sm)] border text-[11px] font-semibold whitespace-nowrap ${BADGE_CLS[tone]} ${className}`}
  >
    {icon}
    <span>{children}</span>
  </span>
);

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  action,
  className = '',
}) => (
  <div
    className={`vr-empty rounded-[var(--vr-radius-lg)] border border-dashed border-[var(--vr-border-strong)] bg-[var(--vr-surface)] px-5 py-10 text-center flex flex-col items-center justify-center gap-2.5 ${className}`}
  >
    {icon && (
      <div className="w-10 h-10 rounded-[var(--vr-radius-md)] bg-[var(--vr-surface-subtle)] text-[var(--vr-muted)] inline-flex items-center justify-center">
        {icon}
      </div>
    )}
    <div className="text-sm font-semibold text-[var(--vr-ink)]">{title}</div>
    {description && <p className="text-xs text-[var(--vr-muted)] max-w-md leading-relaxed">{description}</p>}
    {action && <div className="pt-1">{action}</div>}
  </div>
);

export const Skeleton: React.FC<{ className?: string }> = ({ className = 'h-4 w-full' }) => (
  <div
    aria-hidden="true"
    className={`rounded-[var(--vr-radius-sm)] bg-[var(--vr-surface-subtle)] animate-pulse ${className}`}
  />
);
