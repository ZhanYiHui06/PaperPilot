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

// ─── Tag input ─────────────────────────────────────────────────────────

export interface TagInputProps {
  value: string[];
  onChange: (value: string[]) => void;
  placeholder?: string;
  id?: string;
  /** Characters that commit the current text as a tag (Enter always does). */
  separators?: string[];
  className?: string;
}

/** Free-form tags: type, press Enter or comma; Backspace on empty removes the last. */
export function TagInput({
  value,
  onChange,
  placeholder,
  id,
  separators = [',', '，'],
  className,
}: TagInputProps): React.ReactElement {
  const [draft, setDraft] = useState('');

  const commit = (text: string): void => {
    const parts = text
      .split(new RegExp(`[${separators.join('')}]`))
      .map((t) => t.trim())
      .filter(Boolean);
    const next = [...value];
    for (const p of parts) if (!next.includes(p)) next.push(p);
    if (next.length !== value.length) onChange(next);
    setDraft('');
  };

  return (
    <div
      className={cn(
        'pp-field flex min-h-8 flex-wrap items-center gap-1 rounded-sm px-1.5 py-1 text-body text-fg-strong',
        className,
      )}
      onClick={(e) => (e.currentTarget.querySelector('input') as HTMLInputElement | null)?.focus()}
    >
      {value.map((tag) => (
        <span key={tag} className="flex h-[22px] items-center gap-0.5 rounded-xs bg-recessed pr-0.5 pl-1.5 text-caption text-fg ring-1 ring-line">
          {tag}
          <button
            type="button"
            aria-label={`移除 ${tag}`}
            onClick={(e) => {
              e.stopPropagation();
              onChange(value.filter((t) => t !== tag));
            }}
            className="flex size-4 cursor-pointer items-center justify-center rounded-xs border-0 bg-transparent p-0 text-fg-subtle hover:bg-fill hover:text-fg-strong"
          >
            <X className="size-3" />
          </button>
        </span>
      ))}
      <input
        id={id}
        value={draft}
        placeholder={value.length === 0 ? placeholder : undefined}
        onChange={(e) => {
          const v = e.target.value;
          if (separators.some((s) => v.includes(s))) commit(v);
          else setDraft(v);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault();
            commit(draft);
          } else if (e.key === 'Backspace' && !draft && value.length > 0) {
            onChange(value.slice(0, -1));
          }
        }}
        onBlur={() => draft && commit(draft)}
        className="h-[22px] min-w-[120px] flex-1 bg-transparent px-1 outline-none placeholder:text-fg-subtle"
      />
    </div>
  );
}
