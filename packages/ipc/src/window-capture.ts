// SPDX-License-Identifier: GPL-3.0-only
// M5 SRC-5: record a window of this PC into the same local HLS recording as a live stream.
// The renderer only sees opaque one-time ids, never window handles. Titles and thumbnails are
// for the picker only: they are never written to the project folder or a log.
import { z } from 'zod';
import { videoSourceSchema } from './sources';

const windowIdSchema = z.string().min(1).max(64);

export const captureWindowSchema = z.object({
  id: windowIdSchema,
  title: z.string().max(200),
  /** Small preview as a data URL; null when Windows has no picture of it (e.g. minimised). */
  thumbnail: z.string().startsWith('data:image/').nullable(),
  /** OFA's own web-stream window (LIVE-1): listed first, keeps running while covered. */
  isWebstream: z.boolean(),
});
export type CaptureWindow = z.infer<typeof captureWindowSchema>;

export const windowCaptureListSchema = z.object({ windows: z.array(captureWindowSchema) });
export type WindowCaptureList = z.infer<typeof windowCaptureListSchema>;

export const WINDOW_CAPTURE_FPS = [30, 60] as const;
export const windowCaptureFpsSchema = z.union([z.literal(30), z.literal(60)]);
export type WindowCaptureFps = z.infer<typeof windowCaptureFpsSchema>;

export const windowCaptureStartRequestSchema = z
  .object({
    /** From the latest `windowcapture:list`; older ids are unknown. */
    id: windowIdSchema,
    /** Record the PC sound (everything Windows plays, not only this window). */
    audio: z.boolean(),
    fps: windowCaptureFpsSchema,
    /** Source name in the UI language; main appends date and time. Never the window title. */
    label: z.string().trim().min(1).max(60),
  })
  .strict();
export type WindowCaptureStartRequest = z.infer<typeof windowCaptureStartRequestSchema>;

export const windowCaptureStartResultSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    source: videoSourceSchema,
    /** False although requested: this PC has no usable sound output, recording is silent. */
    audio: z.boolean(),
  }),
  z.object({
    ok: z.literal(false),
    error: z.enum([
      'no_project',
      'read_only',
      'disk_full',
      'no_ffmpeg',
      /** The window is gone or the id is outdated: refresh the list. */
      'not_found',
      /** Another window recording is running (the PC sound cannot be separated). */
      'busy',
      'capture_failed',
    ]),
  }),
]);
export type WindowCaptureStartResult = z.infer<typeof windowCaptureStartResultSchema>;
