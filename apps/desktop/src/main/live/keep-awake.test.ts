// SPDX-License-Identifier: GPL-3.0-only
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createKeepAwake } from './keep-awake';

describe('keep awake', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('holds one blocker while active and releases exactly that one', () => {
    // Electron's first id is 0, which must not count as "none".
    let next = 0;
    const blocker = { start: vi.fn(() => next++), stop: vi.fn() };
    const keepAwake = createKeepAwake(blocker);
    keepAwake(false);
    expect(blocker.stop).not.toHaveBeenCalled();
    keepAwake(true);
    keepAwake(true);
    expect(blocker.start).toHaveBeenCalledExactlyOnceWith('prevent-display-sleep');
    keepAwake(false);
    keepAwake(false);
    expect(blocker.stop).toHaveBeenCalledExactlyOnceWith(0);
    keepAwake(true);
    keepAwake(false);
    expect(blocker.stop).toHaveBeenLastCalledWith(1);
  });

  it('never throws into a recording and tries again next time', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const start = vi
      .fn(() => 5)
      .mockImplementationOnce(() => {
        throw new Error('no');
      });
    const stop = vi.fn();
    const keepAwake = createKeepAwake({ start, stop });
    keepAwake(true);
    expect(log).toHaveBeenCalledOnce();
    keepAwake(false);
    expect(stop).not.toHaveBeenCalled();
    keepAwake(true);
    expect(start).toHaveBeenCalledTimes(2);
    keepAwake(false);
    expect(stop).toHaveBeenCalledExactlyOnceWith(5);
  });
});
