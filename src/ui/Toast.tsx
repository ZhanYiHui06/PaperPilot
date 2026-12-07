import { Toast as BaseToast } from '@base-ui/react/toast';
import { CheckCircle2, CircleAlert, Info, TriangleAlert, X } from 'lucide-react';
import { cn } from './cn';

type ToastType = 'success' | 'error' | 'warning' | 'info';

interface ToastInput {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** ms; 0 keeps it open. Errors default to 6s, others to 3.5s. */
  duration?: number;
}

const manager = BaseToast.createToastManager();

function show(type: ToastType, { title, description, duration }: ToastInput): string {
  return manager.add({
    type,
    title,
    description,
    timeout: duration ?? (type === 'error' ? 6000 : 3500),
    priority: type === 'error' ? 'high' : 'low',
  });
}

/** Global toast API — usable outside React (stores, async handlers). */
export const toast = {
  success: (input: ToastInput) => show('success', input),
  error: (input: ToastInput) => show('error', input),
  warning: (input: ToastInput) => show('warning', input),
  info: (input: ToastInput) => show('info', input),
  dismiss: (id?: string) => manager.close(id),
};

const ICON: Record<ToastType, React.ReactNode> = {
  success: <CheckCircle2 className="text-success" />,
  error: <CircleAlert className="text-danger" />,
  warning: <TriangleAlert className="text-warning" />,
  info: <Info className="text-info" />,
};

function ToastList(): React.ReactElement {
  const { toasts } = BaseToast.useToastManager();
  return (
    <>
      {toasts.map((t) => (
        <BaseToast.Root
          key={t.id}
          toast={t}
          className={cn(
            'pp-popup absolute right-0 bottom-0 flex w-[340px] items-start gap-2.5 rounded-md p-3 pr-2.5',
            // Stack: newer toasts sit in front, older ones peek out above.
            '[transform:translateY(calc(var(--toast-index)*-8px))_scale(calc(1-var(--toast-index)*0.04))]',
            'data-[starting-style]:[transform:translateY(12px)] data-[starting-style]:opacity-0',
            'data-[ending-style]:opacity-0 data-[limited]:opacity-0',
            '[z-index:calc(100-var(--toast-index))] transition-[transform,opacity] duration-200 ease-out',
          )}
        >
          <span className="mt-px flex shrink-0 [&_svg]:size-4">{ICON[(t.type as ToastType) ?? 'info']}</span>
          <div className="min-w-0 flex-1">
            <BaseToast.Title className="m-0 text-body font-medium text-fg-strong" />
            <BaseToast.Description className="m-0 mt-0.5 text-caption break-words text-fg-muted" />
          </div>
          <BaseToast.Close
            aria-label="关闭"
            className="flex rounded-xs p-0.5 text-fg-subtle hover:bg-tint hover:text-fg-strong [&_svg]:size-3.5"
          >
            <X />
          </BaseToast.Close>
        </BaseToast.Root>
      ))}
    </>
  );
}

export function ToastHost(): React.ReactElement {
  return (
    <BaseToast.Provider toastManager={manager} limit={3}>
      <BaseToast.Portal>
        <BaseToast.Viewport className="fixed right-5 bottom-5 z-[80] w-[340px] outline-none">
          <ToastList />
        </BaseToast.Viewport>
      </BaseToast.Portal>
    </BaseToast.Provider>
  );
}
