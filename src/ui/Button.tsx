import { forwardRef } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';
import { cn } from './cn';

const buttonVariants = cva(
  [
    'pp-btn relative inline-flex shrink-0 items-center justify-center whitespace-nowrap',
    'border font-medium select-none',
    'disabled:cursor-not-allowed disabled:opacity-45',
    '[&_svg]:shrink-0',
  ],
  {
    variants: {
      variant: {
        primary: 'pp-btn-primary',
        secondary: 'pp-btn-secondary',
        danger: 'pp-btn-danger',
        ghost:
          'border-transparent bg-transparent text-fg hover:bg-tint hover:text-fg-strong active:bg-fill data-[popup-open]:bg-tint',
        'ghost-danger':
          'border-transparent bg-transparent text-danger hover:bg-danger-soft active:bg-danger-soft',
      },
      size: {
        sm: 'h-[26px] gap-1 rounded-sm px-2 text-caption [&_svg]:size-3.5',
        md: 'h-8 gap-1.5 rounded-sm px-3 text-body [&_svg]:size-4',
        lg: 'h-9 gap-2 rounded-sm px-4 text-body-lg [&_svg]:size-4',
      },
      iconOnly: { true: 'px-0', false: '' },
    },
    compoundVariants: [
      { iconOnly: true, size: 'sm', class: 'w-[26px]' },
      { iconOnly: true, size: 'md', class: 'w-8' },
      { iconOnly: true, size: 'lg', class: 'w-9' },
    ],
    defaultVariants: { variant: 'secondary', size: 'md', iconOnly: false },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  /** Leading icon element (e.g. <Plus />). */
  icon?: React.ReactNode;
  /** Trailing element, e.g. a chevron or a kbd hint. */
  trailing?: React.ReactNode;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant, size, iconOnly, icon, trailing, loading, disabled, children, type = 'button', ...props },
  ref,
) {
  const isIconOnly = iconOnly ?? (!children && !!icon);
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(buttonVariants({ variant, size, iconOnly: isIconOnly }), className)}
      {...props}
    >
      {loading ? <Loader2 className="animate-spin" aria-hidden /> : icon}
      {children}
      {trailing}
    </button>
  );
});

export { buttonVariants };
