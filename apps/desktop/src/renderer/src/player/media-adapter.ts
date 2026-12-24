// SPDX-License-Identifier: GPL-3.0-only
// Playback surface shared by the HTML <video> path and (later) the YouTube iframe path.

export const MEDIA_ADAPTER_EVENTS = ['play', 'pause', 'ended', 'time', 'ready', 'error'] as const;
export type MediaAdapterEvent = (typeof MEDIA_ADAPTER_EVENTS)[number];

export interface MediaAdapter {
  currentTimeSec(): number;
  durationSec(): number;
  /**
   * Safe live playback edge in seconds (hls.js `liveSyncPosition` or the seekable end).
   * Absent on adapters that are not live HLS.
   */
  liveEdgeSec?(): number;
  /** Finite end of the seekable window in seconds, or 0 when unknown. */
  seekableEndSec?(): number;
  readonly paused: boolean;
  play(): Promise<void>;
  pause(): void;
  seek(sec: number): void;
  setRate(rate: number): void;
  subscribe(event: MediaAdapterEvent, cb: () => void): () => void;
  destroy(): void;
}
