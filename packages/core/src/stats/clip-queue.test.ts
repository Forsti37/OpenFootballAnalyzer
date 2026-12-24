// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { buildClipQueue, clipQueueStep } from './clip-queue';

describe('clip queue', () => {
  it('sorts and merges overlapping clips', () => {
    expect(
      buildClipQueue([
        { startMs: 5000, endMs: 7000 },
        { startMs: 1000, endMs: 3000 },
        { startMs: 2500, endMs: 4000 },
      ]),
    ).toEqual([
      { startMs: 1000, endMs: 4000 },
      { startMs: 5000, endMs: 7000 },
    ]);
  });

  it('continues inside a clip, seeks to the next at its end, and finishes after the last', () => {
    const queue = buildClipQueue([
      { startMs: 1000, endMs: 2000 },
      { startMs: 5000, endMs: 6000 },
    ]);
    expect(clipQueueStep(queue, 0, 1500)).toEqual({ type: 'continue' });
    expect(clipQueueStep(queue, 0, 2000)).toEqual({ type: 'seek', index: 1, ms: 5000 });
    expect(clipQueueStep(queue, 1, 6100)).toEqual({ type: 'done' });
    expect(clipQueueStep([], 0, 0)).toEqual({ type: 'done' });
  });
});
