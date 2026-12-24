// SPDX-License-Identifier: GPL-3.0-only

/**
 * Duration that fixed-length tags (lead/lag) are clamped to, or undefined for "do not clamp".
 * - While a live recording runs, the media keeps growing: the footage after a tag at the live
 *   edge will exist, so clamping to the current edge would cut the lag off for good.
 * - 0 means "unknown" (no source yet): clamping to it would collapse every tag to 0–0.
 */
export function tagClampDurationMs(
  liveRecording: boolean,
  displayDurationMs: number,
  sourceDurationMs: number | undefined,
): number | undefined {
  if (liveRecording) return undefined;
  if (displayDurationMs > 0) return displayDurationMs;
  return sourceDurationMs !== undefined && sourceDurationMs > 0 ? sourceDurationMs : undefined;
}
