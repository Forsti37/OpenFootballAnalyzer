// SPDX-License-Identifier: GPL-3.0-only
// Media metadata from ffprobe (SRC-1 import / player). Shared so main and later IPC agree.
import { z } from 'zod';

/** Rational frame rate as reported by ffprobe (`r_frame_rate`, e.g. 25/1). */
export const rationalFpsSchema = z.object({
  num: z.number().int().positive(),
  den: z.number().int().positive(),
});
export type RationalFps = z.infer<typeof rationalFpsSchema>;

export const mediaInfoSchema = z.object({
  /** Container duration in integer milliseconds (master timeline unit, ADR 0003). */
  durationMs: z.number().int().nonnegative(),
  fps: rationalFpsSchema,
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  videoCodec: z.string().min(1),
  /** null when the file has no audio stream. */
  audioCodec: z.string().min(1).nullable(),
});
export type MediaInfo = z.infer<typeof mediaInfoSchema>;
