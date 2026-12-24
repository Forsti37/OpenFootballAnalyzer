// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import {
  angleCovers,
  masterSpanMs,
  masterToSourceMs,
  offsetFromSameMoment,
  sourceToMasterMs,
} from './angle-time';

const late = { offsetMs: 12_500, durationMs: 60_000 };
const early = { offsetMs: -3_000, durationMs: 60_000 };

describe('angle time', () => {
  it('converts both ways for angles that start later or earlier', () => {
    expect(masterToSourceMs(20_000, late)).toBe(7_500);
    expect(masterToSourceMs(0, early)).toBe(3_000);
    for (const angle of [late, early]) {
      expect(sourceToMasterMs(masterToSourceMs(42_123, angle), angle)).toBe(42_123);
    }
  });

  it('derives the offset from one moment seen in both videos', () => {
    // Kick-off at 1:05 in the main video, at 0:20 in the angle: it started 45 s later.
    const offsetMs = offsetFromSameMoment(65_000, 20_000);
    expect(offsetMs).toBe(45_000);
    expect(masterToSourceMs(65_000, { offsetMs })).toBe(20_000);
    expect(offsetFromSameMoment(1_000, 4_000)).toBe(-3_000);
  });

  it('knows where an angle has a picture, both ends included', () => {
    expect(angleCovers(12_499, late)).toBe(false);
    expect(angleCovers(12_500, late)).toBe(true);
    expect(angleCovers(72_500, late)).toBe(true);
    expect(angleCovers(72_501, late)).toBe(false);
    expect(angleCovers(0, early)).toBe(true);
    expect(angleCovers(57_001, early)).toBe(false);
    // Unknown length: only the start is known.
    expect(angleCovers(9_999_999, { offsetMs: 10, durationMs: 0 })).toBe(true);
    expect(angleCovers(9, { offsetMs: 10, durationMs: 0 })).toBe(false);
  });

  it('spans from 0 to the angle that ends last', () => {
    expect(masterSpanMs([])).toBe(0);
    expect(masterSpanMs([{ offsetMs: 0, durationMs: 50_000 }])).toBe(50_000);
    expect(masterSpanMs([{ offsetMs: 0, durationMs: 50_000 }, late, early])).toBe(72_500);
    // Unknown lengths and angles that ended before the main video started do not count.
    expect(masterSpanMs([{ offsetMs: 90_000, durationMs: 0 }])).toBe(0);
    expect(masterSpanMs([{ offsetMs: -9_000, durationMs: 5_000 }])).toBe(0);
  });
});
