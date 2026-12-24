// SPDX-License-Identifier: GPL-3.0-only
// Shared web-stream status store: polls every second while the web window is open.
import type { WebstreamStatus } from '@ofa/ipc';
import { useSyncExternalStore } from 'react';
import { needsWebstreamPolling } from './webstream-status';

const POLL_MS = 1000;

let current: WebstreamStatus | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let inflight = false;
/** A refresh was requested while one was in flight: fetch again once it finishes. */
let dirty = false;
const listeners = new Set<() => void>();

function emit(): void {
  for (const cb of listeners) cb();
}

function schedule(): void {
  if (timer !== null || listeners.size === 0 || !needsWebstreamPolling(current)) return;
  timer = setTimeout(() => {
    timer = null;
    void refreshWebstreamStatus();
  }, POLL_MS);
}

/** One status fetch; re-arms the poll loop while the web window is open. */
export async function refreshWebstreamStatus(): Promise<void> {
  if (inflight) {
    dirty = true;
    return;
  }
  inflight = true;
  try {
    current = await window.ofa.webstream.status();
    emit();
  } catch {
    // A failed poll keeps the last known state; the next tick retries.
  } finally {
    inflight = false;
    if (dirty) {
      // e.g. webstream.open finished while an older poll was running.
      dirty = false;
      void refreshWebstreamStatus();
    } else {
      schedule();
    }
  }
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  void refreshWebstreamStatus();
  return () => {
    listeners.delete(cb);
    if (listeners.size === 0 && timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };
}

export function useWebstreamStatus(): WebstreamStatus | null {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
}

/** Test helper. */
export function resetWebstreamStatusForTests(): void {
  current = null;
  if (timer !== null) clearTimeout(timer);
  timer = null;
  inflight = false;
  dirty = false;
}
