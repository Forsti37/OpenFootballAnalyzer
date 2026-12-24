// SPDX-License-Identifier: GPL-3.0-only
import { fixedTagBounds } from '@ofa/core';
import { describe, expect, it } from 'vitest';
import { tagClampDurationMs } from './tag-clamp-duration';

describe('tagClampDurationMs', () => {
  it('never clamps while a live recording grows, so a tag at the live edge keeps its lag', () => {
    const duration = tagClampDurationMs(true, 60_000, 0);
    expect(duration).toBeUndefined();
    expect(fixedTagBounds(60_000, 2000, 5000, duration)).toEqual({
      startMs: 58_000,
      endMs: 65_000,
    });
  });

  it('clamps to the known duration of a finished source', () => {
    expect(tagClampDurationMs(false, 60_000, 60_000)).toBe(60_000);
    expect(tagClampDurationMs(false, 0, 45_000)).toBe(45_000);
  });

  it('treats 0 as unknown instead of collapsing tags to 0', () => {
    expect(tagClampDurationMs(false, 0, 0)).toBeUndefined();
    expect(tagClampDurationMs(false, 0, undefined)).toBeUndefined();
  });
});
