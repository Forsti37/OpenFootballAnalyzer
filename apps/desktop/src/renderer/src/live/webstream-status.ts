// SPDX-License-Identifier: GPL-3.0-only
// Pure helpers for the web-stream panel (polling decision, selection, labels).
import type { WebstreamRecordResult, WebstreamStatus, WebstreamStream } from '@ofa/ipc';

/** Poll while the web window is open; a closed window needs no further polling. */
export function needsWebstreamPolling(status: WebstreamStatus | null): boolean {
  return status?.open ?? false;
}

/** The panel is shown while the window is open or streams are still listed. */
export function isPanelVisible(status: WebstreamStatus | null): boolean {
  return status !== null && (status.open || status.streams.length > 0);
}

export interface SelectionState {
  selected: ReadonlySet<string>;
  /** Stream ids already seen: a stream is only preselected the first time it appears. */
  known: ReadonlySet<string>;
}

/**
 * Next selection for a new stream list: vanished ids are dropped, `best` non-DRM streams are
 * preselected once when they first appear, and later user changes are never overridden.
 */
export function nextSelection(prev: SelectionState, streams: WebstreamStream[]): SelectionState {
  const ids = new Set(streams.map((s) => s.id));
  const selected = new Set([...prev.selected].filter((id) => ids.has(id)));
  const known = new Set<string>();
  for (const stream of streams) {
    known.add(stream.id);
    if (!prev.known.has(stream.id) && stream.best && !stream.drm) selected.add(stream.id);
  }
  return { selected, known };
}

/** "1080p · 5.0 Mbit/s" built from the structured fields; empty if nothing is known. */
export function formatStreamQuality(stream: WebstreamStream): string {
  const parts: string[] = [];
  if (stream.height !== null) parts.push(`${String(stream.height)}p`);
  if (stream.bandwidth !== null) parts.push(`${(stream.bandwidth / 1_000_000).toFixed(1)} Mbit/s`);
  return parts.join(' · ');
}

/** Streams of a successful record call that could not be started (0 = all fine). */
export function failedStreamCount(result: WebstreamRecordResult): number {
  return result.ok ? result.failed : 0;
}
