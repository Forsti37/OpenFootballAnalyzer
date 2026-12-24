// SPDX-License-Identifier: GPL-3.0-only
import type { UpdateStatus } from '@ofa/ipc';
import { useEffect, useState } from 'react';

/** Current update status; null until main has answered. */
export function useUpdateStatus(): UpdateStatus | null {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  useEffect(() => {
    let live = true;
    const stop = window.ofa.updates.onStatus(setStatus);
    window.ofa.updates.status().then(
      // A pushed status is newer than this answer.
      (initial) => {
        if (live) setStatus((current) => current ?? initial);
      },
      () => undefined,
    );
    return () => {
      live = false;
      stop();
    };
  }, []);
  return status;
}
