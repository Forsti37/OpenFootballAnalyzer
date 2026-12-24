// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { createMemorySettingsStore } from '../settings-store';
import { createHistoryService } from './history-service';
import { createLayoutAwareSettings, LAYOUT_COALESCE_MS } from './layout-history';

describe('layout-aware settings', () => {
  it('undos focus mode and coalesces rapid panel changes', () => {
    const settings = createMemorySettingsStore();
    let clock = 1000;
    const history = createHistoryService({ now: () => clock });
    const layoutSettings = createLayoutAwareSettings(settings, history);

    layoutSettings.update({ layout: { focusMode: true } });
    expect(settings.get().layout?.focusMode).toBe(true);

    clock += 10;
    layoutSettings.update({
      layout: { focusMode: true, main: { library: 20, video: 60, side: 20 } },
    });
    clock += 10;
    layoutSettings.update({
      layout: { focusMode: true, main: { library: 25, video: 55, side: 20 } },
    });
    // Still within coalesce window from the first layout push after focus — wait, each push
    // coalesces with the previous same-key entry. Focus + two panel updates → one stack entry
    // if all within LAYOUT_COALESCE_MS of each successive push.
    expect(history.state().canUndo).toBe(true);

    // Advance past coalesce window, toggle focus off as a discrete step.
    clock += LAYOUT_COALESCE_MS + 1;
    layoutSettings.update({
      layout: { focusMode: false, main: { library: 25, video: 55, side: 20 } },
    });

    expect(history.undo().didUndo).toBe(true);
    expect(settings.get().layout?.focusMode).toBe(true);
    expect(history.undo().didUndo).toBe(true);
    // First coalesced burst undoes back to layout null (before any layout edit).
    expect(settings.get().layout).toBeNull();
  });

  it('does not put language changes on the undo stack', () => {
    const settings = createMemorySettingsStore();
    const history = createHistoryService();
    const layoutSettings = createLayoutAwareSettings(settings, history);
    layoutSettings.update({ language: 'de' });
    expect(history.state().canUndo).toBe(false);
    expect(settings.get().language).toBe('de');
  });

  it('keeps tab and tag-list columns off the undo stack and preserves them on undo', () => {
    const settings = createMemorySettingsStore();
    let clock = 1000;
    const history = createHistoryService({ now: () => clock });
    const layoutSettings = createLayoutAwareSettings(settings, history);

    layoutSettings.update({ layout: { focusMode: true } });
    clock += LAYOUT_COALESCE_MS + 1;
    layoutSettings.update({ layout: { focusMode: true, sideTab: 'tags' } });
    layoutSettings.update({
      layout: { focusMode: true, sideTab: 'tags', tagListColumns: ['note'] },
    });

    // Only the focus-mode step is undoable; undoing it keeps the chosen tab and columns.
    expect(history.undo().didUndo).toBe(true);
    expect(settings.get().layout).toEqual({ sideTab: 'tags', tagListColumns: ['note'] });
    expect(history.state().canUndo).toBe(false);
    expect(history.redo().didRedo).toBe(true);
    expect(settings.get().layout).toEqual({
      focusMode: true,
      sideTab: 'tags',
      tagListColumns: ['note'],
    });
  });
});
