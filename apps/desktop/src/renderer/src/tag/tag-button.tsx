// SPDX-License-Identifier: GPL-3.0-only
// DESIGN.md §4: color bar left, label, hotkey chip right. Pulse for open start/stop (TAG-2).
import { Button, Kbd, cn } from '@ofa/ui';

export interface TagButtonProps {
  name: string;
  /** null = category without hotkey: no chip. */
  hotkey: string | null;
  color: string;
  mode: 'fixed' | 'startstop';
  open?: boolean;
  disabled?: boolean;
  onPress?: () => void;
}

export function TagButton({
  name,
  hotkey,
  color,
  mode,
  open = false,
  disabled = false,
  onPress,
}: TagButtonProps): React.JSX.Element {
  return (
    <Button
      type="button"
      variant="secondary"
      className={cn(
        'h-8 w-full justify-between border-l-(length:--bar-width) px-2',
        open && 'tag-button-pulse',
      )}
      style={{ borderLeftColor: color }}
      disabled={disabled}
      data-category-mode={mode}
      data-hotkey={hotkey ?? undefined}
      data-open={open || undefined}
      aria-label={hotkey === null ? name : `${name} [${hotkey}]`}
      aria-pressed={open || undefined}
      onClick={onPress}
    >
      <span className="truncate text-left">{name}</span>
      {hotkey !== null && <Kbd>{hotkey}</Kbd>}
    </Button>
  );
}
