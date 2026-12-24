// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import {
  bindingFromKeyEvent,
  bindingFromMouseEvent,
  bindingFromWheelEvent,
  formatBindingLabel,
  normalizeBinding,
  parseBinding,
} from './binding';

const noMods = { ctrlKey: false, altKey: false, shiftKey: false, metaKey: false };

describe('parseBinding / normalizeBinding', () => {
  it.each([
    ['Space', 'Space'],
    ['k', 'K'],
    ['ctrl+left', 'Ctrl+Left'],
    ['Control+ArrowRight', 'Ctrl+Right'],
    ['Strg+←', 'Ctrl+Left'],
    ['shift+ctrl+z', 'Ctrl+Shift+Z'],
    ['Meta+Alt+Shift+Ctrl+F12', 'Ctrl+Alt+Shift+Meta+F12'],
    ['cmd+s', 'Meta+S'],
    ['f1', 'F1'],
    ['F24', 'F24'],
    ['Esc', 'Escape'],
    ['return', 'Enter'],
    ['Del', 'Delete'],
    ['pgdn', 'PageDown'],
    [',', ','],
    ['.', '.'],
    ['ö', 'Ö'],
    ['+', 'Plus'],
    ['Ctrl++', 'Ctrl+Plus'],
    ['Ctrl+Plus', 'Ctrl+Plus'],
    ['Shift+1', 'Shift+1'],
    ['mouse4', 'Mouse4'],
    ['Alt+Mouse5', 'Alt+Mouse5'],
    ['wheel', 'Wheel'],
    ['ctrl+wheel', 'Ctrl+Wheel'],
    ['  Ctrl + L  ', 'Ctrl+L'],
  ])('%j → %j', (input, expected) => {
    expect(normalizeBinding(input)).toBe(expected);
  });

  it.each([
    '',
    '   ',
    'Ctrl',
    'Ctrl+',
    'Ctrl+Shift',
    'Ctrl+Ctrl+A',
    'Hyper+A',
    'F25',
    'F0',
    'Mouse3',
    'NotAKey',
    'A+B',
    '+A',
  ])('rejects %j', (input) => {
    expect(parseBinding(input)).toBeNull();
  });

  it('is idempotent', () => {
    for (const input of ['Ctrl+Alt+Left', 'Shift+Wheel', 'Mouse4', 'Ctrl+Plus', ',']) {
      const once = normalizeBinding(input);
      expect(once).not.toBeNull();
      expect(normalizeBinding(once ?? '')).toBe(once);
    }
  });

  it('returns the structured form', () => {
    expect(parseBinding('Ctrl+Mouse4')).toEqual({
      kind: 'mouse',
      button: 4,
      ctrl: true,
      alt: false,
      shift: false,
      meta: false,
    });
  });
});

describe('formatBindingLabel', () => {
  it('shows arrows as symbols', () => {
    expect(formatBindingLabel('Ctrl+Left')).toBe('Ctrl+←');
    expect(formatBindingLabel('Ctrl+Plus')).toBe('Ctrl++');
  });

  it('uses localised token names', () => {
    expect(formatBindingLabel('Ctrl+Space', { Ctrl: 'Strg', Space: 'Leertaste' })).toBe(
      'Strg+Leertaste',
    );
  });

  it('passes unparsable input through', () => {
    expect(formatBindingLabel('???')).toBe('???');
  });
});

describe('bindingFromKeyEvent', () => {
  it('uses the layout-aware key for letters (QWERTZ Ctrl+Z is on physical KeyY)', () => {
    expect(bindingFromKeyEvent({ ...noMods, ctrlKey: true, key: 'z', code: 'KeyY' })).toBe(
      'Ctrl+Z',
    );
  });

  it('uses the physical digit with Shift, whatever the layout produces', () => {
    expect(bindingFromKeyEvent({ ...noMods, shiftKey: true, key: '!', code: 'Digit1' })).toBe(
      'Shift+1',
    );
    expect(bindingFromKeyEvent({ ...noMods, shiftKey: true, key: '§', code: 'Digit3' })).toBe(
      'Shift+3',
    );
  });

  it('maps DOM key names to canonical ones', () => {
    expect(bindingFromKeyEvent({ ...noMods, key: ' ', code: 'Space' })).toBe('Space');
    expect(
      bindingFromKeyEvent({ ...noMods, altKey: true, key: 'ArrowLeft', code: 'ArrowLeft' }),
    ).toBe('Alt+Left');
    expect(bindingFromKeyEvent({ ...noMods, key: ',', code: 'Comma' })).toBe(',');
    expect(bindingFromKeyEvent({ ...noMods, key: 'F11', code: 'F11' })).toBe('F11');
    expect(
      bindingFromKeyEvent({ ...noMods, ctrlKey: true, key: 'Backspace', code: 'Backspace' }),
    ).toBe('Ctrl+Backspace');
  });

  it('ignores lone modifiers and dead keys', () => {
    expect(
      bindingFromKeyEvent({ ...noMods, ctrlKey: true, key: 'Control', code: 'ControlLeft' }),
    ).toBeNull();
    expect(bindingFromKeyEvent({ ...noMods, key: 'Shift', code: 'ShiftLeft' })).toBeNull();
    expect(bindingFromKeyEvent({ ...noMods, key: 'Dead', code: 'Equal' })).toBeNull();
    expect(bindingFromKeyEvent({ ...noMods, key: 'Unidentified', code: '' })).toBeNull();
  });
});

describe('mouse and wheel events', () => {
  it('maps the side buttons and ignores the others', () => {
    expect(bindingFromMouseEvent({ ...noMods, button: 3 })).toBe('Mouse4');
    expect(bindingFromMouseEvent({ ...noMods, button: 4, shiftKey: true })).toBe('Shift+Mouse5');
    expect(bindingFromMouseEvent({ ...noMods, button: 0 })).toBeNull();
    expect(bindingFromMouseEvent({ ...noMods, button: 2 })).toBeNull();
  });

  it('maps the wheel with modifiers', () => {
    expect(bindingFromWheelEvent(noMods)).toBe('Wheel');
    expect(bindingFromWheelEvent({ ...noMods, ctrlKey: true })).toBe('Ctrl+Wheel');
  });
});
