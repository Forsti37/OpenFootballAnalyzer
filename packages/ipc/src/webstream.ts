// SPDX-License-Identifier: GPL-3.0-only
// M5 LIVE-1: open a club stream web page in an isolated window (`persist:webstream`), detect
// the HLS streams it plays, record the picked ones. The renderer only ever sees opaque stream
// ids and labels — never stream URLs, cookies or other request headers.
import { z } from 'zod';
import { videoSourceSchema } from './sources';

export const webstreamOpenRequestSchema = z
  .object({ url: z.string().trim().min(1).max(4096) })
  .strict();
export type WebstreamOpenRequest = z.infer<typeof webstreamOpenRequestSchema>;

export const webstreamOpenResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), error: z.enum(['invalid', 'no_project', 'read_only']) }),
]);
export type WebstreamOpenResult = z.infer<typeof webstreamOpenResultSchema>;

const streamIdSchema = z.string().min(1).max(64);

export const webstreamStreamSchema = z.object({
  id: streamIdSchema,
  /** e.g. "1080p · 5.0 Mbit/s" or the playlist NAME; never contains the URL. */
  label: z.string().max(200),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  bandwidth: z.number().int().positive().nullable(),
  /** SAMPLE-AES / Widevine / PlayReady / FairPlay: not recordable (no circumvention). */
  drm: z.boolean(),
  /** Preselected in the list (best non-DRM quality of its group). */
  best: z.boolean(),
});
export type WebstreamStream = z.infer<typeof webstreamStreamSchema>;

export const webstreamStatusSchema = z.object({
  /** The web-stream window is currently open. */
  open: z.boolean(),
  /** Host of the page currently shown (no path/query). */
  host: z.string().nullable(),
  streams: z.array(webstreamStreamSchema),
});
export type WebstreamStatus = z.infer<typeof webstreamStatusSchema>;

export const webstreamRecordRequestSchema = z
  .object({ streamIds: z.array(streamIdSchema).min(1).max(8) })
  .strict();
export type WebstreamRecordRequest = z.infer<typeof webstreamRecordRequestSchema>;

export const webstreamRecordResultSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    sources: z.array(videoSourceSchema).min(1),
    /** Chosen streams that could not be started (the others are recording). */
    failed: z.number().int().min(0).max(8),
  }),
  z.object({
    ok: z.literal(false),
    error: z.enum([
      'no_project',
      'read_only',
      'not_found',
      'drm',
      'disk_full',
      'unreachable',
      'no_ffmpeg',
    ]),
  }),
]);
export type WebstreamRecordResult = z.infer<typeof webstreamRecordResultSchema>;
