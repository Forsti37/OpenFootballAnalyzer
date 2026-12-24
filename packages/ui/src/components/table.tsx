// SPDX-License-Identifier: GPL-3.0-only
// Dense data table primitives (12px). Long lists get TanStack Virtual on top (M2, TAG-7).
import type { ComponentPropsWithRef } from 'react';
import { cn } from '../lib/cn';

export function Table({ className, ...props }: ComponentPropsWithRef<'table'>): React.JSX.Element {
  return <table className={cn('w-full border-collapse text-xs', className)} {...props} />;
}

export function TableHeader({
  className,
  ...props
}: ComponentPropsWithRef<'thead'>): React.JSX.Element {
  return <thead className={cn('sticky top-0 z-10 bg-surface-1', className)} {...props} />;
}

export function TableBody(props: ComponentPropsWithRef<'tbody'>): React.JSX.Element {
  return <tbody {...props} />;
}

export function TableRow({ className, ...props }: ComponentPropsWithRef<'tr'>): React.JSX.Element {
  return (
    <tr
      className={cn(
        'h-8 border-b border-border hover:bg-surface-3 data-[selected=true]:bg-surface-3',
        className,
      )}
      {...props}
    />
  );
}

export function TableHead({ className, ...props }: ComponentPropsWithRef<'th'>): React.JSX.Element {
  return (
    <th
      className={cn('h-8 px-3 text-left align-middle font-medium text-fg-muted', className)}
      {...props}
    />
  );
}

export function TableCell({ className, ...props }: ComponentPropsWithRef<'td'>): React.JSX.Element {
  return <td className={cn('px-3 align-middle', className)} {...props} />;
}
