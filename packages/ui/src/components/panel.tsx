// SPDX-License-Identifier: GPL-3.0-only
import type { ComponentPropsWithRef, ReactNode } from 'react';
import { cn } from '../lib/cn';

export type PanelProps = Omit<ComponentPropsWithRef<'section'>, 'title'> & {
  /** Short panel heading; rendered in a compact header bar. */
  title?: ReactNode;
  /** Controls aligned to the right of the header (buttons, filters). */
  actions?: ReactNode;
};

export function Panel({
  title,
  actions,
  className,
  children,
  ...props
}: PanelProps): React.JSX.Element {
  const hasHeader = title !== undefined || actions !== undefined;
  return (
    <section
      className={cn(
        'flex min-h-0 flex-col overflow-hidden rounded-md border border-border bg-surface-1',
        className,
      )}
      {...props}
    >
      {hasHeader && (
        <header className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-border px-3">
          <h2 className="truncate text-xs font-medium text-fg-muted">{title}</h2>
          {actions && <div className="flex items-center gap-1">{actions}</div>}
        </header>
      )}
      <div className="min-h-0 flex-1 overflow-auto">{children}</div>
    </section>
  );
}
