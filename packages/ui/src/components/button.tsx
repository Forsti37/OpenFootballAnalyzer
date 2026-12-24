// SPDX-License-Identifier: GPL-3.0-only
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentPropsWithRef } from 'react';
import { cn } from '../lib/cn';

const buttonVariants = cva(
  [
    'inline-flex shrink-0 items-center justify-center gap-2 rounded-sm font-medium whitespace-nowrap select-none',
    'transition-colors duration-[var(--duration-fast)] ease-out',
    'disabled:pointer-events-none disabled:text-fg-faint',
    '[&_svg]:size-4 [&_svg]:shrink-0',
  ],
  {
    variants: {
      variant: {
        primary: 'bg-accent text-accent-contrast hover:brightness-110 disabled:bg-surface-2',
        secondary:
          'border border-border bg-surface-2 text-fg hover:bg-surface-3 disabled:bg-surface-2',
        ghost: 'text-fg-muted hover:bg-surface-3 hover:text-fg',
      },
      size: {
        // ≥ 32px everywhere (touch on convertibles), 44px for presentation mode.
        sm: 'h-8 px-2 text-xs',
        md: 'h-8 px-3 text-sm',
        lg: 'h-11 px-4 text-md',
        icon: 'size-8',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
);

export type ButtonProps = ComponentPropsWithRef<'button'> &
  VariantProps<typeof buttonVariants> & {
    /** Render the child element (e.g. a link) with button styling instead of a <button>. */
    asChild?: boolean;
  };

export function Button({
  className,
  variant,
  size,
  asChild = false,
  type,
  ...props
}: ButtonProps): React.JSX.Element {
  const Component = asChild ? Slot : 'button';
  return (
    <Component
      className={cn(buttonVariants({ variant, size }), className)}
      // Never submit forms by accident; callers opt in with type="submit".
      type={asChild ? type : (type ?? 'button')}
      {...props}
    />
  );
}
