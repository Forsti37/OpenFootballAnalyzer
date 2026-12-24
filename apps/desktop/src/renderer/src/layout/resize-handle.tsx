// SPDX-License-Identifier: GPL-3.0-only
// Thin separator between resizable panels; hit target stays usable on touch (≥32px via padding).
import { Separator } from 'react-resizable-panels';
import { cn } from '@ofa/ui';

export interface ResizeHandleProps {
  /** Matches the parent Group orientation (horizontal = side-by-side panels). */
  orientation: 'horizontal' | 'vertical';
}

export function ResizeHandle({ orientation }: ResizeHandleProps): React.JSX.Element {
  return (
    <Separator
      className={cn(
        'shrink-0 bg-border outline-none transition-colors duration-[var(--duration-fast)] ease-out hover:bg-accent',
        orientation === 'horizontal' ? 'w-1 cursor-col-resize' : 'h-1 cursor-row-resize',
      )}
    />
  );
}
