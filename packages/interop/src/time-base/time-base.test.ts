// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { TIME_BASES, applyTimeOffset, resolveTimeOffsetMs } from './index';

describe('time base', () => {
  it('lists the bases', () => {
    expect(TIME_BASES).toEqual(['video', 'kickoff']);
  });
  it('resolves offsets', () => {
    expect(resolveTimeOffsetMs('video', 90_000)).toBe(0);
    expect(resolveTimeOffsetMs('kickoff', 90_000)).toBe(90_000);
    expect(resolveTimeOffsetMs('kickoff', null)).toBe(0);
  });
  it('subtracts and clamps at zero', () => {
    expect(applyTimeOffset(100_000, 90_000)).toBe(10_000);
    expect(applyTimeOffset(5_000, 90_000)).toBe(0);
    expect(applyTimeOffset(5_000, 0)).toBe(5_000);
  });
});
