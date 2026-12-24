// SPDX-License-Identifier: GPL-3.0-only
// TAG-9 ▶: play a set of clips back to back. Pure stepping logic; the renderer seeks/plays.

export interface Clip {
  startMs: number;
  endMs: number;
}

export type ClipQueueAction =
  { type: 'continue' } | { type: 'seek'; index: number; ms: number } | { type: 'done' };

/** Clips in match order; overlapping or touching clips merge so playback never jumps back. */
export function buildClipQueue(clips: readonly Clip[]): Clip[] {
  const sorted = [...clips].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
  const merged: Clip[] = [];
  for (const clip of sorted) {
    const last = merged.at(-1);
    if (last && clip.startMs <= last.endMs) {
      last.endMs = Math.max(last.endMs, clip.endMs);
    } else {
      merged.push({ startMs: clip.startMs, endMs: clip.endMs });
    }
  }
  return merged;
}

/** What to do now that the playhead is at `currentMs` while clip `index` plays. */
export function clipQueueStep(
  queue: readonly Clip[],
  index: number,
  currentMs: number,
): ClipQueueAction {
  const clip = queue[index];
  if (!clip) return { type: 'done' };
  if (currentMs < clip.endMs) return { type: 'continue' };
  const next = queue[index + 1];
  return next ? { type: 'seek', index: index + 1, ms: next.startMs } : { type: 'done' };
}
