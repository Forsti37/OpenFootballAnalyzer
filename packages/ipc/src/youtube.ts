// SPDX-License-Identifier: GPL-3.0-only
// SRC-2 YouTube: add a source by 11-char id, remote player meta, per-project rights skip.
// The renderer never sends a URL; main builds embed and watch URLs.
import { z } from 'zod';
import { videoSourceSchema } from './sources';

export const YOUTUBE_VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

export const youtubeAddRequestSchema = z
  .object({
    videoId: z.string().regex(YOUTUBE_VIDEO_ID_PATTERN),
  })
  .strict();
export type YoutubeAddRequest = z.infer<typeof youtubeAddRequestSchema>;

export const YOUTUBE_ADD_ERRORS = ['no_project', 'read_only', 'invalid'] as const;
export const youtubeAddErrorSchema = z.enum(YOUTUBE_ADD_ERRORS);
export type YoutubeAddError = z.infer<typeof youtubeAddErrorSchema>;

export const youtubeAddResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), source: videoSourceSchema }),
  z.object({ ok: z.literal(false), error: youtubeAddErrorSchema }),
]);
export type YoutubeAddResult = z.infer<typeof youtubeAddResultSchema>;

export const youtubeRemoteMetaSchema = z
  .object({
    sourceId: z.string().min(1).max(64),
    durationMs: z
      .number()
      .int()
      .positive()
      .max(24 * 60 * 60 * 1000),
    width: z.number().int().positive().max(7680).optional(),
    height: z.number().int().positive().max(4320).optional(),
  })
  .strict();
export type YoutubeRemoteMeta = z.infer<typeof youtubeRemoteMetaSchema>;

export const youtubeRemoteMetaResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true) }),
  z.object({
    ok: z.literal(false),
    error: z.enum(['no_project', 'read_only', 'not_found', 'not_youtube', 'already_set']),
  }),
]);
export type YoutubeRemoteMetaResult = z.infer<typeof youtubeRemoteMetaResultSchema>;

export const youtubeRightsSkipSchema = z.object({ skip: z.boolean() }).strict();
export type YoutubeRightsSkip = z.infer<typeof youtubeRightsSkipSchema>;
