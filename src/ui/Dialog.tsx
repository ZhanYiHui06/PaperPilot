import { useEffect, useState } from 'react';
import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import { AlertDialog } from '@base-ui/react/alert-dialog';
import { X } from 'lucide-react';
import { Button } from './Button';
import { cn } from './cn';

const WIDTH = { sm: 'w-[420px]', md: 'w-[560px]', lg: 'w-[720px]', xl: 'w-[880px]' } as const;

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  /** One line under the title explaining what the dialog is for. */
  description?: React.ReactNode;
  /** Usually <Button>s, right-aligned in the footer. */
  footer?: React.ReactNode;
  size?: keyof typeof WIDTH;
  /** Prevent closing by clicking the backdrop (forms with unsaved input). */
  dismissible?: boolean;
  className?: string;
  bodyClassName?: string;
  children?: React.ReactNode;
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  footer,
  size = 'md',
  dismissible = true,
  className,
  bodyClassName,
  children,
}: DialogProps): React.ReactElement {
  return (
    <BaseDialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      disablePointerDismissal={!dismissible}
    >
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="pp-backdrop fixed inset-0 z-50" />
        <BaseDialog.Popup
          className={cn(
            'pp-dialog fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100vh-80px)] max-w-[calc(100vw-48px)] -translate-x-1/2 -translate-y-1/2 flex-col outline-none',
            WIDTH[size],
            className,
          )}
        >
          <div className="flex shrink-0 items-start justify-between gap-4 border-b border-hairline px-5 pt-4 pb-3.5">
            <div className="min-w-0">
              <BaseDialog.Title className="m-0 text-title font-semibold text-fg-strong">{title}</BaseDialog.Title>
              {description && (
                <BaseDialog.Description className="m-0 mt-0.5 text-body text-fg-muted">
                  {description}
                </BaseDialog.Description>
              )}
            </div>
            <BaseDialog.Close render={<Button variant="ghost" size="sm" icon={<X />} aria-label="关闭" className="-mr-1.5" />} />
          </div>
          <div className={cn('min-h-0 flex-1 overflow-y-auto px-5 py-4', bodyClassName)}>{children}</div>
          {footer && (
            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-hairline bg-elevated px-5 py-3 rounded-b-lg">
              {footer}
            </div>
          )}
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}

// ─── Confirm ───────────────────────────────────────────────────────────
// Imperative confirm(), mounted once via <ConfirmHost/>. Resolves true when
// confirmed. If onConfirm is given it runs first (with a loading button) and
// the dialog stays open if it throws.

export interface ConfirmOptions {
  title: React.ReactNode;
  description?: React.ReactNode;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
  onConfirm?: () => Promise<void> | void;
}

type Pending = ConfirmOptions & { resolve: (ok: boolean) => void };
let push: ((p: Pending) => void) | null = null;

export function confirm(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    if (!push) {
      resolve(window.confirm(String(options.title)));
      return;
    }
    push({ ...options, resolve });
  });
}

export function ConfirmHost(): React.ReactElement {
  const [current, setCurrent] = useState<Pending | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    push = (p) => {
      setCurrent(p);
      setOpen(true);
    };
    return () => {
      push = null;
    };
  }, []);

  const close = (ok: boolean): void => {
    current?.resolve(ok);
    setOpen(false);
  };

  const handleConfirm = async (): Promise<void> => {
    if (!current) return;
    if (current.onConfirm) {
      setBusy(true);
      try {
        await current.onConfirm();
      } catch {
        setBusy(false);
        return;
      }
      setBusy(false);
    }
    close(true);
  };

  return (
    <AlertDialog.Root open={open} onOpenChange={(next) => !next && !busy && close(false)}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="pp-backdrop fixed inset-0 z-[70]" />
        <AlertDialog.Popup className="pp-dialog fixed top-1/2 left-1/2 z-[70] w-[400px] max-w-[calc(100vw-48px)] -translate-x-1/2 -translate-y-1/2 p-5 outline-none">
          <AlertDialog.Title className="m-0 text-title font-semibold text-fg-strong">{current?.title}</AlertDialog.Title>
          {current?.description && (
            <AlertDialog.Description className="m-0 mt-1.5 text-body text-fg-muted">
              {current.description}
            </AlertDialog.Description>
          )}
          <div className="mt-5 flex justify-end gap-2">
            <Button disabled={busy} onClick={() => close(false)}>
              {current?.cancelText ?? '取消'}
            </Button>
            <Button
              variant={current?.danger ? 'danger' : 'primary'}
              loading={busy}
              onClick={() => void handleConfirm()}
              autoFocus
            >
              {current?.confirmText ?? '确定'}
            </Button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
