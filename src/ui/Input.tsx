import { forwardRef, useId, useState } from 'react';
import { Eye, EyeOff, Search, X } from 'lucide-react';
import { cn } from './cn';

type InputSize = 'sm' | 'md' | 'lg';

const SIZE: Record<InputSize, string> = {
  sm: 'h-[26px] text-caption',
  md: 'h-8 text-body',
  lg: 'h-9 text-body-lg',
};

export interface InputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size' | 'prefix'> {
  size?: InputSize;
  /** Element shown inside the field before the text (usually an icon). */
  prefix?: React.ReactNode;
  /** Element shown inside the field after the text. */
  suffix?: React.ReactNode;
  invalid?: boolean;
  /** Class for the outer field box. `className` goes to the <input>. */
  wrapperClassName?: string;
}

/** Text input. The box is the recessed `.pp-field`; the <input> is bare. */
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { size = 'md', prefix, suffix, invalid, className, wrapperClassName, disabled, ...props },
  ref,
) {
  return (
    <div
      data-invalid={invalid || undefined}
      className={cn(
        'pp-field flex items-center gap-2 rounded-sm px-2.5 text-fg-strong',
        SIZE[size],
        disabled && 'pointer-events-none opacity-50',
        wrapperClassName,
      )}
    >
      {prefix && <span className="flex shrink-0 text-fg-subtle [&_svg]:size-4">{prefix}</span>}
      <input
        ref={ref}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        className={cn(
          'h-full min-w-0 flex-1 bg-transparent outline-none placeholder:text-fg-subtle',
          className,
        )}
        {...props}
      />
      {suffix && <span className="flex shrink-0 items-center text-fg-subtle [&_svg]:size-4">{suffix}</span>}
    </div>
  );
});

export interface SearchInputProps extends Omit<InputProps, 'prefix' | 'onChange'> {
  value: string;
  onChange: (value: string) => void;
}

export function SearchInput({ value, onChange, placeholder = '搜索…', ...props }: SearchInputProps): React.ReactElement {
  return (
    <Input
      type="search"
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && value) {
          e.stopPropagation();
          onChange('');
        }
      }}
      prefix={<Search />}
      suffix={
        value ? (
          <button
            type="button"
            aria-label="清除"
            className="flex rounded-xs text-fg-subtle hover:text-fg-strong"
            onClick={() => onChange('')}
          >
            <X />
          </button>
        ) : undefined
      }
      className="[&::-webkit-search-cancel-button]:hidden"
      {...props}
    />
  );
}

export const PasswordInput = forwardRef<HTMLInputElement, Omit<InputProps, 'type' | 'suffix'>>(
  function PasswordInput(props, ref) {
    const [visible, setVisible] = useState(false);
    return (
      <Input
        ref={ref}
        type={visible ? 'text' : 'password'}
        autoComplete="off"
        suffix={
          <button
            type="button"
            aria-label={visible ? '隐藏' : '显示'}
            className="flex rounded-xs text-fg-subtle hover:text-fg-strong"
            onClick={() => setVisible((v) => !v)}
          >
            {visible ? <EyeOff /> : <Eye />}
          </button>
        }
        {...props}
      />
    );
  },
);

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { className, invalid, ...props },
  ref,
) {
  return (
    <textarea
      ref={ref}
      aria-invalid={invalid || undefined}
      className={cn(
        'pp-field block w-full resize-y rounded-sm px-2.5 py-1.5 text-body text-fg-strong',
        'placeholder:text-fg-subtle disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
});

export interface FieldProps {
  label?: React.ReactNode;
  /** Secondary line under the label, e.g. a format hint. */
  hint?: React.ReactNode;
  error?: React.ReactNode;
  required?: boolean;
  /** Content on the right of the label row (e.g. a small action). */
  extra?: React.ReactNode;
  className?: string;
  children: (id: string) => React.ReactNode;
}

/** Label + control + hint/error, with the label wired to the control. */
export function Field({ label, hint, error, required, extra, className, children }: FieldProps): React.ReactElement {
  const id = useId();
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {(label || extra) && (
        <div className="flex items-center justify-between gap-2">
          {label && (
            <label htmlFor={id} className="text-body font-medium text-fg">
              {label}
              {required && <span className="ml-0.5 text-danger">*</span>}
            </label>
          )}
          {extra}
        </div>
      )}
      {children(id)}
      {error ? (
        <p className="text-caption text-danger">{error}</p>
      ) : hint ? (
        <p className="text-caption text-fg-muted">{hint}</p>
      ) : null}
    </div>
  );
}
