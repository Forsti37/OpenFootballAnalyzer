// SPDX-License-Identifier: GPL-3.0-only
// M6 SYNC-2: first guess for the offset of a camera whose recording starts while the main
// video is itself still being recorded. All inputs are wall-clock milliseconds.

export interface LiveOffsetInput {
  /** Start of the new recording. */
  startedAt: number;
  /** Start of the main video's recording. */
  mainStartedAt: number;
  /** Stretches the main recording has no media for; `lostUntil` null = still lost. */
  mainGaps: readonly { lostFrom: number; lostUntil: number | null }[];
  /** Larger results are not believable and give 0. */
  maxOffsetMs: number;
}

/**
 * Where the new recording starts on the master timeline. The master time is the main video's
 * media time, so what the main recording lost in gaps does not count.
 */
export function estimateLiveOffsetMs(input: LiveOffsetInput): number {
  const { startedAt, mainStartedAt, mainGaps, maxOffsetMs } = input;
  const lost = mainGaps.reduce((sum, gap) => {
    const until = Math.min(gap.lostUntil ?? startedAt, startedAt);
    return sum + Math.max(0, until - Math.max(gap.lostFrom, mainStartedAt));
  }, 0);
  const offset = Math.round(startedAt - mainStartedAt - lost);
  return offset > 0 && offset <= maxOffsetMs ? offset : 0;
}
