// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import {
  LIVE_EDGE_TOLERANCE_MS,
  computeLiveDvrState,
  formatLiveDelay,
  resolveLiveDurationMs,
} from './dvr';

describe('computeLiveDvrState', () => {
  it('is at live when the playhead is within the 3 s tolerance', () => {
    expect(LIVE_EDGE_TOLERANCE_MS).toBe(3_000);
    expect(computeLiveDvrState(10_000, 10_000)).toEqual({ delayMs: 0, behindLive: false });
    expect(computeLiveDvrState(8_000, 10_000)).toEqual({ delayMs: 2_000, behindLive: false });
    expect(computeLiveDvrState(7_000, 10_000)).toEqual({ delayMs: 3_000, behindLive: false });
  });

  it('marks behindLive once the delay exceeds the tolerance', () => {
    expect(computeLiveDvrState(6_999, 10_000)).toEqual({ delayMs: 3_001, behindLive: true });
    expect(computeLiveDvrState(0, 42_000)).toEqual({ delayMs: 42_000, behindLive: true });
  });

  it('never reports a negative delay and treats an unknown edge as live', () => {
    expect(computeLiveDvrState(12_000, 10_000)).toEqual({ delayMs: 0, behindLive: false });
    expect(computeLiveDvrState(5_000, 0)).toEqual({ delayMs: 0, behindLive: false });
    expect(computeLiveDvrState(Number.NaN, 10_000)).toEqual({ delayMs: 0, behindLive: false });
  });

  it('honours a custom tolerance', () => {
    expect(computeLiveDvrState(9_000, 10_000, 500)).toEqual({ delayMs: 1_000, behindLive: true });
    expect(computeLiveDvrState(9_000, 10_000, 2_000)).toEqual({
      delayMs: 1_000,
      behindLive: false,
    });
  });
});

describe('formatLiveDelay', () => {
  it('formats seconds as a unicode-minus MM:SS badge', () => {
    expect(formatLiveDelay(0)).toBe('\u221200:00');
    expect(formatLiveDelay(42_000)).toBe('\u221200:42');
    expect(formatLiveDelay(5_400)).toBe('\u221200:05');
    expect(formatLiveDelay(125_000)).toBe('\u221202:05');
  });

  it('adds hours from one hour up and floors partial seconds', () => {
    expect(formatLiveDelay(3_600_000)).toBe('\u22121:00:00');
    expect(formatLiveDelay(3_661_000)).toBe('\u22121:01:01');
    expect(formatLiveDelay(1_999)).toBe('\u221200:01');
    expect(formatLiveDelay(-50)).toBe('\u221200:00');
  });
});

describe('resolveLiveDurationMs', () => {
  it('keeps a probed source duration once the recording is finalised', () => {
    expect(resolveLiveDurationMs(90_000, 10_000, 12_000, 15_000)).toBe(90_000);
  });

  it('takes the largest live bound while the source duration is still 0', () => {
    expect(resolveLiveDurationMs(0, 0, 0, 0)).toBe(0);
    expect(resolveLiveDurationMs(0, 8_000, 12_000, 11_000)).toBe(12_000);
    expect(resolveLiveDurationMs(0, 0, 4_000, 10_500)).toBe(10_500);
    expect(resolveLiveDurationMs(0, 20_000, 18_000, 15_000)).toBe(20_000);
  });

  it('ignores non-finite bounds', () => {
    expect(resolveLiveDurationMs(0, Number.POSITIVE_INFINITY, Number.NaN, 7_000)).toBe(7_000);
  });
});
