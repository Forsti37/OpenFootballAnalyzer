// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it, vi } from 'vitest';
import { createHistoryService } from './history-service';

describe('HistoryService', () => {
  it('records undoable commands and notifies listeners', () => {
    let value = 1;
    const events: { canUndo: boolean; canRedo: boolean }[] = [];
    const history = createHistoryService();
    history.onChange((state) => events.push(state));

    history.push({
      undo: () => {
        value = 0;
      },
      redo: () => {
        value = 1;
      },
    });
    expect(history.state()).toEqual({ canUndo: true, canRedo: false });
    expect(history.undo()).toEqual({ didUndo: true, canUndo: false, canRedo: true });
    expect(value).toBe(0);
    expect(history.redo()).toEqual({ didRedo: true, canUndo: true, canRedo: false });
    expect(value).toBe(1);
    expect(events.length).toBeGreaterThanOrEqual(3);
  });

  it('clear resets the stack', () => {
    const history = createHistoryService();
    history.push({
      undo: () => undefined,
      redo: () => undefined,
    });
    history.clear();
    expect(history.state()).toEqual({ canUndo: false, canRedo: false });
    expect(history.undo().didUndo).toBe(false);
  });

  it('reports didUndo:false and keeps the command when undo throws', () => {
    const history = createHistoryService();
    history.push({
      undo: () => {
        throw new Error('db');
      },
      redo: () => undefined,
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(history.undo()).toEqual({ didUndo: false, failed: true, canUndo: true, canRedo: false });
  });

  it('flags failed:true for redo errors too', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const history = createHistoryService();
    history.push({
      undo: () => undefined,
      redo: () => {
        throw new Error('db');
      },
    });
    history.undo();
    expect(history.redo()).toMatchObject({ didRedo: false, failed: true, canRedo: true });
  });
});
