// SPDX-License-Identifier: GPL-3.0-only
// Session undo/redo (PRJ-7). Stack lives in main; renderer only invokes.
import { z } from 'zod';

export const editHistoryStateSchema = z
  .object({
    canUndo: z.boolean(),
    canRedo: z.boolean(),
  })
  .strict();
export type EditHistoryState = z.infer<typeof editHistoryStateSchema>;

export const editUndoResultSchema = z
  .object({
    didUndo: z.boolean(),
    /** True when the command threw (e.g. read-only project); the command stays on the stack. */
    failed: z.boolean().optional(),
    canUndo: z.boolean(),
    canRedo: z.boolean(),
  })
  .strict();
export type EditUndoResult = z.infer<typeof editUndoResultSchema>;

export const editRedoResultSchema = z
  .object({
    didRedo: z.boolean(),
    failed: z.boolean().optional(),
    canUndo: z.boolean(),
    canRedo: z.boolean(),
  })
  .strict();
export type EditRedoResult = z.infer<typeof editRedoResultSchema>;
