// SPDX-License-Identifier: GPL-3.0-only
// Master time in integer milliseconds, driven by the active MediaAdapter.
import { sourceToMasterMs } from '@ofa/core';
import { useEffect, useState, type RefObject } from 'react';
import type { MediaAdapter } from './media-adapter';

/**
 * Returns the master time (ADR 0003), updated on every adapter `time` event. The converted value
 * is what is stored: right after an angle switch the old one is still a correct master time,
 * whereas an old media time combined with the new offset would jump.
 * `adapterEpoch` bumps when the adapter instance is (re)created.
 */
export function useMediaClock(
  adapterRef: RefObject<MediaAdapter | null>,
  offsetMs: number,
  adapterEpoch: number,
): number {
  const [currentMs, setCurrentMs] = useState(0);

  useEffect(() => {
    const adapter = adapterRef.current;
    if (!adapter) {
      setCurrentMs(0);
      return;
    }
    const sync = (): void => {
      const mediaMs = Math.round(adapter.currentTimeSec() * 1000);
      // An angle that started earlier than the main video has a picture before time 0.
      setCurrentMs(Math.max(0, sourceToMasterMs(mediaMs, { offsetMs })));
    };
    const off = adapter.subscribe('time', sync);
    sync();
    return off;
  }, [adapterRef, offsetMs, adapterEpoch]);

  return currentMs;
}
