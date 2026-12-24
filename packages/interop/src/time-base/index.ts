// SPDX-License-Identifier: GPL-3.0-only
// IO-6: export time base. Tags live on the master timeline (video start = 0); exports may shift
// them so that kick-off is 0.
export const TIME_BASES = ['video', 'kickoff'] as const;
export type TimeBase = (typeof TIME_BASES)[number];

/** Offset in ms to subtract from master-timeline times. Unknown kick-off falls back to video start. */
export function resolveTimeOffsetMs(base: TimeBase, kickoffMs: number | null): number {
  return base === 'kickoff' ? (kickoffMs ?? 0) : 0;
}

/** Times before kick-off clamp to 0. */
export function applyTimeOffset(ms: number, offsetMs: number): number {
  return Math.max(0, ms - offsetMs);
}
