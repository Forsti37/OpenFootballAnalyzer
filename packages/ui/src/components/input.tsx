// SPDX-License-Identifier: GPL-3.0-only
import type { ComponentPropsWithRef } from 'react';
import { cn } from '../lib/cn';

export type InputProps = ComponentPropsWithRef<'input'>;

/** Single-line text field; 32px high like buttons (touch on convertibles). */
export function Input({ className, type = 'text', ...props }: InputProps): React.JSX.Element {
  return (
    <input
      type={type}
      className={cn(
        'h-8 w-full min-w-0 rounded-sm border border-border bg-surface-2 px-2 text-sm text-fg',
        'placeholder:text-fg-faint disabled:text-fg-faint',
        'aria-[invalid=true]:border-rating-bad',
        className,
      )}
      {...props}
    />
  );
}
