// SPDX-License-Identifier: GPL-3.0-only
// M5 LIVE-2/3: record a live stream (HLS or RTSP URL) locally to HLS, then finalise to MP4.
// The renderer sends the URL text only to `live:start`; main validates it again (core
// `parseLiveUrl`) and never returns or logs the full URL — only the masked `display` form.
import { z } from 'zod';
import { videoSourceSchema } from './sources';

const sourceIdSchema = z.string().min(1).max(64);

export const liveStartRequestSchema = z
  .object({
    url: z.string().min(1).max(4096),
    /** Optional label; default is derived from the masked URL. */
    label: z.string().trim().min(1).max(120).optional(),
  })
  .strict();
export type LiveStartRequest = z.infer<typeof liveStartRequestSchema>;

export const LIVE_START_ERRORS = [
  'invalid',
  'no_project',
  'read_only',
  'disk_full',
  'unreachable',
  'no_ffmpeg',
] as const;
export const liveStartErrorSchema = z.enum(LIVE_START_ERRORS);
export type LiveStartError = z.infer<typeof liveStartErrorSchema>;

export const liveStartResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), source: videoSourceSchema }),
  z.object({ ok: z.literal(false), error: liveStartErrorSchema }),
]);
export type LiveStartResult = z.infer<typeof liveStartResultSchema>;

export const liveSourceRequestSchema = z.object({ sourceId: sourceIdSchema }).strict();
export type LiveSourceRequest = z.infer<typeof liveSourceRequestSchema>;

export const liveStopResultSchema = z.discriminatedUnion('ok', [
  /** Recording stopped; `finaliseJobId` remuxes the segments to MP4 (segments are kept). */
  z.object({ ok: z.literal(true), finaliseJobId: z.string().min(1) }),
  z.object({
    ok: z.literal(false),
    error: z.enum(['no_project', 'read_only', 'not_found', 'not_recording']),
  }),
]);
export type LiveStopResult = z.infer<typeof liveStopResultSchema>;

export const liveDeleteSegmentsResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), freedBytes: z.number().int().nonnegative() }),
  z.object({
    ok: z.literal(false),
    error: z.enum(['no_project', 'read_only', 'not_found', 'not_finalized']),
  }),
]);
export type LiveDeleteSegmentsResult = z.infer<typeof liveDeleteSegmentsResultSchema>;

export const LIVE_STATES = [
  'recording',
  /** The stream is gone; OFA keeps trying. Playing, tagging and stopping still work. */
  'reconnecting',
  'stopping',
  'finalizing',
  'finalized',
  /** The app died while recording: ask the user, then `live:recover`. */
  'recoverable',
  'failed',
] as const;
export const liveStateSchema = z.enum(LIVE_STATES);
export type LiveState = z.infer<typeof liveStateSchema>;

/** A stretch without media. The timeline is media time, so a gap has no width there. */
export const liveGapSchema = z.object({
  /** Position on the master timeline (= recorded media time). */
  atMs: z.number().int().nonnegative(),
  /** Real time that is missing; null while the gap is still open. */
  lostMs: z.number().int().nonnegative().nullable(),
});
export type LiveGap = z.infer<typeof liveGapSchema>;

export const liveRecordingStatusSchema = z.object({
  sourceId: sourceIdSchema,
  kind: z.enum(['hls', 'rtsp', 'window']),
  /** Masked URL (no credentials, no query tokens); empty for a window recording. */
  display: z.string(),
  state: liveStateSchema,
  /** Recorded media duration so far. */
  durationMs: z.number().int().nonnegative(),
  bytes: z.number().int().nonnegative(),
  startedAt: z.number().int(),
  /** Set when state is `failed`. */
  error: z
    .enum([
      'unreachable',
      'disk_full',
      'ffmpeg_failed',
      'finalise_failed',
      /** Window recording: the window was closed; everything up to then is kept. */
      'window_closed',
      'capture_failed',
      /** No connection for `LIVE_RECONNECT_BUDGET_MS`; everything up to then is kept. */
      'connection_lost',
      /** The stream came back with another resolution or codec; the first part is kept. */
      'stream_changed',
    ])
    .nullable(),
  /** Oldest first; also filled for finished recordings. */
  gaps: z.array(liveGapSchema),
  /** Wall clock (ms) of the connection loss while `reconnecting`, else null. */
  reconnectSince: z.number().int().nullable(),
  /** `recoverable` only: false when the stream cannot be opened again (window, no address). */
  canResume: z.boolean(),
  /** Window recording: no new picture for some seconds (covered, minimised or paused). */
  stalled: z.boolean(),
  /** Window recording with PC sound: OFA itself is muted meanwhile. */
  capturesAudio: z.boolean(),
  /** True once the MP4 exists and the HLS segments are still on disk. */
  segmentsKept: z.boolean(),
});
export type LiveRecordingStatus = z.infer<typeof liveRecordingStatusSchema>;

export const liveStatusSchema = z.object({
  recordings: z.array(liveRecordingStatusSchema),
  /** Free bytes on the project's drive; null when no project is open. */
  freeBytes: z.number().int().nonnegative().nullable(),
  /** Below 10 GB free while a project is open. */
  lowDisk: z.boolean(),
});
export type LiveStatus = z.infer<typeof liveStatusSchema>;

export const liveRecoverRequestSchema = z
  .object({
    sourceId: sourceIdSchema,
    /** `resume`: keep recording into the same video. `save`: only make the MP4. */
    action: z.enum(['resume', 'save']),
  })
  .strict();
export type LiveRecoverRequest = z.infer<typeof liveRecoverRequestSchema>;

export const liveRecoverResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true) }),
  z.object({
    ok: z.literal(false),
    error: z.enum([
      'no_project',
      'read_only',
      'disk_full',
      'no_ffmpeg',
      /** Nothing to recover (already handled, or no media on disk). */
      'not_recoverable',
      'busy',
      /** `resume` only: the stream address is not known on this PC any more. */
      'no_address',
    ]),
  }),
]);
export type LiveRecoverResult = z.infer<typeof liveRecoverResultSchema>;

/** Give up reconnecting after this long without new media, then save. */
export const LIVE_RECONNECT_BUDGET_MS = 10 * 60 * 1000;

export const LIVE_LOW_DISK_BYTES = 10 * 1024 ** 3;
export const LIVE_STOP_DISK_BYTES = 1024 ** 3;
