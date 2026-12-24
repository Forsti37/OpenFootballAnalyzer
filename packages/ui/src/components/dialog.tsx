// SPDX-License-Identifier: GPL-3.0-only
// Compound component around Radix Dialog (focus trap, Esc, aria wiring come from Radix).
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ComponentPropsWithRef, ReactNode } from 'react';
import { cn } from '../lib/cn';

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

// Omit the HTML `title` attribute so our rich `title` (ReactNode) is not narrowed to string.
export type DialogContentProps = Omit<
  ComponentPropsWithRef<typeof DialogPrimitive.Content>,
  'title'
> & {
  title: ReactNode;
  description?: ReactNode;
  /** Accessible label of the close button (localised by the caller). */
  closeLabel: string;
  footer?: ReactNode;
  /** Width: md = 480 px (default), lg = 720 px, xl = side by side; capped to the viewport. */
  size?: 'md' | 'lg' | 'xl';
};

export function DialogContent({
  title,
  description,
  closeLabel,
  footer,
  size = 'md',
  className,
  children,
  ...props
}: DialogContentProps): React.JSX.Element {
  return (
    <DialogPrimitive.Portal>
      {/* z-50: above sticky table headers (z-10) and panel chrome. */}
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-bg/70" />
      <DialogPrimitive.Content
        className={cn(
          'fixed top-1/2 left-1/2 z-50 flex max-h-(--layout-dialog-max-h) -translate-x-1/2 -translate-y-1/2 flex-col',
          { md: 'w-dialog-md', lg: 'w-dialog-lg', xl: 'w-dialog-xl' }[size],
          'rounded-md border border-border bg-surface-1 shadow-overlay focus-visible:outline-none',
          className,
        )}
        {...(description === undefined ? { 'aria-describedby': undefined } : {})}
        {...props}
      >
        <header className="flex items-start justify-between gap-4 border-b border-border px-4 py-3">
          <div className="flex flex-col gap-1">
            <DialogPrimitive.Title className="text-md font-semibold">{title}</DialogPrimitive.Title>
            {description !== undefined && (
              <DialogPrimitive.Description className="text-sm text-fg-muted">
                {description}
              </DialogPrimitive.Description>
            )}
          </div>
          <DialogPrimitive.Close
            aria-label={closeLabel}
            className="-mr-2 inline-flex size-8 items-center justify-center rounded-sm text-fg-muted hover:bg-surface-3 hover:text-fg"
          >
            <X className="size-4" aria-hidden />
          </DialogPrimitive.Close>
        </header>
        <div className="min-h-0 overflow-auto px-4 py-4">{children}</div>
        {footer && (
          <footer className="flex justify-end gap-2 border-t border-border px-4 py-3">
            {footer}
          </footer>
        )}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
