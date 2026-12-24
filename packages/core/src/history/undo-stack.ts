// SPDX-License-Identifier: GPL-3.0-only
// In-session undo/redo stack (PRJ-7). Pure — persistence of undo/redo side effects is the
// caller's job (main process commands that write SQLite immediately).

/** One reversible user action. Side effects happen inside undo/redo, not on push. */
export interface UndoableCommand {
  /**
   * When set, consecutive pushes with the same key within the coalesce window replace the
   * previous entry (keep the earliest undo target, apply the latest redo). Used for rapid
   * layout panel drags so Ctrl+Z restores the pre-drag state in one step.
   */
  coalesceKey?: string;
  undo(): void;
  redo(): void;
}

export interface UndoStackPushOptions {
  /** Max age of the previous same-key entry to coalesce with (ms). Default: no coalesce. */
  coalesceWithinMs?: number;
  /** Clock for coalesce window checks (tests). */
  now?: number;
}

export interface UndoStackOptions {
  /** Soft cap; oldest entries drop when exceeded. Default 100. */
  maxDepth?: number;
}

/**
 * Linear undo/redo stack. Pushing clears redo. Coalescing merges rapid same-key edits into one
 * undo step without losing the state before the burst started.
 */
export class UndoStack {
  private readonly maxDepth: number;
  private readonly past: UndoableCommand[] = [];
  private readonly future: UndoableCommand[] = [];
  private lastPushAt = 0;

  constructor(options: UndoStackOptions = {}) {
    this.maxDepth = options.maxDepth ?? 100;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  get undoDepth(): number {
    return this.past.length;
  }

  get redoDepth(): number {
    return this.future.length;
  }

  push(command: UndoableCommand, options: UndoStackPushOptions = {}): void {
    const now = options.now ?? Date.now();
    const coalesceWithinMs = options.coalesceWithinMs;
    const last = this.past.at(-1);
    if (
      last &&
      coalesceWithinMs !== undefined &&
      command.coalesceKey !== undefined &&
      last.coalesceKey === command.coalesceKey &&
      now - this.lastPushAt <= coalesceWithinMs
    ) {
      // Earliest undo + latest redo: one Ctrl+Z undoes the whole burst.
      const previous = last;
      this.past[this.past.length - 1] = {
        coalesceKey: command.coalesceKey,
        undo: () => {
          previous.undo();
        },
        redo: () => {
          command.redo();
        },
      };
    } else {
      this.past.push(command);
      while (this.past.length > this.maxDepth) this.past.shift();
    }
    this.future.length = 0;
    this.lastPushAt = now;
  }

  undo(): boolean {
    const command = this.past.pop();
    if (!command) return false;
    try {
      command.undo();
    } catch (error) {
      // Failed side effect (e.g. DB write): keep the command so the stack stays consistent.
      this.past.push(command);
      throw error;
    }
    this.future.push(command);
    return true;
  }

  redo(): boolean {
    const command = this.future.pop();
    if (!command) return false;
    try {
      command.redo();
    } catch (error) {
      this.future.push(command);
      throw error;
    }
    this.past.push(command);
    return true;
  }

  clear(): void {
    this.past.length = 0;
    this.future.length = 0;
    this.lastPushAt = 0;
  }
}
