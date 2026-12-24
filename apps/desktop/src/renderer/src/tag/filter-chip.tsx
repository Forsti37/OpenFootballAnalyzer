// SPDX-License-Identifier: GPL-3.0-only
// Toggle chip for TAG-8 filter groups (≥ 32 px, optional category colour bar).
import { cn } from '@ofa/ui';

export function FilterChip({
  pressed,
  onToggle,
  color,
  children,
  testId,
}: {
  pressed: boolean;
  onToggle: () => void;
  color?: string;
  children: React.ReactNode;
  testId?: string;
}): React.JSX.Element {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onToggle}
      data-testid={testId}
      className={cn(
        'inline-flex h-8 items-center gap-1 rounded-sm border px-2 text-xs transition-colors duration-[var(--duration-fast)]',
        color ? 'border-l-(length:--bar-width)' : '',
        pressed
          ? 'border-accent bg-surface-3 text-fg'
          : 'border-border bg-surface-2 text-fg-muted hover:text-fg',
      )}
      style={color ? { borderLeftColor: color } : undefined}
    >
      {children}
    </button>
  );
}
