// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { createMemoryKeymapStore } from './keymap-store';

describe('memory keymap store', () => {
  it('starts empty and stores only sanitised overrides', () => {
    const store = createMemoryKeymapStore();
    expect(store.get()).toEqual({});
    expect(store.set({ 'player.playPause': ['P'], ghost: ['A'] })).toEqual({
      'player.playPause': ['P'],
    });
    expect(store.get()).toEqual({ 'player.playPause': ['P'] });
  });

  it('resets one action or all', () => {
    const store = createMemoryKeymapStore({
      'player.playPause': ['P'],
      'edit.undo': ['Ctrl+U'],
    });
    expect(store.reset(['player.playPause'])).toEqual({ 'edit.undo': ['Ctrl+U'] });
    expect(store.reset()).toEqual({});
  });

  it('round-trips export / import', () => {
    const store = createMemoryKeymapStore({ 'player.playPause': ['P'] });
    const text = store.exportFile();
    const other = createMemoryKeymapStore();
    expect(other.importFile(text)).toEqual({
      ok: true,
      overrides: { 'player.playPause': ['P'] },
      dropped: 0,
    });
    expect(other.get()).toEqual({ 'player.playPause': ['P'] });
  });

  it('rejects a bad import file without changing state', () => {
    const store = createMemoryKeymapStore({ 'player.playPause': ['P'] });
    expect(store.importFile('not-json')).toEqual({ ok: false, reason: 'invalid-json' });
    expect(store.get()).toEqual({ 'player.playPause': ['P'] });
  });
});
