// SPDX-License-Identifier: GPL-3.0-only
// Remembers a window recording that started without the requested PC sound, so the notice
// survives the picker dialog.
import { useSyncExternalStore } from 'react';

let silentSourceId: string | null = null;
const listeners = new Set<() => void>();

export function setSilentCapture(sourceId: string | null): void {
  silentSourceId = sourceId;
  for (const cb of listeners) cb();
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function useSilentCapture(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => silentSourceId,
    () => null,
  );
}
