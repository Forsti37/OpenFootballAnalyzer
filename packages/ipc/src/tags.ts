// SPDX-License-Identifier: GPL-3.0-only
// Tag CRUD DTOs (PRJ-6/7 + TAG-2). Schemas live here so main/preload/renderer share validation.
import { z } from 'zod';

export const tagRatingSchema = z.enum(['good', 'neutral', 'bad']);
export type TagRatingDto = z.infer<typeof tagRatingSchema>;

export const pitchPosSchema = z
  .object({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
  })
  .strict();
export type PitchPosDto = z.infer<typeof pitchPosSchema>;

export const tagSchema = z
  .object({
    id: z.string().min(1),
    /** Library match id when the project was created from the library; else project id. */
    matchId: z.string().min(1),
    categoryId: z.string().min(1),
    startMs: z.number().int(),
    endMs: z.number().int(),
    playerIds: z.array(z.string().min(1)),
    labelIds: z.array(z.string().min(1)),
    rating: tagRatingSchema.nullable(),
    pitchPos: pitchPosSchema.nullable(),
    note: z.string(),
    /** Start/stop still open (TAG-2); fixed tags are always false. */
    open: z.boolean(),
    createdAt: z.number().int(),
    updatedAt: z.number().int(),
    authorId: z.string().min(1),
  })
  .strict();
export type TagDto = z.infer<typeof tagSchema>;

export const tagCreateSchema = z
  .object({
    categoryId: z.string().min(1),
    startMs: z.number().int(),
    endMs: z.number().int(),
    playerIds: z.array(z.string().min(1)).optional(),
    labelIds: z.array(z.string().min(1)).optional(),
    rating: tagRatingSchema.nullable().optional(),
    pitchPos: pitchPosSchema.nullable().optional(),
    note: z.string().optional(),
    open: z.boolean().optional(),
    /** Stable id for tests / kill-recovery assertions; otherwise main assigns a ULID. */
    id: z.string().min(1).optional(),
  })
  .strict();
export type TagCreate = z.infer<typeof tagCreateSchema>;

export const tagUpdateSchema = z
  .object({
    id: z.string().min(1),
    categoryId: z.string().min(1).optional(),
    startMs: z.number().int().optional(),
    endMs: z.number().int().optional(),
    playerIds: z.array(z.string().min(1)).optional(),
    labelIds: z.array(z.string().min(1)).optional(),
    rating: tagRatingSchema.nullable().optional(),
    pitchPos: pitchPosSchema.nullable().optional(),
    note: z.string().optional(),
    open: z.boolean().optional(),
  })
  .strict();
export type TagUpdate = z.infer<typeof tagUpdateSchema>;

export const TAG_ERRORS = ['no_project', 'read_only', 'not_found', 'failed'] as const;
export const tagErrorSchema = z.enum(TAG_ERRORS);
export type TagError = z.infer<typeof tagErrorSchema>;

export const tagResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), tag: tagSchema }),
  z.object({ ok: z.literal(false), error: tagErrorSchema }),
]);
export type TagResult = z.infer<typeof tagResultSchema>;

export const tagDeleteResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), error: tagErrorSchema }),
]);
export type TagDeleteResult = z.infer<typeof tagDeleteResultSchema>;
