// SPDX-License-Identifier: GPL-3.0-only
import type { LiveStatus } from '@ofa/ipc';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { refreshLiveStatus, resetLiveStatusForTests } from './use-live-status';

const empty: LiveStatus = { recordings: [], freeBytes: null, lowDisk: false };

afterEach(() => {
  resetLiveStatusForTests();
  vi.unstubAllGlobals();
});

describe('refreshLiveStatus', () => {
  it('refetches once more when a refresh was requested while one was in flight', async () => {
    const resolvers: ((value: LiveStatus) => void)[] = [];
    const status = vi.fn(
      () =>
        new Promise<LiveStatus>((resolve) => {
          resolvers.push(resolve);
        }),
    );
    vi.stubGlobal('window', { ofa: { live: { status } } });

    const first = refreshLiveStatus();
    void refreshLiveStatus(); // requested by live.start while the first poll is still running
    expect(status).toHaveBeenCalledTimes(1);
    resolvers[0]?.(empty);
    await first;
    await vi.waitFor(() => {
      expect(status).toHaveBeenCalledTimes(2);
    });
    resolvers[1]?.(empty);
  });

  it('does not loop when nobody asked again', async () => {
    const status = vi.fn(() => Promise.resolve(empty));
    vi.stubGlobal('window', { ofa: { live: { status } } });
    await refreshLiveStatus();
    await refreshLiveStatus();
    expect(status).toHaveBeenCalledTimes(2);
  });
});
