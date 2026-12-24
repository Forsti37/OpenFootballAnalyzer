// SPDX-License-Identifier: GPL-3.0-only
// TAG-8 saved filters (app DB, reusable in every match).
import { tagFilterSchema } from '@ofa/core';
import { z } from 'zod';

export const savedFilterSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(80),
  filter: tagFilterSchema,
  updatedAt: z.number().int(),
});
export type SavedFilterDto = z.infer<typeof savedFilterSchema>;

/** Without `id` a new filter is created; with `id` that filter is overwritten. */
export const savedFilterSaveSchema = z
  .object({
    id: z.string().min(1).optional(),
    name: z.string().trim().min(1).max(80),
    filter: tagFilterSchema,
  })
  .strict();
export type SavedFilterSave = z.infer<typeof savedFilterSaveSchema>;
