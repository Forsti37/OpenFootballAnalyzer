// SPDX-License-Identifier: GPL-3.0-only
import type { WebstreamStatus } from '@ofa/ipc';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { refreshWebstreamStatus, resetWebstreamStatusForTests } from './use-webstream-status';

const closed: WebstreamStatus = { open: false, host: null, streams: [] };

afterEach(() => {
  resetWebstreamStatusForTests();
  vi.unstubAllGlobals();
});

describe('refreshWebstreamStatus', () => {
  it('refetches once more when a refresh was requested while one was in flight', async () => {
    const resolvers: ((value: WebstreamStatus) => void)[] = [];
    const status = vi.fn(
      () =>
        new Promise<WebstreamStatus>((resolve) => {
          resolvers.push(resolve);
        }),
    );
    vi.stubGlobal('window', { ofa: { webstream: { status } } });

    const first = refreshWebstreamStatus();
    void refreshWebstreamStatus(); // requested by webstream.open while the first poll runs
    expect(status).toHaveBeenCalledTimes(1);
    resolvers[0]?.(closed);
    await first;
    await vi.waitFor(() => {
      expect(status).toHaveBeenCalledTimes(2);
    });
    resolvers[1]?.(closed);
  });

  it('does not loop when nobody asked again', async () => {
    const status = vi.fn(() => Promise.resolve(closed));
    vi.stubGlobal('window', { ofa: { webstream: { status } } });
    await refreshWebstreamStatus();
    await refreshWebstreamStatus();
    expect(status).toHaveBeenCalledTimes(2);
  });
});
