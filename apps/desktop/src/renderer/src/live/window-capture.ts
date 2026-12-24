// SPDX-License-Identifier: GPL-3.0-only
// Pure helpers for the window-capture picker and its entry points.
import type { CaptureWindow, WebstreamStatus } from '@ofa/ipc';

/**
 * Ids change with every list call, so only the web-stream window can be found again. Null
 * `previous` means nothing was selected yet; the web-stream window is then preselected.
 */
export function reselectWindow(
  previous: CaptureWindow | null,
  windows: readonly CaptureWindow[],
): string | null {
  if (previous && !previous.isWebstream) return null;
  return windows.find((w) => w.isWebstream)?.id ?? null;
}

/** Offer window capture when the web-stream page has nothing that can be recorded directly. */
export function showCaptureFallback(status: Pick<WebstreamStatus, 'open' | 'streams'>): boolean {
  return status.streams.some((s) => s.drm) || (status.open && status.streams.length === 0);
}
