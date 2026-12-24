// SPDX-License-Identifier: GPL-3.0-only
import type { ComponentPropsWithRef } from 'react';
import { cn } from '../lib/cn';

/** Hotkey chip (DESIGN.md §4): mono 11px on --surface-3. */
export function Kbd({ className, ...props }: ComponentPropsWithRef<'kbd'>): React.JSX.Element {
  return (
    <kbd
      className={cn(
        'inline-flex h-5 min-w-5 items-center justify-center rounded-sm border border-border bg-surface-3 px-1',
        'font-mono text-2xs text-fg-muted',
        className,
      )}
      {...props}
    />
  );
}
