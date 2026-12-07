import { Menu as BaseMenu } from "@base-ui/react/menu";
import { ContextMenu as BaseContextMenu } from "@base-ui/react/context-menu";
import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";
import { Popover as BasePopover } from "@base-ui/react/popover";
import { cn } from "./cn";

// ─── Tooltip ───────────────────────────────────────────────────────────

export const TooltipProvider = BaseTooltip.Provider;

export interface TooltipProps {
  content: React.ReactNode;
  children: React.ReactElement;
  side?: "top" | "bottom" | "left" | "right";
  /** Keyboard shortcut hint, shown dimmed after the text. */
  shortcut?: string;
}

export function Tooltip({
  content,
  children,
  side = "top",
  shortcut,
}: TooltipProps): React.ReactElement {
  if (!content) return children;
  return (
    <BaseTooltip.Root>
      <BaseTooltip.Trigger render={children} />
      <BaseTooltip.Portal>
        <BaseTooltip.Positioner side={side} sideOffset={6} className="z-[60]">
          <BaseTooltip.Popup
            className={cn(
              "pp-popup flex items-center gap-2 rounded-sm bg-ink px-2 py-1 text-caption text-fg-on-ink",
              "[box-shadow:0_4px_12px_-2px_var(--pp-shadow-edge)]",
            )}
          >
            {content}
            {shortcut && <kbd className="font-mono opacity-60">{shortcut}</kbd>}
          </BaseTooltip.Popup>
        </BaseTooltip.Positioner>
      </BaseTooltip.Portal>
    </BaseTooltip.Root>
  );
}

// ─── Menu ──────────────────────────────────────────────────────────────

export interface MenuItemSpec {
  key: string;
  label: React.ReactNode;
  icon?: React.ReactNode;
  onSelect?: () => void;
  danger?: boolean;
  disabled?: boolean;
  /** Render a separator before this item. */
  separatorBefore?: boolean;
}

export interface MenuProps {
  trigger: React.ReactElement;
  items: ReadonlyArray<MenuItemSpec>;
  align?: "start" | "center" | "end";
  side?: "top" | "bottom";
}

function MenuItems({
  items,
}: {
  items: ReadonlyArray<MenuItemSpec>;
}): React.ReactElement {
  return (
    <BaseMenu.Popup className="pp-popup min-w-[160px] p-1 outline-none">
      {items.map((item) => (
        <div key={item.key}>
          {item.separatorBefore && (
            <BaseMenu.Separator className="mx-1 my-1 h-px bg-hairline" />
          )}
          <BaseMenu.Item
            disabled={item.disabled}
            onClick={item.onSelect}
            className={cn(
              "flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-body outline-none select-none [&_svg]:size-4",
              item.danger
                ? "text-danger data-[highlighted]:bg-danger-soft"
                : "text-fg data-[highlighted]:bg-tint data-[highlighted]:text-fg-strong",
              "data-[disabled]:opacity-45",
            )}
          >
            {item.icon && (
              <span className="flex text-current opacity-80">{item.icon}</span>
            )}
            {item.label}
          </BaseMenu.Item>
        </div>
      ))}
    </BaseMenu.Popup>
  );
}

export function Menu({
  trigger,
  items,
  align = "end",
  side = "bottom",
}: MenuProps): React.ReactElement {
  return (
    <BaseMenu.Root>
      <BaseMenu.Trigger render={trigger} />
      <BaseMenu.Portal>
        <BaseMenu.Positioner
          side={side}
          align={align}
          sideOffset={4}
          className="z-50 outline-none"
        >
          <MenuItems items={items} />
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  );
}

export interface ContextMenuProps {
  children: React.ReactElement;
  items: ReadonlyArray<MenuItemSpec>;
}

/** Right-click menu anchored at the pointer. Shares item styling with `Menu`. */
export function ContextMenu({
  children,
  items,
}: ContextMenuProps): React.ReactElement {
  return (
    <BaseContextMenu.Root>
      <BaseContextMenu.Trigger render={children} />
      <BaseContextMenu.Portal>
        <BaseContextMenu.Positioner className="z-50 outline-none">
          <MenuItems items={items} />
        </BaseContextMenu.Positioner>
      </BaseContextMenu.Portal>
    </BaseContextMenu.Root>
  );
}

// ─── Popover ───────────────────────────────────────────────────────────

export interface PopoverProps {
  trigger: React.ReactElement;
  children: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  align?: "start" | "center" | "end";
  side?: "top" | "bottom" | "left" | "right";
  className?: string;
}

export function Popover({
  trigger,
  children,
  open,
  onOpenChange,
  align = "center",
  side = "bottom",
  className,
}: PopoverProps): React.ReactElement {
  return (
    <BasePopover.Root open={open} onOpenChange={(o) => onOpenChange?.(o)}>
      <BasePopover.Trigger render={trigger} />
      <BasePopover.Portal>
        <BasePopover.Positioner
          side={side}
          align={align}
          sideOffset={6}
          className="z-50"
        >
          <BasePopover.Popup
            className={cn("pp-popup p-3 outline-none", className)}
          >
            {children}
          </BasePopover.Popup>
        </BasePopover.Positioner>
      </BasePopover.Portal>
    </BasePopover.Root>
  );
}
