// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { isPitchPos, isTagRating, normaliseTagBounds } from './tag';

describe('tag helpers', () => {
  it('recognises ratings', () => {
    expect(isTagRating('good')).toBe(true);
    expect(isTagRating('meh')).toBe(false);
  });

  it('validates pitch positions in 0–1', () => {
    expect(isPitchPos({ x: 0.5, y: 0.2 })).toBe(true);
    expect(isPitchPos({ x: -0.1, y: 0.2 })).toBe(false);
    expect(isPitchPos(null)).toBe(false);
  });

  it('swaps inverted bounds', () => {
    expect(normaliseTagBounds(5000, 2000)).toEqual({ startMs: 2000, endMs: 5000 });
    expect(normaliseTagBounds(1000, 2000)).toEqual({ startMs: 1000, endMs: 2000 });
  });
});
