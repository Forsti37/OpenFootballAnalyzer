// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { estimateLiveOffsetMs } from './angle-offset';

const estimate = (
  startedAt: number,
  mainGaps: { lostFrom: number; lostUntil: number | null }[] = [],
) => estimateLiveOffsetMs({ startedAt, mainStartedAt: 10_000, mainGaps, maxOffsetMs: 100_000 });

describe('estimateLiveOffsetMs', () => {
  it('is the difference of the start times', () => {
    expect(estimate(25_000)).toBe(15_000);
  });

  it('subtracts closed gaps and counts an open gap until the new start', () => {
    expect(
      estimate(60_000, [
        { lostFrom: 20_000, lostUntil: 25_000 },
        { lostFrom: 50_000, lostUntil: null },
      ]),
    ).toBe(35_000);
  });

  it('counts a gap only up to the new start', () => {
    expect(estimate(30_000, [{ lostFrom: 25_000, lostUntil: 90_000 }])).toBe(15_000);
  });

  it('is never negative, is an integer and gives 0 beyond the limit', () => {
    expect(estimate(5_000)).toBe(0);
    expect(estimate(12_000, [{ lostFrom: 0, lostUntil: null }])).toBe(0);
    expect(estimate(11_000.6)).toBe(1_001);
    expect(estimate(110_000)).toBe(100_000);
    expect(estimate(110_001)).toBe(0);
  });
});
