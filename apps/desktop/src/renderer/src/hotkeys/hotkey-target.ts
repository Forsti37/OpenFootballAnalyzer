// SPDX-License-Identifier: GPL-3.0-only
// Pure helpers for useHotkeys so the ignore rules are unit-tested without a DOM.

export interface HotkeyTargetLike {
  readonly tagName?: string;
  readonly isContentEditable?: boolean;
  readonly closest?: (selector: string) => unknown;
}

const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

/** True when the event target is a field where typing should not fire scoped hotkeys. */
export function isEditableHotkeyTarget(target: HotkeyTargetLike | null | undefined): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName?.toUpperCase();
  if (tag && EDITABLE_TAGS.has(tag)) return true;
  // Nested controls (e.g. content inside a custom widget) still count as editable.
  if (typeof target.closest === 'function') {
    return target.closest('input, textarea, select, [contenteditable="true"]') != null;
  }
  return false;
}

/** Marks a dialog with unsaved work and its own undo: app-wide undo and focus mode stay off. */
export const KEEPS_WORK_ATTRIBUTE = 'data-keeps-work';

export function isWorkDialogOpen(root: { querySelector: (selector: string) => unknown }): boolean {
  return root.querySelector(`[${KEEPS_WORK_ATTRIBUTE}]`) != null;
}

/**
 * Marks a panel that does not block the app: the keys it lists (space-separated) are its own,
 * every other hotkey keeps working while it is open.
 */
export const OWN_KEYS_ATTRIBUTE = 'data-own-keys';

export function isOwnKeyOfPanel(
  root: {
    querySelector: (selector: string) => {
      getAttribute: (name: string) => string | null;
    } | null;
  },
  key: string,
): boolean {
  const keys = root.querySelector(`[${OWN_KEYS_ATTRIBUTE}]`)?.getAttribute(OWN_KEYS_ATTRIBUTE);
  return keys?.toLowerCase().split(' ').includes(key.toLowerCase()) ?? false;
}

/** True when a modal dialog is open (Radix sets role="dialog"). */
export function isDialogOpen(root: { querySelector: (selector: string) => unknown }): boolean {
  return root.querySelector(`[role="dialog"]:not([${OWN_KEYS_ATTRIBUTE}])`) != null;
}
