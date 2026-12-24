// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { LIVE_STALL_MS, reconnectDelayMs } from './reconnect';

describe('reconnectDelayMs', () => {
  it('backs off and then stays at 15 s', () => {
    expect([0, 1, 2, 3, 4, 100].map(reconnectDelayMs)).toEqual([
      1000, 2000, 5000, 10_000, 15_000, 15_000,
    ]);
    expect(LIVE_STALL_MS).toBe(20_000);
  });
});
