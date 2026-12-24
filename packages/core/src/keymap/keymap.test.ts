// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { KEYMAP_ACTIONS, KEYMAP_SCOPES, isActionId, type ActionDefinition } from './actions';
import { normalizeBinding } from './binding';
import {
  assignBinding,
  buildBindingIndex,
  conflictingActions,
  findConflicts,
  type KeymapOverrides,
  normalizeBindingList,
  parseKeymapFile,
  resetActions,
  resolveKeymap,
  sanitizeOverrides,
  scopesOverlap,
  serializeKeymapFile,
  setActionBindings,
} from './keymap';

function def(
  id: string,
  scope: ActionDefinition['scope'],
  ...defaults: string[]
): ActionDefinition {
  return { id, scope, defaults, labelKey: `keymap.actions.${id}` };
}

// Small registry so conflict tests do not depend on the real defaults.
const REGISTRY = [
  def('g.undo', 'global', 'Ctrl+Z'),
  def('p.play', 'player', 'Space', 'K'),
  def('p.back', 'player', 'Left'),
  def('t.rate', 'tagging', 'F5'),
  def('t.close', 'tagging', 'Enter'),
  def('x.present', 'presentation', 'Right'),
];

describe('registry (KEY-1 / KEY-3)', () => {
  it('has unique ids, valid scopes and canonical defaults', () => {
    const ids = KEYMAP_ACTIONS.map((action) => action.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const action of KEYMAP_ACTIONS) {
      expect(KEYMAP_SCOPES).toContain(action.scope);
      expect(action.labelKey).toBe(`keymap.actions.${action.id}`);
      for (const binding of action.defaults) expect(normalizeBinding(binding)).toBe(binding);
    }
  });

  it('ships without conflicts', () => {
    expect(findConflicts(resolveKeymap({}))).toEqual([]);
  });

  it('contains the KEY-3 defaults', () => {
    const defaults = Object.fromEntries(
      KEYMAP_ACTIONS.map((action) => [action.id, action.defaults]),
    );
    expect(defaults).toMatchObject({
      'player.playPause': ['Space', 'K'],
      'player.shuttleBack': ['J'],
      'player.shuttleForward': ['L'],
      'player.seekBack5': ['Left', 'Mouse4'],
      'player.seekForward5': ['Right', 'Mouse5'],
      'player.seekBack10': ['Ctrl+Left'],
      'player.seekForward10': ['Ctrl+Right'],
      'player.seekBack30': ['Alt+Left'],
      'player.frameBack': [','],
      'player.frameForward': ['.'],
      'player.backToLive': ['End'],
      'player.speed025': ['Shift+1'],
      'player.speed05': ['Shift+2'],
      'player.speed1': ['Shift+3'],
      'player.speed2': ['Shift+4'],
      'player.angle1': ['F1'],
      'player.angle4': ['F4'],
      'tagging.rateGood': ['F5'],
      'tagging.rateNeutral': ['F6'],
      'tagging.rateBad': ['F7'],
      'tagging.closeOpenTag': ['Enter'],
      'tagging.deleteLastTag': ['Ctrl+Backspace'],
      'tagging.linkPrevious': ['Ctrl+L'],
      'tagging.milestoneMenu': ['M'],
      'player.toggleClockOverlay': ['C'],
      'player.toggleScoreOverlay': ['S'],
      'view.focusMode': ['F11'],
      'view.presentationMode': ['F12'],
      'edit.undo': ['Ctrl+Z'],
      'edit.redo': ['Ctrl+Y'],
      'player.scrub': ['Wheel'],
      'player.zoomTimeline': ['Ctrl+Wheel'],
      'player.timelineZoomIn': ['Ctrl+Up'],
      'player.timelineZoomOut': ['Ctrl+Down'],
      'player.timelineFit': ['Ctrl+0'],
    });
  });

  it('recognises action ids', () => {
    expect(isActionId('player.playPause')).toBe(true);
    expect(isActionId('player.selfDestruct')).toBe(false);
  });
});

describe('normalizeBindingList', () => {
  it('canonicalises, dedupes, drops invalid and caps the length', () => {
    expect(normalizeBindingList(['k', 'K', 'nope', 'ctrl+left'])).toEqual(['K', 'Ctrl+Left']);
    expect(normalizeBindingList(['A', 'B', 'C', 'D', 'E'])).toHaveLength(4);
  });
});

describe('resolveKeymap', () => {
  it('uses defaults unless overridden; [] unbinds', () => {
    const resolved = resolveKeymap({ 'p.play': ['P'], 't.rate': [] }, REGISTRY);
    const byId = Object.fromEntries(resolved.map((entry) => [entry.action.id, entry]));
    expect(byId['p.play']).toMatchObject({ bindings: ['P'], overridden: true });
    expect(byId['t.rate']).toMatchObject({ bindings: [], overridden: true });
    expect(byId['p.back']).toMatchObject({ bindings: ['Left'], overridden: false });
  });

  it('ignores inherited properties', () => {
    const resolved = resolveKeymap(Object.create({ 'p.play': ['X'] }) as KeymapOverrides, REGISTRY);
    expect(resolved.find((entry) => entry.action.id === 'p.play')?.overridden).toBe(false);
  });
});

describe('sanitizeOverrides', () => {
  it('keeps valid entries in canonical form', () => {
    expect(sanitizeOverrides({ 'p.play': ['p', 'ctrl+space'] }, REGISTRY)).toEqual({
      overrides: { 'p.play': ['P', 'Ctrl+Space'] },
      dropped: 0,
    });
  });

  it('drops unknown actions, bad values and invalid bindings', () => {
    const result = sanitizeOverrides(
      { 'p.play': ['P', 'Ctrl+', 42], ghost: ['A'], 'p.back': 'Left' },
      REGISTRY,
    );
    expect(result.overrides).toEqual({ 'p.play': ['P'] });
    expect(result.dropped).toBe(4);
  });

  it('removes overrides equal to the defaults, in any order', () => {
    expect(sanitizeOverrides({ 'p.play': ['k', 'space'] }, REGISTRY).overrides).toEqual({});
  });

  it('keeps an explicit unbind', () => {
    expect(sanitizeOverrides({ 't.rate': [] }, REGISTRY).overrides).toEqual({ 't.rate': [] });
  });

  it.each([null, undefined])('treats %j as empty', (raw) => {
    expect(sanitizeOverrides(raw, REGISTRY)).toEqual({ overrides: {}, dropped: 0 });
  });

  it.each([[[]], ['text'], [7]])('rejects non-objects (%j)', (raw) => {
    expect(sanitizeOverrides(raw, REGISTRY)).toEqual({ overrides: {}, dropped: 1 });
  });
});

describe('setActionBindings / resetActions', () => {
  it('stores only differences from the defaults', () => {
    const changed = setActionBindings({}, 'p.play', ['P'], REGISTRY);
    expect(changed).toEqual({ 'p.play': ['P'] });
    expect(setActionBindings(changed, 'p.play', ['K', 'Space'], REGISTRY)).toEqual({});
  });

  it('ignores unknown actions', () => {
    const overrides = { 'p.play': ['P'] };
    expect(setActionBindings(overrides, 'ghost', ['A'], REGISTRY)).toBe(overrides);
  });

  it('resets one action or all', () => {
    const overrides = { 'p.play': ['P'], 't.rate': [] };
    expect(resetActions(overrides, ['p.play'])).toEqual({ 't.rate': [] });
    expect(resetActions(overrides)).toEqual({});
  });
});

describe('conflicts', () => {
  it('global overlaps every scope, other scopes only themselves', () => {
    for (const scope of KEYMAP_SCOPES) expect(scopesOverlap('global', scope)).toBe(true);
    expect(scopesOverlap('player', 'player')).toBe(true);
    expect(scopesOverlap('player', 'tagging')).toBe(false);
    // The align view answers to both.
    expect(scopesOverlap('player', 'align')).toBe(true);
    expect(scopesOverlap('align', 'player')).toBe(true);
    expect(scopesOverlap('align', 'tagging')).toBe(false);
    expect(scopesOverlap('tagging', 'presentation')).toBe(false);
  });

  it('finds actions that already use a binding in an overlapping scope', () => {
    const resolved = resolveKeymap({}, REGISTRY);
    expect(conflictingActions(resolved, 'p.back', 'k').map((a) => a.id)).toEqual(['p.play']);
    expect(conflictingActions(resolved, 't.rate', 'ctrl+z').map((a) => a.id)).toEqual(['g.undo']);
    expect(conflictingActions(resolved, 'g.undo', 'F5').map((a) => a.id)).toEqual(['t.rate']);
    // Same key in disjoint scopes is fine.
    expect(conflictingActions(resolved, 'p.back', 'Enter')).toEqual([]);
    expect(conflictingActions(resolved, 'p.back', 'Right')).toEqual([]);
    // The action's own binding is no conflict; invalid input neither.
    expect(conflictingActions(resolved, 'p.play', 'Space')).toEqual([]);
    expect(conflictingActions(resolved, 'p.play', 'Ctrl+')).toEqual([]);
  });

  it('lists all conflicts of a keymap', () => {
    const resolved = resolveKeymap({ 't.close': ['Ctrl+Z', 'F5'], 'p.back': ['Space'] }, REGISTRY);
    expect(findConflicts(resolved)).toEqual([
      { binding: 'Ctrl+Z', actionIds: ['g.undo', 't.close'] },
      { binding: 'Space', actionIds: ['p.play', 'p.back'] },
      { binding: 'F5', actionIds: ['t.rate', 't.close'] },
    ]);
  });

  it('only reports the actions that actually clash', () => {
    // Right: player + presentation (disjoint) + global → all three involved via global.
    const resolved = resolveKeymap({ 'p.back': ['Right'] }, REGISTRY);
    expect(findConflicts(resolved)).toEqual([]);
    const withGlobal = resolveKeymap({ 'p.back': ['Right'], 'g.undo': ['Right'] }, REGISTRY);
    expect(findConflicts(withGlobal)).toEqual([
      { binding: 'Right', actionIds: ['g.undo', 'p.back', 'x.present'] },
    ]);
  });
});

describe('assignBinding', () => {
  it('adds a binding without touching others', () => {
    const next = assignBinding({}, 'p.back', 'Mouse4', { takeOver: false }, REGISTRY);
    expect(next).toEqual({ 'p.back': ['Left', 'Mouse4'] });
  });

  it('can create a conflict when not taking over', () => {
    const next = assignBinding({}, 'p.back', 'K', { takeOver: false }, REGISTRY);
    expect(findConflicts(resolveKeymap(next, REGISTRY))).toHaveLength(1);
  });

  it('takes the binding away from conflicting actions', () => {
    const next = assignBinding({}, 'p.back', 'k', { takeOver: true }, REGISTRY);
    expect(next).toEqual({ 'p.back': ['Left', 'K'], 'p.play': ['Space'] });
    expect(findConflicts(resolveKeymap(next, REGISTRY))).toEqual([]);
  });

  it('is a no-op for invalid or already bound input', () => {
    const overrides = { 'p.back': ['Left', 'X'] };
    expect(assignBinding(overrides, 'p.back', 'Ctrl+', { takeOver: true }, REGISTRY)).toBe(
      overrides,
    );
    expect(assignBinding(overrides, 'p.back', 'x', { takeOver: false }, REGISTRY)).toBe(overrides);
  });
});

describe('buildBindingIndex', () => {
  it('maps every binding to its actions', () => {
    const index = buildBindingIndex(resolveKeymap({ 'x.present': ['Space'] }, REGISTRY));
    expect(index.get('Space')?.map((a) => a.id)).toEqual(['p.play', 'x.present']);
    expect(index.get('Ctrl+Z')?.map((a) => a.id)).toEqual(['g.undo']);
    expect(index.has('Right')).toBe(false);
  });
});

describe('keymap file', () => {
  it('round-trips', () => {
    const overrides = { 'p.play': ['P'], 't.rate': [] };
    const parsed = parseKeymapFile(serializeKeymapFile(overrides), REGISTRY);
    expect(parsed).toEqual({ ok: true, overrides, dropped: 0 });
  });

  it('sanitises imported content', () => {
    const text = JSON.stringify({
      format: 'ofa-keymap',
      version: 1,
      overrides: { 'p.play': ['p'], ghost: ['A'] },
    });
    expect(parseKeymapFile(text, REGISTRY)).toEqual({
      ok: true,
      overrides: { 'p.play': ['P'] },
      dropped: 1,
    });
  });

  it.each([
    ['not json', 'invalid-json'],
    ['[]', 'wrong-format'],
    ['null', 'wrong-format'],
    ['{"format":"other","version":1,"overrides":{}}', 'wrong-format'],
    ['{"format":"ofa-keymap","version":1,"overrides":null}', 'wrong-format'],
    ['{"format":"ofa-keymap","version":2,"overrides":{}}', 'unsupported-version'],
  ])('rejects %j', (text, reason) => {
    expect(parseKeymapFile(text, REGISTRY)).toEqual({ ok: false, reason });
  });
});
