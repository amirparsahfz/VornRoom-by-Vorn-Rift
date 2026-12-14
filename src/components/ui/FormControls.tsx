import React, { useId, useState } from 'react';
import { Eye, EyeOff, Search, Upload, X } from 'lucide-react';

export interface FormFieldProps {
  label?: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  required?: boolean;
  htmlFor?: string;
  className?: string;
  children: React.ReactNode;
}

export const FormField: React.FC<FormFieldProps> = ({
  label,
  hint,
  error,
  required,
  htmlFor,
  className = '',
  children,
}) => {
  const fieldId = useId();
  const control = React.isValidElement<{id?: string}>(children) ? children : null;
  const id = htmlFor ?? control?.props.id ?? fieldId;
  return (
    <div className={`space-y-1.5 ${className}`}>
      {label && (
        <label htmlFor={id} className="block text-xs font-semibold text-[var(--vr-ink-soft)]">
          {label}
          {required && <span className="text-[var(--vr-danger)] ms-1" aria-hidden="true">*</span>}
        </label>
      )}
      {control && control.type !== React.Fragment ? React.cloneElement(control, {id}) : children}
      {error ? (
        <p className="text-[11px] font-medium text-[var(--vr-danger)]" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[11px] text-[var(--vr-muted)]">{hint}</p>
      ) : null}
    </div>
  );
};

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
  inputSize?: 'sm' | 'md' | 'lg';
}

const INPUT_HEIGHT = {
  sm: 'min-h-[40px] sm:min-h-0 sm:h-9 text-base sm:text-xs px-3',
  md: 'min-h-[44px] sm:min-h-0 sm:h-10 text-base sm:text-sm px-3.5',
  lg: 'h-11 text-base sm:text-sm px-3.5',
};

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ hasError = false, inputSize = 'md', className = '', ...rest }, ref) => (
    <input
      ref={ref}
      className={`vr-input ${INPUT_HEIGHT[inputSize]} ${
        hasError ? 'border-[var(--vr-danger)] focus:border-[var(--vr-danger)]' : ''
      } ${className}`}
      {...rest}
    />
  ),
);
Input.displayName = 'Input';

export interface PasswordInputProps extends Omit<InputProps, 'type'> {
  toggleLabel?: string;
}

export const PasswordInput = React.forwardRef<HTMLInputElement, PasswordInputProps>(
  ({ toggleLabel = 'Toggle password visibility', className = '', ...rest }, ref) => {
    const [visible, setVisible] = useState(false);
    return (
      <div className="relative" dir={rest.dir}>
        <Input
          ref={ref}
          type={visible ? 'text' : 'password'}
          className={`pe-10 ${className}`}
          {...rest}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={toggleLabel}
          aria-pressed={visible}
          className="absolute inset-y-0 end-0 px-3 inline-flex items-center justify-center text-[var(--vr-muted)] hover:text-[var(--vr-ink)] cursor-pointer"
        >
          {visible ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
        </button>
      </div>
    );
  },
);
PasswordInput.displayName = 'PasswordInput';

export interface SearchInputProps extends Omit<InputProps, 'type'> {
  onClear?: () => void;
  clearLabel?: string;
}

export const SearchInput = React.forwardRef<HTMLInputElement, SearchInputProps>(
  ({ value, onClear, clearLabel = 'Clear', className = '', ...rest }, ref) => {
    const hasValue = typeof value === 'string' && value.length > 0;
    return (
      <div className="relative w-full">
        <Search
          className="w-4 h-4 text-[var(--vr-muted)] pointer-events-none absolute top-1/2 -translate-y-1/2 start-3"
          aria-hidden="true"
        />
        <Input
          ref={ref}
          type="search"
          aria-label={rest.placeholder}
          value={value}
          className={`ps-9 ${hasValue && onClear ? 'pe-9' : ''} ${className}`}
          {...rest}
        />
        {hasValue && onClear && (
          <button
            type="button"
            onClick={onClear}
            aria-label={clearLabel}
            className="absolute inset-y-0 end-0 px-2.5 inline-flex items-center text-[var(--vr-muted)] hover:text-[var(--vr-ink)] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    );
  },
);
SearchInput.displayName = 'SearchInput';

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  hasError?: boolean;
  selectSize?: 'sm' | 'md' | 'lg';
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ hasError = false, selectSize = 'md', className = '', children, ...rest }, ref) => (
    <select
      ref={ref}
      className={`vr-input ${INPUT_HEIGHT[selectSize]} cursor-pointer ${
        hasError ? 'border-[var(--vr-danger)]' : ''
      } ${className}`}
      {...rest}
    >
      {children}
    </select>
  ),
);
Select.displayName = 'Select';

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  hasError?: boolean;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ hasError = false, className = '', ...rest }, ref) => (
    <textarea
      ref={ref}
      className={`vr-input p-3 text-sm min-h-[88px] ${
        hasError ? 'border-[var(--vr-danger)]' : ''
      } ${className}`}
      {...rest}
    />
  ),
);
Textarea.displayName = 'Textarea';

export interface CheckboxProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: React.ReactNode;
  description?: React.ReactNode;
}

export const Checkbox: React.FC<CheckboxProps> = ({ label, description, className = '', id, ...rest }) => {
  const autoId = useId();
  const inputId = id || autoId;
  return (
    <label htmlFor={inputId} className={`inline-flex items-start gap-2.5 cursor-pointer select-none ${className}`}>
      <input
        id={inputId}
        type="checkbox"
        className="mt-0.5 h-4 w-4 rounded border-[var(--vr-border-strong)] accent-[var(--vr-primary)] shrink-0 cursor-pointer"
        {...rest}
      />
      {(label || description) && (
        <span className="min-w-0">
          {label && <span className="block text-xs font-medium text-[var(--vr-ink)]">{label}</span>}
          {description && <span className="block text-[11px] text-[var(--vr-muted)]">{description}</span>}
        </span>
      )}
    </label>
  );
};

export interface RadioProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: React.ReactNode;
  description?: React.ReactNode;
}

export const Radio: React.FC<RadioProps> = ({ label, description, className = '', id, ...rest }) => {
  const autoId = useId();
  const inputId = id || autoId;
  return (
    <label htmlFor={inputId} className={`inline-flex items-start gap-2.5 cursor-pointer select-none ${className}`}>
      <input
        id={inputId}
        type="radio"
        className="mt-0.5 h-4 w-4 accent-[var(--vr-primary)] shrink-0 cursor-pointer"
        {...rest}
      />
      <span className="min-w-0">
        <span className="block text-xs font-medium text-[var(--vr-ink)]">{label}</span>
        {description && <span className="block text-[11px] text-[var(--vr-muted)]">{description}</span>}
      </span>
    </label>
  );
};

export interface ToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: React.ReactNode;
  description?: React.ReactNode;
  disabled?: boolean;
  className?: string;
}

export const Toggle: React.FC<ToggleProps> = ({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  className = '',
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={`min-h-[44px] sm:min-h-0 inline-flex items-center justify-between gap-3 text-start cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${className}`}
  >
    {(label || description) && (
      <span className="min-w-0">
        {label && <span className="block text-xs font-semibold text-[var(--vr-ink)]">{label}</span>}
        {description && <span className="block text-[11px] text-[var(--vr-muted)]">{description}</span>}
      </span>
    )}
    <span
      aria-hidden="true"
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-150 ${
        checked
          ? 'bg-[var(--vr-primary)] border-transparent'
          : 'bg-[var(--vr-surface-subtle)] border-[var(--vr-border-strong)]'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform duration-150 ${
          checked ? 'translate-x-5 rtl:-translate-x-5' : 'translate-x-1 rtl:-translate-x-1'
        }`}
      />
    </span>
  </button>
);

export interface FileInputProps {
  label: string;
  accept?: string;
  disabled?: boolean;
  busy?: boolean;
  onFileSelect: (file: File) => void;
  className?: string;
}

export const FileInput: React.FC<FileInputProps> = ({
  label,
  accept,
  disabled = false,
  busy = false,
  onFileSelect,
  className = '',
}) => (
  <label
    className={`inline-flex items-center justify-center gap-2 min-h-[44px] sm:min-h-0 sm:h-9 px-3.5 rounded-[var(--vr-radius-md)] border border-[var(--vr-border-strong)] bg-[var(--vr-surface)] hover:bg-[var(--vr-surface-subtle)] text-xs font-semibold text-[var(--vr-ink)] cursor-pointer transition-colors ${
      disabled || busy ? 'opacity-50 pointer-events-none' : ''
    } ${className}`}
  >
    <Upload className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
    <span>{label}</span>
    <input
      type="file"
      accept={accept}
      disabled={disabled || busy}
      className="sr-only"
      onChange={(e) => {
        const f = e.target.files?.[0];
        if (f) onFileSelect(f);
        e.target.value = '';
      }}
    />
  </label>
);
