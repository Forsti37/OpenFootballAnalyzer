// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { isDialogOpen, isEditableHotkeyTarget, isOwnKeyOfPanel } from './hotkey-target';

describe('isEditableHotkeyTarget', () => {
  it('detects form fields and contenteditable', () => {
    expect(isEditableHotkeyTarget({ tagName: 'INPUT' })).toBe(true);
    expect(isEditableHotkeyTarget({ tagName: 'TEXTAREA' })).toBe(true);
    expect(isEditableHotkeyTarget({ tagName: 'SELECT' })).toBe(true);
    expect(isEditableHotkeyTarget({ isContentEditable: true })).toBe(true);
    expect(isEditableHotkeyTarget({ tagName: 'DIV' })).toBe(false);
    expect(isEditableHotkeyTarget(null)).toBe(false);
  });

  it('walks up via closest for nested targets', () => {
    expect(
      isEditableHotkeyTarget({
        tagName: 'SPAN',
        closest: (selector) => (selector.includes('input') ? {} : null),
      }),
    ).toBe(true);
  });
});

describe('isOwnKeyOfPanel', () => {
  it('knows only the keys the open panel lists', () => {
    const root = { querySelector: () => ({ getAttribute: () => 'Enter G 1' }) };
    expect(isOwnKeyOfPanel(root, 'g')).toBe(true);
    expect(isOwnKeyOfPanel(root, 'Enter')).toBe(true);
    expect(isOwnKeyOfPanel(root, 'q')).toBe(false);
    expect(isOwnKeyOfPanel(root, ' ')).toBe(false);
    expect(isOwnKeyOfPanel({ querySelector: () => null }, 'g')).toBe(false);
  });
});

describe('isDialogOpen', () => {
  it('looks for role=dialog', () => {
    expect(isDialogOpen({ querySelector: () => ({}) })).toBe(true);
    expect(isDialogOpen({ querySelector: () => null })).toBe(false);
  });
});
