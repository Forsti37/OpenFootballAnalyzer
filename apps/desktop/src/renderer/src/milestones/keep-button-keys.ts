// SPDX-License-Identifier: GPL-3.0-only
import type { KeyboardEvent } from 'react';

/** Enter and Space press the focused button instead of the global hotkeys (play, close tag). */
export function keepButtonKeys(event: KeyboardEvent): void {
  if (!(event.target instanceof HTMLButtonElement)) return;
  if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
}
