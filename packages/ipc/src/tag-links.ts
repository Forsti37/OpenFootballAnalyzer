// SPDX-License-Identifier: GPL-3.0-only
// TAG-6 tag link DTOs (links between two tags: leads_to / part_of).
import { TAG_LINK_KINDS } from '@ofa/core';
import { z } from 'zod';

export const tagLinkKindSchema = z.enum(TAG_LINK_KINDS);

export const tagLinkSchema = z
  .object({
    id: z.string().min(1),
    fromTagId: z.string().min(1),
    toTagId: z.string().min(1),
    kind: tagLinkKindSchema,
    createdAt: z.number().int(),
  })
  .strict();
export type TagLinkDto = z.infer<typeof tagLinkSchema>;

export const tagLinkCreateSchema = z
  .object({
    fromTagId: z.string().min(1),
    toTagId: z.string().min(1),
    kind: tagLinkKindSchema,
  })
  .strict();
export type TagLinkCreate = z.infer<typeof tagLinkCreateSchema>;

export const TAG_LINK_ERRORS = [
  'no_project',
  'read_only',
  'self_link',
  'not_found',
  'duplicate',
] as const;
export const tagLinkErrorSchema = z.enum(TAG_LINK_ERRORS);
export type TagLinkError = z.infer<typeof tagLinkErrorSchema>;

export const tagLinkResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), link: tagLinkSchema }),
  z.object({ ok: z.literal(false), error: tagLinkErrorSchema }),
]);
export type TagLinkResult = z.infer<typeof tagLinkResultSchema>;

export const tagLinkDeleteResultSchema = z.object({ ok: z.boolean() });
export type TagLinkDeleteResult = z.infer<typeof tagLinkDeleteResultSchema>;
