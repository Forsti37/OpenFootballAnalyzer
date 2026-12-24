// SPDX-License-Identifier: GPL-3.0-only
// Shared live-status store: one poll loop (1 s) while any recording is active.
import type { LiveStatus } from '@ofa/ipc';
import { useSyncExternalStore } from 'react';
import { needsPolling, newlyFinished } from './live-status';

const POLL_MS = 1000;

let current: LiveStatus | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let inflight = false;
/** A refresh was requested while one was in flight: fetch again once it finishes. */
let dirty = false;
const listeners = new Set<() => void>();
const finishedListeners = new Set<(sourceIds: string[]) => void>();

function emit(): void {
  for (const cb of listeners) cb();
}

function schedule(): void {
  if (timer !== null || listeners.size === 0 || !needsPolling(current)) return;
  timer = setTimeout(() => {
    timer = null;
    void refreshLiveStatus();
  }, POLL_MS);
}

/** One status fetch; re-arms the poll loop while a recording is active. */
export async function refreshLiveStatus(): Promise<void> {
  if (inflight) {
    dirty = true;
    return;
  }
  inflight = true;
  try {
    const next = await window.ofa.live.status();
    const finished = newlyFinished(current, next);
    current = next;
    emit();
    if (finished.length > 0) {
      const ids = finished.map((r) => r.sourceId);
      for (const cb of finishedListeners) cb(ids);
    }
  } catch {
    // A failed poll keeps the last known state; the next tick retries.
  } finally {
    inflight = false;
    if (dirty) {
      // e.g. live.start finished while an older poll was running: its answer predates the start.
      dirty = false;
      void refreshLiveStatus();
    } else {
      schedule();
    }
  }
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  // Always refetch on (re)subscribe: the project may have changed since the last poll.
  void refreshLiveStatus();
  return () => {
    listeners.delete(cb);
    if (listeners.size === 0 && timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };
}

export function useLiveStatus(): LiveStatus | null {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
}

/** Called when a recording leaves recording/stopping/finalizing (e.g. to reload sources). */
export function onLiveRecordingsFinished(cb: (sourceIds: string[]) => void): () => void {
  finishedListeners.add(cb);
  return () => {
    finishedListeners.delete(cb);
  };
}

/** Test helper. */
export function resetLiveStatusForTests(): void {
  current = null;
  if (timer !== null) clearTimeout(timer);
  timer = null;
  inflight = false;
  dirty = false;
}
