// SPDX-License-Identifier: GPL-3.0-only
// Video sources (SRC-1): rows in the project DB + media URLs for the renderer.
import { z } from 'zod';
import { rationalFpsSchema } from './media';
import type { MediaInfo } from './media';

export const videoSourceSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  /** ofa-media:// URL the <video> element can load. */
  mediaUrl: z.string().min(1),
  copied: z.boolean(),
  durationMs: z.number().int().nonnegative(),
  fps: rationalFpsSchema,
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  videoCodec: z.string().min(1),
  audioCodec: z.string().min(1).nullable(),
  /** True when codecs are not H.264/AAC (playback may still work). */
  codecWarning: z.boolean(),
  createdAt: z.number().int(),
  /** Remote origin (kept after a download); null for plain local files. */
  origin: z
    .discriminatedUnion('kind', [
      z.object({ kind: z.literal('drive'), fileId: z.string().min(1) }),
      z.object({
        kind: z.literal('youtube'),
        videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
      }),
      /** Live recording (M5); `display` is the masked URL, never the full one. */
      z.object({ kind: z.literal('live'), display: z.string() }),
    ])
    .nullable(),
  /** True while the media is streamed (Drive) or played from YouTube (no local file yet). */
  streaming: z.boolean(),
  /** SYNC-2: `sourceTime = master − offsetMs` (ADR 0003). Always 0 for the main video. */
  offsetMs: z.number().int(),
  /** The main video defines the master timeline. Exactly one per project; listed first. */
  isPrimary: z.boolean(),
  /** False while the offset is only assumed or estimated. The main video is always true. */
  synced: z.boolean(),
});
export type VideoSourceDto = z.infer<typeof videoSourceSchema>;

/** 24 h: far beyond any match, but keeps arithmetic and the timeline sane. */
export const MAX_ANGLE_OFFSET_MS = 24 * 60 * 60 * 1000;
export const MAX_ANGLE_LABEL = 60;

/** Rename an angle and/or set its offset. One call = one undo step. */
export const angleUpdateSchema = z
  .object({
    sourceId: z.string().min(1),
    label: z.string().trim().min(1).max(MAX_ANGLE_LABEL).optional(),
    offsetMs: z.number().int().min(-MAX_ANGLE_OFFSET_MS).max(MAX_ANGLE_OFFSET_MS).optional(),
  })
  .strict();
export type AngleUpdate = z.infer<typeof angleUpdateSchema>;

export const angleErrorSchema = z.enum([
  'no_project',
  'read_only',
  'not_found',
  /** The main video defines time 0 and cannot be moved. */
  'is_primary',
  /** Changing the main video would shift every existing tag. */
  'has_tags',
]);
export type AngleError = z.infer<typeof angleErrorSchema>;

export const angleResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), sources: z.array(videoSourceSchema) }),
  z.object({ ok: z.literal(false), error: angleErrorSchema }),
]);
export type AngleResult = z.infer<typeof angleResultSchema>;

export const sourceImportRequestSchema = z
  .object({
    /** Absolute path from the native dialog or a drag-and-drop File. */
    absolutePath: z.string().min(1),
    /** Default true: copy into `<project>/media/` as a progress job. */
    copyIntoProject: z.boolean(),
  })
  .strict();
export type SourceImportRequest = z.infer<typeof sourceImportRequestSchema>;

export const SOURCE_IMPORT_ERRORS = [
  'no_project',
  'read_only',
  'not_found',
  'not_a_file',
  'probe_failed',
  'copy_failed',
  'failed',
] as const;
export const sourceImportErrorSchema = z.enum(SOURCE_IMPORT_ERRORS);
export type SourceImportError = z.infer<typeof sourceImportErrorSchema>;

/** Immediate result when copyIntoProject is false (probe + insert, no job). */
export const sourceImportImmediateSchema = z.object({
  kind: z.literal('source'),
  source: videoSourceSchema,
});

/** Copy runs as a job; listen to job progress, then refresh source:list. */
export const sourceImportJobSchema = z.object({
  kind: z.literal('job'),
  jobId: z.string().min(1),
});

export const sourceImportResultSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    result: z.discriminatedUnion('kind', [sourceImportImmediateSchema, sourceImportJobSchema]),
  }),
  z.object({ ok: z.literal(false), error: sourceImportErrorSchema }),
]);
export type SourceImportResult = z.infer<typeof sourceImportResultSchema>;

/** Job payload after a successful copy+probe (sent on the final progress event via list refresh). */
export type MediaInfoDto = MediaInfo;
