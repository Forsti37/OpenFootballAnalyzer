// SPDX-License-Identifier: GPL-3.0-only
// M5 LIVE-5: when to try a lost live stream again.

const DELAYS_MS = [1000, 2000, 5000, 10_000] as const;
const MAX_DELAY_MS = 15_000;

/** A recording without progress for this long counts as lost (ffmpeg can hang silently). */
export const LIVE_STALL_MS = 20_000;

/** Wait before reconnect attempt `attempt` (0-based). */
export function reconnectDelayMs(attempt: number): number {
  return DELAYS_MS[attempt] ?? MAX_DELAY_MS;
}
