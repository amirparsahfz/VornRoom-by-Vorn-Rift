import React from 'react';
import { Loader2 } from 'lucide-react';

export type ButtonVariant = 'primary' | 'secondary' | 'tertiary' | 'ghost' | 'destructive';
export type ButtonSize = 'xs' | 'sm' | 'md' | 'lg';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  iconOnly?: boolean;
  fullWidthMobile?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--vr-primary)] text-[var(--vr-primary-ink)] border border-transparent hover:bg-[var(--vr-primary-hover)] shadow-[var(--vr-shadow-xs)]',
  secondary:
    'bg-[var(--vr-surface)] text-[var(--vr-ink)] border border-[var(--vr-border-strong)] hover:bg-[var(--vr-surface-subtle)] shadow-[var(--vr-shadow-xs)]',
  tertiary:
    'bg-[var(--vr-primary-soft)] text-[var(--vr-primary)] dark:text-[var(--vr-peach)] border border-transparent hover:bg-[var(--vr-accent-soft)]',
  ghost:
    'bg-transparent text-[var(--vr-muted)] border border-transparent hover:text-[var(--vr-ink)] hover:bg-[var(--vr-surface-subtle)]',
  destructive:
    'bg-[var(--vr-danger)] text-white border border-transparent hover:brightness-110 shadow-[var(--vr-shadow-xs)]',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: 'h-8 px-2.5 text-xs gap-1.5 rounded-[var(--vr-radius-sm)]',
  sm: 'min-h-[44px] sm:min-h-0 sm:h-9 px-3.5 text-xs gap-1.5 rounded-[var(--vr-radius-md)]',
  md: 'min-h-[44px] sm:min-h-0 sm:h-10 px-4 text-sm gap-2 rounded-[var(--vr-radius-md)]',
  lg: 'h-11 px-5 text-sm gap-2 rounded-[var(--vr-radius-md)]',
};

const ICON_SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: 'h-8 w-8 p-0 rounded-[var(--vr-radius-sm)]',
  sm: 'min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-9 sm:w-9 p-0 rounded-[var(--vr-radius-md)]',
  md: 'min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-10 sm:w-10 p-0 rounded-[var(--vr-radius-md)]',
  lg: 'h-11 w-11 p-0 rounded-[var(--vr-radius-md)]',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = 'secondary',
      size = 'md',
      loading = false,
      iconOnly = false,
      fullWidthMobile = false,
      leftIcon,
      rightIcon,
      disabled,
      className = '',
      children,
      type = 'button',
      ...rest
    },
    ref,
  ) => {
    const isDisabled = Boolean(disabled || loading);
    const display = className.split(/\s+/).includes('hidden') ? '' : 'inline-flex';
    const sizeCls = iconOnly ? ICON_SIZE_CLASSES[size] : SIZE_CLASSES[size];
    return (
      <button
        ref={ref}
        type={type}
        data-variant={variant}
        disabled={isDisabled}
        className={`${display} items-center justify-center font-semibold whitespace-nowrap select-none cursor-pointer transition-[background-color,border-color,color,transform] duration-150 active:translate-y-[0.5px] disabled:opacity-50 disabled:cursor-not-allowed disabled:active:translate-y-0 ${VARIANT_CLASSES[variant]} ${sizeCls} ${
          fullWidthMobile ? 'w-full sm:w-auto' : ''
        } ${className}`}
        {...rest}
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" /> : leftIcon}
        {children}
        {!loading && rightIcon}
      </button>
    );
  },
);

Button.displayName = 'Button';
