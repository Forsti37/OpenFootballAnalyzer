// SPDX-License-Identifier: GPL-3.0-only
// M5 LIVE-4: DVR helpers for a growing local HLS recording. Pure; times are master-timeline ms.

/** Avoids flickering between LIVE and `−00:02` at segment boundaries (hls.js liveSyncDurationCount). */
export const LIVE_EDGE_TOLERANCE_MS = 3_000;

export interface LiveDvrState {
  /** How far the playhead sits behind the live edge, never negative. */
  delayMs: number;
  /** True when the delay exceeds the live-edge tolerance. */
  behindLive: boolean;
}

/**
 * Delay of `positionMs` relative to the live edge. `behindLive` is false while the edge is
 * unknown (`liveEdgeMs <= 0`) so the UI does not flash a delay before the first segment.
 */
export function computeLiveDvrState(
  positionMs: number,
  liveEdgeMs: number,
  toleranceMs: number = LIVE_EDGE_TOLERANCE_MS,
): LiveDvrState {
  if (!Number.isFinite(positionMs) || !Number.isFinite(liveEdgeMs) || liveEdgeMs <= 0) {
    return { delayMs: 0, behindLive: false };
  }
  const delayMs = Math.max(0, Math.round(liveEdgeMs) - Math.round(positionMs));
  const tolerance = Number.isFinite(toleranceMs)
    ? Math.max(0, toleranceMs)
    : LIVE_EDGE_TOLERANCE_MS;
  return { delayMs, behindLive: delayMs > tolerance };
}

/**
 * Unicode minus delay for the transport badge: `−MM:SS`, or `−H:MM:SS` from one hour up.
 * Seconds are floored so the badge never claims more rewind than has actually happened.
 */
export function formatLiveDelay(delayMs: number): string {
  const total = Math.max(0, Math.floor((Number.isFinite(delayMs) ? delayMs : 0) / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (n: number): string => String(n).padStart(2, '0');
  const minus = '\u2212';
  return hours > 0
    ? `${minus}${String(hours)}:${pad(minutes)}:${pad(seconds)}`
    : `${minus}${pad(minutes)}:${pad(seconds)}`;
}

/**
 * Duration shown on the transport clock while a live recording grows. A finalised source
 * keeps its probed duration; otherwise the largest known live bound wins so the clock does
 * not sit at `00:00:00.00` during recording.
 */
export function resolveLiveDurationMs(
  sourceDurationMs: number,
  adapterDurationMs: number,
  liveEdgeMs: number,
  recordedDurationMs: number,
): number {
  if (sourceDurationMs > 0) return Math.round(sourceDurationMs);
  return Math.max(
    0,
    finiteMs(adapterDurationMs),
    finiteMs(liveEdgeMs),
    finiteMs(recordedDurationMs),
  );
}

function finiteMs(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}
