import React, { useEffect } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { Button } from './Button.tsx';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  description?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  closeLabel?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

const MODAL_WIDTH = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
};

export const Modal: React.FC<ModalProps> = ({
  open,
  onClose,
  title,
  description,
  size = 'md',
  closeLabel = 'Close',
  footer,
  children,
}) => {
  const dialogRef = React.useRef<HTMLDivElement>(null);
  const titleId = React.useId();
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement;
    const dialog = dialogRef.current;
    dialog?.focus({ preventScroll: true });
    return () => { if (previous instanceof HTMLElement) previous.focus({ preventScroll: true }); };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key !== 'Tab' || !dialogRef.current) return;
      const targets = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(
        'button:enabled, input:enabled, select:enabled, textarea:enabled, a[href], [tabindex="0"]',
      )).filter(el => el.getClientRects().length && el.tabIndex >= 0);
      const first = targets[0], last = targets[targets.length - 1];
      if (!first || document.activeElement === dialogRef.current ||
          document.activeElement === (e.shiftKey ? first : last)) {
        e.preventDefault();
        (e.shiftKey ? last : first)?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[var(--vr-scrim)] flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto vr-animate-fade"
      ref={dialogRef}
      tabIndex={-1}
      aria-labelledby={title ? titleId : undefined}
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`vr-modal vr-card-elevated w-full ${MODAL_WIDTH[size]} sm:my-auto max-h-[90dvh] sm:max-h-[92dvh] flex flex-col overflow-hidden rounded-b-none rounded-t-2xl sm:rounded-[var(--vr-radius-lg)] vr-animate-sheet sm:vr-animate-modal`}
      >
        <div className="sm:hidden flex justify-center pt-2 pb-0.5 shrink-0">
          <div className="w-10 h-1 rounded-full bg-[var(--vr-border-strong)]" />
        </div>
        {(title || description) && (
          <div className="vr-modal-title flex items-start justify-between gap-3 px-4 sm:px-5 py-3 sm:py-4 border-b border-[var(--vr-border)] shrink-0">
            <div className="min-w-0 space-y-0.5">
              {title && <h2 id={titleId} className="text-base sm:text-lg font-bold text-[var(--vr-ink)]">{title}</h2>}
              {description && <p className="text-xs text-[var(--vr-muted)]">{description}</p>}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={closeLabel}
              className="h-11 w-11 sm:h-9 sm:w-9 rounded-[var(--vr-radius-md)] border border-[var(--vr-border)] text-[var(--vr-muted)] hover:text-[var(--vr-ink)] hover:bg-[var(--vr-surface-subtle)] inline-flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}
        <div className={`vr-modal-body p-4 sm:p-5 overflow-y-auto fv-palette-scroll flex-1 min-h-0 ${!footer ? 'pb-safe' : ''}`}>{children}</div>
        {footer && (
          <div className="px-4 sm:px-5 py-3 sm:py-3.5 pb-safe border-t border-[var(--vr-border)] bg-[var(--vr-surface-subtle)] flex flex-wrap items-center justify-end gap-2 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};

export interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  destructive?: boolean;
  busy?: boolean;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel,
  cancelLabel,
  destructive = true,
  busy = false,
}) => (
  <Modal
    open={open}
    onClose={onClose}
    title={title}
    size="sm"
    footer={
      <>
        <Button variant="secondary" size="sm" onClick={onClose} disabled={busy}>
          {cancelLabel}
        </Button>
        <Button
          variant={destructive ? 'destructive' : 'primary'}
          size="sm"
          loading={busy}
          onClick={onConfirm}
        >
          {confirmLabel}
        </Button>
      </>
    }
  >
    {description && <p className="text-xs sm:text-sm text-[var(--vr-muted)] leading-relaxed">{description}</p>}
  </Modal>
);

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  description?: React.ReactNode;
  side?: 'end' | 'start';
  closeLabel?: string;
  children: React.ReactNode;
}

export const Drawer: React.FC<DrawerProps> = ({
  open,
  onClose,
  title,
  description,
  side = 'end',
  closeLabel = 'Close',
  children,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[var(--vr-scrim)] flex vr-animate-fade"
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full sm:max-w-xl bg-[var(--vr-surface)] border-[var(--vr-border-strong)] h-full flex flex-col shadow-[var(--vr-shadow-lg)] ${
          side === 'end' ? 'ms-auto sm:border-s' : 'me-auto sm:border-e'
        }`}
      >
        <div className="flex items-start justify-between gap-3 px-4 sm:px-5 py-3.5 sm:py-4 pt-safe border-b border-[var(--vr-border)] shrink-0">
          <div className="min-w-0">
            {title && <h2 className="text-base font-bold text-[var(--vr-ink)]">{title}</h2>}
            {description && <p className="text-xs text-[var(--vr-muted)] mt-0.5">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            className="h-11 w-11 sm:h-9 sm:w-9 rounded-[var(--vr-radius-md)] border border-[var(--vr-border)] text-[var(--vr-muted)] hover:text-[var(--vr-ink)] inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        <div className="p-4 sm:p-5 pb-safe overflow-y-auto fv-palette-scroll flex-1 min-h-0">{children}</div>
      </div>
    </div>
  );
};

export interface AlertBannerProps {
  tone?: 'info' | 'success' | 'warning' | 'danger';
  children: React.ReactNode;
  onDismiss?: () => void;
  className?: string;
}

const ALERT_CLS = {
  info: 'bg-[var(--vr-info-soft)] border-[var(--vr-info)]/30 text-[var(--vr-info)]',
  success: 'bg-[var(--vr-success-soft)] border-[var(--vr-success)]/30 text-[var(--vr-success)]',
  warning: 'bg-[var(--vr-warning-soft)] border-[var(--vr-warning)]/30 text-[var(--vr-warning)]',
  danger: 'bg-[var(--vr-danger-soft)] border-[var(--vr-danger)]/30 text-[var(--vr-danger)]',
};

export const AlertBanner: React.FC<AlertBannerProps> = ({
  tone = 'info',
  children,
  onDismiss,
  className = '',
}) => {
  const Icon = tone === 'success' ? CheckCircle2 : tone === 'info' ? Info : AlertCircle;
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={`rounded-[var(--vr-radius-md)] border px-3.5 py-2.5 text-xs flex items-start gap-2.5 ${ALERT_CLS[tone]} ${className}`}
    >
      <Icon className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
      <div className="flex-1 min-w-0 leading-relaxed text-[var(--vr-ink)]">{children}</div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center text-[var(--vr-muted)] hover:text-[var(--vr-ink)] cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
};
