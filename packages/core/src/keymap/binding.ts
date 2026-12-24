// SPDX-License-Identifier: GPL-3.0-only
// Input bindings (KEY-1/2): one canonical string per binding, e.g. "Ctrl+Left", "Shift+1",
// "Mouse4", "Ctrl+Wheel". The string is what we persist and compare; the structured form is
// only used while parsing and formatting.

export interface Modifiers {
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
}

export type Binding =
  | (Modifiers & { kind: 'key'; key: string })
  /** Side buttons: DOM `button` 3 = "Mouse4" (back), 4 = "Mouse5" (forward). */
  | (Modifiers & { kind: 'mouse'; button: 4 | 5 })
  /** Wheel in either direction; the handler reads the direction from the event. */
  | (Modifiers & { kind: 'wheel' });

const MODIFIER_ORDER = ['ctrl', 'alt', 'shift', 'meta'] as const;
type ModifierName = (typeof MODIFIER_ORDER)[number];

const MODIFIER_CANONICAL: Record<ModifierName, string> = {
  ctrl: 'Ctrl',
  alt: 'Alt',
  shift: 'Shift',
  meta: 'Meta',
};

const MODIFIER_ALIASES: Record<string, ModifierName> = {
  ctrl: 'ctrl',
  control: 'ctrl',
  strg: 'ctrl',
  alt: 'alt',
  option: 'alt',
  shift: 'shift',
  meta: 'meta',
  cmd: 'meta',
  command: 'meta',
  win: 'meta',
  super: 'meta',
};

/** Named (non-character) keys in their canonical spelling. */
export const NAMED_KEYS = [
  'Space',
  'Enter',
  'Escape',
  'Tab',
  'Backspace',
  'Delete',
  'Insert',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'Left',
  'Right',
  'Up',
  'Down',
  'Plus',
] as const;

const NAMED_KEY_LOOKUP = new Map<string, string>(
  NAMED_KEYS.map((name) => [name.toLowerCase(), name]),
);

// Accepted spellings, including DOM `KeyboardEvent.key` values, so both hand-written defaults
// and captured events land on the same canonical names.
const KEY_ALIASES: Record<string, string> = {
  ' ': 'Space',
  spacebar: 'Space',
  return: 'Enter',
  esc: 'Escape',
  del: 'Delete',
  ins: 'Insert',
  pgup: 'PageUp',
  pgdn: 'PageDown',
  arrowleft: 'Left',
  arrowright: 'Right',
  arrowup: 'Up',
  arrowdown: 'Down',
  '←': 'Left',
  '→': 'Right',
  '↑': 'Up',
  '↓': 'Down',
  '+': 'Plus',
};

const FUNCTION_KEY = /^f([1-9]|1\d|2[0-4])$/i;

/** Canonical key name, or null if `raw` is not a bindable key. */
function canonicalKey(raw: string): string | null {
  if (raw === '') return null;
  const lower = raw.toLowerCase();
  const alias = KEY_ALIASES[lower] ?? KEY_ALIASES[raw];
  if (alias) return alias;
  const named = NAMED_KEY_LOOKUP.get(lower);
  if (named) return named;
  if (FUNCTION_KEY.test(raw)) return raw.toUpperCase();
  // Any single printable character (letters, digits, punctuation, umlauts). Upper-case so that
  // "k" and "K" are the same binding; Shift is expressed as a modifier, not by the case.
  if (raw.length === 1 && raw.trim() !== '') return raw.toUpperCase();
  return null;
}

const NO_MODIFIERS: Modifiers = { ctrl: false, alt: false, shift: false, meta: false };

/** Parses a binding string (case-insensitive, aliases allowed). Returns null if invalid. */
export function parseBinding(input: string): Binding | null {
  const text = input.trim();
  if (text === '') return null;
  // "+" is the separator, so a trailing "++" (or a lone "+") means the plus key itself.
  let tokens = text.split('+').map((token) => token.trim());
  if (text === '+') tokens = ['+'];
  else if (text.endsWith('++')) tokens = [...tokens.slice(0, -2), '+'];
  if (tokens.some((token) => token === '')) return null;

  const mods: Modifiers = { ...NO_MODIFIERS };
  for (const token of tokens.slice(0, -1)) {
    const modifier = MODIFIER_ALIASES[token.toLowerCase()];
    if (!modifier || mods[modifier]) return null;
    mods[modifier] = true;
  }

  const last = tokens[tokens.length - 1] ?? '';
  const lastLower = last.toLowerCase();
  if (lastLower === 'mouse4') return { kind: 'mouse', button: 4, ...mods };
  if (lastLower === 'mouse5') return { kind: 'mouse', button: 5, ...mods };
  if (lastLower === 'wheel') return { kind: 'wheel', ...mods };
  if (MODIFIER_ALIASES[lastLower]) return null; // modifier alone is not a binding
  const key = canonicalKey(last);
  return key === null ? null : { kind: 'key', key, ...mods };
}

function triggerName(binding: Binding): string {
  switch (binding.kind) {
    case 'key':
      return binding.key;
    case 'mouse':
      return `Mouse${binding.button}`;
    case 'wheel':
      return 'Wheel';
  }
}

/** Canonical string: modifiers in fixed order Ctrl, Alt, Shift, Meta, then the trigger. */
export function formatBinding(binding: Binding): string {
  const parts = MODIFIER_ORDER.filter((name) => binding[name]).map(
    (name) => MODIFIER_CANONICAL[name],
  );
  parts.push(triggerName(binding));
  return parts.join('+');
}

/** Canonical form of a binding string, or null if it cannot be parsed. */
export function normalizeBinding(input: string): string | null {
  const parsed = parseBinding(input);
  return parsed ? formatBinding(parsed) : null;
}

/** Display names that differ from the canonical token (e.g. "Strg" for Ctrl in German). */
export type BindingLabels = Partial<Record<string, string>>;

const ARROWS: Record<string, string> = { Left: '←', Right: '→', Up: '↑', Down: '↓', Plus: '+' };

/**
 * Human-readable label, e.g. "Strg+←". `labels` maps canonical tokens ("Ctrl", "Space",
 * "Wheel", …) to localised names; arrows are always shown as symbols.
 */
export function formatBindingLabel(binding: string, labels: BindingLabels = {}): string {
  const parsed = parseBinding(binding);
  if (!parsed) return binding;
  const tokens = formatBinding(parsed).split('+');
  // A canonical string never contains a literal "+" key (it is "Plus"), so split is safe.
  return tokens.map((token) => labels[token] ?? ARROWS[token] ?? token).join('+');
}

// ---------------------------------------------------------------------------------------------
// DOM event → binding. Structural types keep core free of DOM typings.

export interface ModifierState {
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

export interface KeyEventLike extends ModifierState {
  /** `KeyboardEvent.key` – layout-aware (QWERTZ "Z" stays "Z"). */
  key: string;
  /** `KeyboardEvent.code` – physical key; used for digits so Shift+1 is not "!". */
  code: string;
}

export interface MouseEventLike extends ModifierState {
  button: number;
}

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'AltGraph', 'Meta', 'OS']);

function modifiersOf(event: ModifierState): Modifiers {
  return {
    ctrl: event.ctrlKey,
    alt: event.altKey,
    shift: event.shiftKey,
    meta: event.metaKey,
  };
}

/** Canonical binding for a keydown, or null for lone modifiers, dead keys and unknown keys. */
export function bindingFromKeyEvent(event: KeyEventLike): string | null {
  if (MODIFIER_KEYS.has(event.key) || event.key === 'Dead' || event.key === 'Unidentified') {
    return null;
  }
  // Digits by physical key: with Shift the produced character differs per layout ("!" on
  // QWERTZ/QWERTY, "1" on AZERTY), but "Shift+1" should mean the same everywhere.
  const digit = /^Digit(\d)$/.exec(event.code);
  const key = digit?.[1] ?? canonicalKey(event.key);
  return key === null ? null : formatBinding({ kind: 'key', key, ...modifiersOf(event) });
}

/** Canonical binding for the side mouse buttons; other buttons are not bindable. */
export function bindingFromMouseEvent(event: MouseEventLike): string | null {
  if (event.button === 3) return formatBinding({ kind: 'mouse', button: 4, ...modifiersOf(event) });
  if (event.button === 4) return formatBinding({ kind: 'mouse', button: 5, ...modifiersOf(event) });
  return null;
}

export function bindingFromWheelEvent(event: ModifierState): string {
  return formatBinding({ kind: 'wheel', ...modifiersOf(event) });
}
