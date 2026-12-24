// SPDX-License-Identifier: GPL-3.0-only
// SYNC-2/3: keeping one playing video on another. Measured in Chromium: two videos started
// together do not drift, but every speed change disturbs the picture and only lands within
// 20–40 ms. So: few single corrections and otherwise hands off.

/** Below this the measurement itself is not better (one refresh of a 60 Hz screen). */
const MIN_TOLERANCE_MS = 12;
const SEEK_FROM_MS = 300;
const SPEED_CHANGE = 0.15;
/** Faster than this (shuttle) nobody sees single frames; only a far-off picture is fetched. */
const EXACT_UP_TO_RATE = 2;

export type FollowAction =
  | { type: 'none' }
  | { type: 'seek' }
  /** Run at `factor` × speed for `durationMs`, then normally again. */
  | { type: 'pulse'; factor: number; durationMs: number };

/**
 * `errorsMs` = where the follower should be minus where it is, for some frames in a row; the
 * median decides, single frames jitter by a screen refresh. Positive = it lags behind.
 */
export function followAction(
  errorsMs: readonly number[],
  frameMs: number,
  rate: number,
): FollowAction {
  const error = [...errorsMs].sort((a, b) => a - b)[Math.floor(errorsMs.length / 2)] ?? 0;
  const size = Math.abs(error);
  if (rate > EXACT_UP_TO_RATE) {
    return size >= SEEK_FROM_MS * rate ? { type: 'seek' } : { type: 'none' };
  }
  if (size >= SEEK_FROM_MS) return { type: 'seek' };
  if (size <= Math.max(MIN_TOLERANCE_MS, frameMs / 2) || rate <= 0) return { type: 'none' };
  return {
    type: 'pulse',
    factor: 1 + Math.sign(error) * SPEED_CHANGE,
    durationMs: size / SPEED_CHANGE / rate,
  };
}
