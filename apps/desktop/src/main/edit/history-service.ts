// SPDX-License-Identifier: GPL-3.0-only
// Session undo/redo for tags, layout, and template snapshot edits (PRJ-7).
// Library teams/squads are intentionally out of scope (M2 product decision).
import { UndoStack, type UndoableCommand, type UndoStackPushOptions } from '@ofa/core';
import type { EditHistoryState, EditRedoResult, EditUndoResult } from '@ofa/ipc';

export type HistoryListener = (state: EditHistoryState) => void;

export interface HistoryService {
  push(command: UndoableCommand, options?: UndoStackPushOptions): void;
  undo(): EditUndoResult;
  redo(): EditRedoResult;
  state(): EditHistoryState;
  /** Drop the stack when the open project changes (project-session history). */
  clear(): void;
  onChange(listener: HistoryListener): () => void;
}

export interface HistoryServiceOptions {
  maxDepth?: number;
  now?: () => number;
}

export function createHistoryService(options: HistoryServiceOptions = {}): HistoryService {
  const stack = new UndoStack(options.maxDepth === undefined ? {} : { maxDepth: options.maxDepth });
  const now = options.now ?? Date.now;
  const listeners = new Set<HistoryListener>();

  const snapshot = (): EditHistoryState => ({
    canUndo: stack.canUndo,
    canRedo: stack.canRedo,
  });

  const notify = (): void => {
    const state = snapshot();
    for (const listener of listeners) listener(state);
  };

  return {
    push(command, pushOptions = {}) {
      stack.push(command, { ...pushOptions, now: pushOptions.now ?? now() });
      notify();
    },
    undo() {
      let didUndo = false;
      let failed = false;
      try {
        didUndo = stack.undo();
      } catch (error) {
        // Command stays on the stack; flag the failure instead of crashing the IPC call.
        failed = true;
        console.error('Undo failed', error);
      }
      const state = snapshot();
      if (didUndo) notify();
      return { didUndo, ...(failed ? { failed } : {}), ...state };
    },
    redo() {
      let didRedo = false;
      let failed = false;
      try {
        didRedo = stack.redo();
      } catch (error) {
        failed = true;
        console.error('Redo failed', error);
      }
      const state = snapshot();
      if (didRedo) notify();
      return { didRedo, ...(failed ? { failed } : {}), ...state };
    },
    state: snapshot,
    clear() {
      stack.clear();
      notify();
    },
    onChange(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
