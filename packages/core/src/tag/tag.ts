// SPDX-License-Identifier: GPL-3.0-only
// Tag domain helpers (SPEC §0). Persistence and IPC live in desktop / @ofa/ipc.

export const TAG_RATINGS = ['good', 'neutral', 'bad'] as const;
export type TagRating = (typeof TAG_RATINGS)[number];

export function isTagRating(value: unknown): value is TagRating {
  return typeof value === 'string' && (TAG_RATINGS as readonly string[]).includes(value);
}

/** Pitch position normalised 0–1, attacking left → right (SPEC §0). */
export interface PitchPos {
  x: number;
  y: number;
}

export function isPitchPos(value: unknown): value is PitchPos {
  if (value === null || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.x === 'number' &&
    typeof record.y === 'number' &&
    record.x >= 0 &&
    record.x <= 1 &&
    record.y >= 0 &&
    record.y <= 1
  );
}

/** Ensures endMs >= startMs (TAG-10 trim / fixed tags). */
export function normaliseTagBounds(
  startMs: number,
  endMs: number,
): { startMs: number; endMs: number } {
  if (endMs < startMs) return { startMs: endMs, endMs: startMs };
  return { startMs, endMs };
}
