import { Checkbox as BaseCheckbox } from '@base-ui/react/checkbox';
import { Switch as BaseSwitch } from '@base-ui/react/switch';
import { ToggleGroup } from '@base-ui/react/toggle-group';
import { Toggle } from '@base-ui/react/toggle';
import { Tabs as BaseTabs } from '@base-ui/react/tabs';
import { Check, Minus } from 'lucide-react';
import { cn } from './cn';

// ─── Checkbox ──────────────────────────────────────────────────────────

export interface CheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  indeterminate?: boolean;
  disabled?: boolean;
  children?: React.ReactNode;
  className?: string;
}

export function Checkbox({ checked, onChange, indeterminate, disabled, children, className }: CheckboxProps): React.ReactElement {
  return (
    <label
      className={cn(
        'inline-flex cursor-default items-center gap-2 text-body text-fg-strong select-none',
        disabled && 'opacity-50',
        className,
      )}
    >
      <BaseCheckbox.Root
        checked={checked}
        indeterminate={indeterminate}
        disabled={disabled}
        onCheckedChange={(c) => onChange(c)}
        className={cn(
          'pp-field flex size-4 shrink-0 items-center justify-center rounded-xs p-0',
          'data-[checked]:border-[var(--pp-btn-primary-edge)] data-[checked]:bg-ink data-[checked]:text-fg-on-ink',
          'data-[indeterminate]:border-[var(--pp-btn-primary-edge)] data-[indeterminate]:bg-ink data-[indeterminate]:text-fg-on-ink',
        )}
      >
        <BaseCheckbox.Indicator className="flex data-[unchecked]:hidden">
          {indeterminate ? <Minus className="size-3" strokeWidth={3} /> : <Check className="size-3" strokeWidth={3} />}
        </BaseCheckbox.Indicator>
      </BaseCheckbox.Root>
      {children}
    </label>
  );
}

// ─── Switch ────────────────────────────────────────────────────────────

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  id?: string;
  'aria-label'?: string;
}

export function Switch({ checked, onChange, disabled, id, ...aria }: SwitchProps): React.ReactElement {
  return (
    <BaseSwitch.Root
      id={id}
      checked={checked}
      disabled={disabled}
      onCheckedChange={(c) => onChange(c)}
      aria-label={aria['aria-label']}
      className={cn(
        'relative flex h-[18px] w-8 shrink-0 rounded-full p-0.5',
        'bg-fill shadow-[inset_0_1px_2px_var(--pp-shadow-edge)] transition-colors duration-150 ease-out',
        'data-[checked]:bg-ink disabled:opacity-50',
      )}
    >
      <BaseSwitch.Thumb
        className={cn(
          'pp-raised size-3.5 rounded-full transition-transform duration-150 ease-out',
          'data-[checked]:translate-x-3.5',
        )}
      />
    </BaseSwitch.Root>
  );
}

// ─── Segmented control ─────────────────────────────────────────────────

export interface SegmentedOption<V extends string> {
  value: V;
  label: React.ReactNode;
  icon?: React.ReactNode;
}

export interface SegmentedProps<V extends string> {
  value: V;
  onChange: (value: V) => void;
  options: ReadonlyArray<SegmentedOption<V>>;
  size?: 'sm' | 'md';
  className?: string;
  'aria-label'?: string;
}

export function Segmented<V extends string>({
  value,
  onChange,
  options,
  size = 'md',
  className,
  ...aria
}: SegmentedProps<V>): React.ReactElement {
  return (
    <ToggleGroup
      value={[value]}
      onValueChange={(v) => {
        if (v.length) onChange(v[0] as V);
      }}
      aria-label={aria['aria-label']}
      className={cn(
        'inline-flex items-center gap-0.5 rounded-md bg-recessed p-[3px] shadow-[inset_0_1px_1px_var(--pp-shadow-drop)]',
        className,
      )}
    >
      {options.map((o) => (
        <Toggle
          key={o.value}
          value={o.value}
          className={cn(
            'inline-flex items-center justify-center gap-1.5 rounded-sm px-2.5 font-medium text-fg-muted select-none',
            'transition-[color,background-color,box-shadow] duration-150 ease-out hover:text-fg-strong',
            'data-[pressed]:pp-raised data-[pressed]:text-fg-strong [&_svg]:size-3.5',
            size === 'sm' ? 'h-[22px] text-caption' : 'h-[26px] text-body',
          )}
        >
          {o.icon}
          {o.label}
        </Toggle>
      ))}
    </ToggleGroup>
  );
}

// ─── Tabs (underline style, for in-page sections) ──────────────────────

export interface TabsProps<V extends string> {
  value: V;
  onChange: (value: V) => void;
  tabs: ReadonlyArray<{ value: V; label: React.ReactNode; count?: number }>;
  className?: string;
}

export function Tabs<V extends string>({ value, onChange, tabs, className }: TabsProps<V>): React.ReactElement {
  return (
    <BaseTabs.Root value={value} onValueChange={(v) => onChange(v as V)}>
      <BaseTabs.List className={cn('relative flex gap-4 border-b border-hairline', className)}>
        {tabs.map((t) => (
          <BaseTabs.Tab
            key={t.value}
            value={t.value}
            className={cn(
              'flex h-9 items-center gap-1.5 text-body font-medium text-fg-muted outline-none select-none',
              'transition-colors duration-150 hover:text-fg-strong data-[active]:text-fg-strong',
            )}
          >
            {t.label}
            {t.count != null && (
              <span className="pp-num rounded-xs bg-recessed px-1 text-caption text-fg-muted">{t.count}</span>
            )}
          </BaseTabs.Tab>
        ))}
        <BaseTabs.Indicator className="absolute bottom-[-1px] left-[var(--active-tab-left)] h-0.5 w-[var(--active-tab-width)] rounded-full bg-accent transition-[left,width] duration-200 ease-out" />
      </BaseTabs.List>
    </BaseTabs.Root>
  );
}
