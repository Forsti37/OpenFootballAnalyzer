// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { UndoStack, type UndoableCommand } from './undo-stack';

function tracking(label: string, log: string[]): UndoableCommand {
  return {
    undo: () => {
      log.push(`undo:${label}`);
    },
    redo: () => {
      log.push(`redo:${label}`);
    },
  };
}

describe('UndoStack', () => {
  it('undoes and redoes in LIFO order', () => {
    const log: string[] = [];
    const stack = new UndoStack();
    stack.push(tracking('a', log));
    stack.push(tracking('b', log));

    expect(stack.canUndo).toBe(true);
    expect(stack.undo()).toBe(true);
    expect(log).toEqual(['undo:b']);
    expect(stack.undo()).toBe(true);
    expect(log).toEqual(['undo:b', 'undo:a']);
    expect(stack.canUndo).toBe(false);
    expect(stack.undo()).toBe(false);

    expect(stack.redo()).toBe(true);
    expect(log).toEqual(['undo:b', 'undo:a', 'redo:a']);
    expect(stack.redo()).toBe(true);
    expect(log).toEqual(['undo:b', 'undo:a', 'redo:a', 'redo:b']);
    expect(stack.canRedo).toBe(false);
  });

  it('clears redo on a new push', () => {
    const log: string[] = [];
    const stack = new UndoStack();
    stack.push(tracking('a', log));
    stack.push(tracking('b', log));
    stack.undo();
    stack.push(tracking('c', log));
    expect(stack.canRedo).toBe(false);
    expect(stack.undo()).toBe(true);
    expect(log).toEqual(['undo:b', 'undo:c']);
  });

  it('coalesces consecutive same-key pushes within the window', () => {
    const values: number[] = [];
    let current = 0;
    const stack = new UndoStack();
    const pushValue = (next: number, now: number): void => {
      const previous = current;
      current = next;
      values.push(next);
      stack.push(
        {
          coalesceKey: 'layout',
          undo: () => {
            current = previous;
          },
          redo: () => {
            current = next;
          },
        },
        { coalesceWithinMs: 500, now },
      );
    };

    pushValue(1, 1000);
    pushValue(2, 1100);
    pushValue(3, 1200);
    expect(stack.undoDepth).toBe(1);
    expect(current).toBe(3);
    stack.undo();
    expect(current).toBe(0);
    stack.redo();
    expect(current).toBe(3);
  });

  it('does not coalesce after the window or with a different key', () => {
    const stack = new UndoStack();
    const noop = (): void => undefined;
    stack.push(
      { coalesceKey: 'layout', undo: noop, redo: noop },
      { coalesceWithinMs: 100, now: 0 },
    );
    stack.push(
      { coalesceKey: 'layout', undo: noop, redo: noop },
      { coalesceWithinMs: 100, now: 200 },
    );
    stack.push({ coalesceKey: 'tag', undo: noop, redo: noop }, { coalesceWithinMs: 100, now: 250 });
    expect(stack.undoDepth).toBe(3);
  });

  it('drops oldest entries past maxDepth', () => {
    const stack = new UndoStack({ maxDepth: 2 });
    const noop = (): void => undefined;
    stack.push({ undo: noop, redo: noop });
    stack.push({ undo: noop, redo: noop });
    stack.push({ undo: noop, redo: noop });
    expect(stack.undoDepth).toBe(2);
  });

  it('clear empties both stacks', () => {
    const stack = new UndoStack();
    const noop = (): void => undefined;
    stack.push({ undo: noop, redo: noop });
    stack.undo();
    stack.clear();
    expect(stack.canUndo).toBe(false);
    expect(stack.canRedo).toBe(false);
  });

  it('supports a template-shaped command (TAG-1 hooks the same stack)', () => {
    let document = '{"name":"A"}';
    const stack = new UndoStack();
    const previous = document;
    document = '{"name":"B"}';
    stack.push({
      coalesceKey: 'template:active',
      undo: () => {
        document = previous;
      },
      redo: () => {
        document = '{"name":"B"}';
      },
    });
    stack.undo();
    expect(document).toBe('{"name":"A"}');
    stack.redo();
    expect(document).toBe('{"name":"B"}');
  });
});

describe('UndoStack failing commands', () => {
  const failing = (): UndoableCommand => ({
    undo: () => {
      throw new Error('db');
    },
    redo: () => {
      throw new Error('db');
    },
  });

  it('keeps a command on the undo stack when undo throws', () => {
    const stack = new UndoStack();
    stack.push(failing());
    expect(() => stack.undo()).toThrow('db');
    expect(stack.undoDepth).toBe(1);
    expect(stack.redoDepth).toBe(0);
  });

  it('keeps a command on the redo stack when redo throws', () => {
    let fail = false;
    const stack = new UndoStack();
    stack.push({
      undo: () => undefined,
      redo: () => {
        if (fail) throw new Error('db');
      },
    });
    stack.undo();
    fail = true;
    expect(() => stack.redo()).toThrow('db');
    expect(stack.redoDepth).toBe(1);
    expect(stack.undoDepth).toBe(0);
  });
});
