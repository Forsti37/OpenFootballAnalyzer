// SPDX-License-Identifier: GPL-3.0-only
// User keymap = registry defaults + overrides. Only overrides are stored and exported, so
// improved defaults in a later version reach everyone who did not change that action.
import {
  KEYMAP_ACTIONS,
  MAX_BINDINGS_PER_ACTION,
  type ActionDefinition,
  type KeymapScope,
} from './actions';
import { normalizeBinding } from './binding';

/** Action id → its complete binding list (replaces the defaults; `[]` = unbound). */
export type KeymapOverrides = Readonly<Record<string, readonly string[]>>;

export interface ResolvedAction {
  readonly action: ActionDefinition;
  readonly bindings: readonly string[];
  readonly overridden: boolean;
}

type Registry = readonly ActionDefinition[];

/** Normalises, drops invalid strings and duplicates, keeps the user's order. */
export function normalizeBindingList(bindings: readonly string[]): string[] {
  const result: string[] = [];
  for (const binding of bindings) {
    const canonical = normalizeBinding(binding);
    if (canonical !== null && !result.includes(canonical)) result.push(canonical);
  }
  return result.slice(0, MAX_BINDINGS_PER_ACTION);
}

function sameBindingSet(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((binding) => b.includes(binding));
}

function findAction(actions: Registry, id: string): ActionDefinition | undefined {
  return actions.find((definition) => definition.id === id);
}

export function resolveKeymap(
  overrides: KeymapOverrides,
  actions: Registry = KEYMAP_ACTIONS,
): ResolvedAction[] {
  return actions.map((action) => {
    const override = Object.hasOwn(overrides, action.id) ? overrides[action.id] : undefined;
    return override === undefined
      ? { action, bindings: action.defaults, overridden: false }
      : { action, bindings: override, overridden: true };
  });
}

export interface SanitizeResult {
  overrides: KeymapOverrides;
  /** Entries or bindings that were thrown away (unknown action, unparsable binding). */
  dropped: number;
}

/**
 * Turns untrusted data (database row, imported file) into canonical overrides: unknown
 * actions and invalid bindings are dropped, entries equal to the defaults are removed.
 */
export function sanitizeOverrides(
  raw: unknown,
  actions: Registry = KEYMAP_ACTIONS,
): SanitizeResult {
  const overrides: Record<string, readonly string[]> = {};
  let dropped = 0;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { overrides, dropped: raw === undefined || raw === null ? 0 : 1 };
  }
  for (const [id, value] of Object.entries(raw)) {
    const action = findAction(actions, id);
    if (!action || !Array.isArray(value)) {
      dropped += 1;
      continue;
    }
    const strings = value.filter((item): item is string => typeof item === 'string');
    const bindings = normalizeBindingList(strings);
    dropped += value.length - bindings.length;
    if (!sameBindingSet(bindings, action.defaults)) overrides[id] = bindings;
  }
  return { overrides, dropped };
}

/** Sets the full binding list of one action; an override equal to the defaults is removed. */
export function setActionBindings(
  overrides: KeymapOverrides,
  actionId: string,
  bindings: readonly string[],
  actions: Registry = KEYMAP_ACTIONS,
): KeymapOverrides {
  const action = findAction(actions, actionId);
  if (!action) return overrides;
  const normalized = normalizeBindingList(bindings);
  const rest = Object.fromEntries(Object.entries(overrides).filter(([id]) => id !== actionId));
  return sameBindingSet(normalized, action.defaults) ? rest : { ...rest, [actionId]: normalized };
}

/** Back to defaults for the given actions, or for all when `actionIds` is omitted. */
export function resetActions(
  overrides: KeymapOverrides,
  actionIds?: readonly string[],
): KeymapOverrides {
  if (actionIds === undefined) return {};
  return Object.fromEntries(Object.entries(overrides).filter(([id]) => !actionIds.includes(id)));
}

/** The align view uses the player keys too. */
const isAlignPair = (a: KeymapScope, b: KeymapScope): boolean => a === 'align' && b === 'player';

/** Two scopes can be active at the same time; `global` is active everywhere. */
export function scopesOverlap(a: KeymapScope, b: KeymapScope): boolean {
  return a === b || a === 'global' || b === 'global' || isAlignPair(a, b) || isAlignPair(b, a);
}

/** Other actions that already use `binding` in an overlapping scope. */
export function conflictingActions(
  resolved: readonly ResolvedAction[],
  actionId: string,
  binding: string,
): ActionDefinition[] {
  const canonical = normalizeBinding(binding);
  const self = resolved.find((entry) => entry.action.id === actionId);
  if (canonical === null || !self) return [];
  return resolved
    .filter(
      (entry) =>
        entry.action.id !== actionId &&
        scopesOverlap(entry.action.scope, self.action.scope) &&
        entry.bindings.includes(canonical),
    )
    .map((entry) => entry.action);
}

export interface KeymapConflict {
  readonly binding: string;
  readonly actionIds: readonly string[];
}

/** Every binding used by two or more actions whose scopes overlap. */
export function findConflicts(resolved: readonly ResolvedAction[]): KeymapConflict[] {
  const byBinding = new Map<string, ResolvedAction[]>();
  for (const entry of resolved) {
    for (const binding of entry.bindings) {
      byBinding.set(binding, [...(byBinding.get(binding) ?? []), entry]);
    }
  }
  const conflicts: KeymapConflict[] = [];
  for (const [binding, entries] of byBinding) {
    const involved = entries.filter((entry) =>
      entries.some(
        (other) => other !== entry && scopesOverlap(entry.action.scope, other.action.scope),
      ),
    );
    if (involved.length > 0) {
      conflicts.push({ binding, actionIds: involved.map((entry) => entry.action.id) });
    }
  }
  return conflicts;
}

/**
 * Adds `binding` to an action. With `takeOver`, it is first removed from every conflicting
 * action, so the result is conflict-free for this binding.
 */
export function assignBinding(
  overrides: KeymapOverrides,
  actionId: string,
  binding: string,
  options: { takeOver: boolean },
  actions: Registry = KEYMAP_ACTIONS,
): KeymapOverrides {
  const canonical = normalizeBinding(binding);
  if (canonical === null) return overrides;
  let next = overrides;
  if (options.takeOver) {
    const resolved = resolveKeymap(next, actions);
    for (const other of conflictingActions(resolved, actionId, canonical)) {
      const current = resolved.find((entry) => entry.action.id === other.id)?.bindings ?? [];
      next = setActionBindings(
        next,
        other.id,
        current.filter((item) => item !== canonical),
        actions,
      );
    }
  }
  const own = resolveKeymap(next, actions).find((entry) => entry.action.id === actionId);
  if (!own || own.bindings.includes(canonical)) return next;
  return setActionBindings(next, actionId, [...own.bindings, canonical], actions);
}

// ---------------------------------------------------------------------------------------------
// Dispatch lookup

/** Canonical binding → actions bound to it, in registry order. */
export function buildBindingIndex(
  resolved: readonly ResolvedAction[],
): ReadonlyMap<string, readonly ActionDefinition[]> {
  const index = new Map<string, ActionDefinition[]>();
  for (const entry of resolved) {
    for (const binding of entry.bindings) {
      index.set(binding, [...(index.get(binding) ?? []), entry.action]);
    }
  }
  return index;
}

// ---------------------------------------------------------------------------------------------
// Export / import file (KEY-2)

export const KEYMAP_FILE_FORMAT = 'ofa-keymap';
export const KEYMAP_FILE_VERSION = 1;

export function serializeKeymapFile(overrides: KeymapOverrides): string {
  const file = { format: KEYMAP_FILE_FORMAT, version: KEYMAP_FILE_VERSION, overrides };
  return `${JSON.stringify(file, null, 2)}\n`;
}

export type ParseKeymapFileResult =
  | ({ ok: true } & SanitizeResult)
  | { ok: false; reason: 'invalid-json' | 'wrong-format' | 'unsupported-version' };

export function parseKeymapFile(
  text: string,
  actions: Registry = KEYMAP_ACTIONS,
): ParseKeymapFileResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'invalid-json' };
  }
  if (typeof data !== 'object' || data === null) return { ok: false, reason: 'wrong-format' };
  const file = data as Record<string, unknown>;
  if (
    file.format !== KEYMAP_FILE_FORMAT ||
    typeof file.overrides !== 'object' ||
    file.overrides === null
  ) {
    return { ok: false, reason: 'wrong-format' };
  }
  if (file.version !== KEYMAP_FILE_VERSION) return { ok: false, reason: 'unsupported-version' };
  return { ok: true, ...sanitizeOverrides(file.overrides, actions) };
}
