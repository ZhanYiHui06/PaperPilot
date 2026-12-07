import { Select as BaseSelect } from '@base-ui/react/select';
import { Check, ChevronsUpDown } from 'lucide-react';
import { cn } from './cn';

export interface SelectOption<V extends string = string> {
  value: V;
  label: React.ReactNode;
  /** Optional secondary line or icon, shown before the label. */
  icon?: React.ReactNode;
  disabled?: boolean;
  /** Options sharing a group are listed under a small heading, in order of first appearance. */
  group?: string;
}

export interface SelectProps<V extends string = string> {
  value: V | null;
  onChange: (value: V) => void;
  options: ReadonlyArray<SelectOption<V>>;
  placeholder?: string;
  size?: 'sm' | 'md';
  disabled?: boolean;
  id?: string;
  className?: string;
  /** Visual style: a recessed field (default) or a quiet inline trigger. */
  appearance?: 'field' | 'ghost';
  'aria-label'?: string;
}

function groupOptions<O extends { group?: string }>(options: ReadonlyArray<O>): [string | undefined, O[]][] {
  const map = new Map<string | undefined, O[]>();
  for (const o of options) {
    const list = map.get(o.group) ?? [];
    list.push(o);
    map.set(o.group, list);
  }
  return [...map.entries()];
}

export function Select<V extends string = string>({
  value,
  onChange,
  options,
  placeholder = '请选择',
  size = 'md',
  disabled,
  id,
  className,
  appearance = 'field',
  ...aria
}: SelectProps<V>): React.ReactElement {
  const items = Object.fromEntries(options.map((o) => [o.value, o.label]));
  const renderItem = (o: SelectOption<V>): React.ReactElement => (
    <BaseSelect.Item
      key={o.value}
      value={o.value}
      disabled={o.disabled}
      className={cn(
        'grid cursor-default grid-cols-[16px_1fr] items-center gap-2 rounded-sm py-1.5 pr-3 pl-2 text-body text-fg outline-none select-none',
        'data-[highlighted]:bg-tint data-[highlighted]:text-fg-strong data-[disabled]:opacity-45',
      )}
    >
      <BaseSelect.ItemIndicator className="col-start-1 flex text-fg-strong">
        <Check className="size-3.5" />
      </BaseSelect.ItemIndicator>
      <BaseSelect.ItemText className="col-start-2 flex min-w-0 items-center gap-2 truncate">
        {o.icon}
        {o.label}
      </BaseSelect.ItemText>
    </BaseSelect.Item>
  );
  return (
    <BaseSelect.Root
      items={items}
      value={value}
      onValueChange={(v) => {
        if (v != null) onChange(v as V);
      }}
      disabled={disabled}
    >
      <BaseSelect.Trigger
        id={id}
        aria-label={aria['aria-label']}
        className={cn(
          'inline-flex min-w-0 cursor-default items-center justify-between gap-2 rounded-sm px-2.5 text-left',
          size === 'sm' ? 'h-[26px] text-caption' : 'h-8 text-body',
          appearance === 'field'
            ? 'pp-field text-fg-strong'
            : 'text-fg hover:bg-tint data-[popup-open]:bg-tint',
          'disabled:opacity-50',
          className,
        )}
      >
        <BaseSelect.Value className="truncate data-[placeholder]:text-fg-subtle">
          {(v: string | null) => (v == null ? placeholder : items[v])}
        </BaseSelect.Value>
        <BaseSelect.Icon className="flex shrink-0 text-fg-subtle">
          <ChevronsUpDown className="size-3.5" />
        </BaseSelect.Icon>
      </BaseSelect.Trigger>
      <BaseSelect.Portal>
        <BaseSelect.Positioner sideOffset={4} alignItemWithTrigger={false} className="z-50 outline-none">
          <BaseSelect.Popup className="pp-popup max-h-[min(var(--available-height),320px)] min-w-[var(--anchor-width)] overflow-y-auto p-1 outline-none">
            {groupOptions(options).map(([group, opts]) =>
              group ? (
                <BaseSelect.Group key={group} className="not-first:mt-1 not-first:border-t not-first:border-hairline not-first:pt-1">
                  <BaseSelect.GroupLabel className="px-2 pt-1 pb-0.5 text-caption font-medium text-fg-subtle">
                    {group}
                  </BaseSelect.GroupLabel>
                  {opts.map(renderItem)}
                </BaseSelect.Group>
              ) : (
                opts.map(renderItem)
              ),
            )}
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
}
