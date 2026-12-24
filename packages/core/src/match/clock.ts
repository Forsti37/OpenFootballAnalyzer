// SPDX-License-Identifier: GPL-3.0-only
// SYNC-5/6: match time and score, derived from milestones. Never stored (ADR 0003).
import type { MatchSide, MilestoneType } from './milestones';

export const MATCH_PERIODS = ['1H', '2H', 'ET1', 'ET2', 'PEN'] as const;
export type MatchPeriod = (typeof MATCH_PERIODS)[number];

export const PERIOD_MINUTES = { min: 5, max: 60, default: 45 } as const;
const EXTRA_TIME_MINUTES = 15;

const MARKS: Record<MatchPeriod, { start: MilestoneType; end: MilestoneType | null }> = {
  '1H': { start: 'kickoff_1h', end: 'end_1h' },
  '2H': { start: 'kickoff_2h', end: 'end_2h' },
  ET1: { start: 'kickoff_et1', end: 'end_et1' },
  ET2: { start: 'kickoff_et2', end: 'end_et2' },
  PEN: { start: 'penalties_start', end: null },
};

export interface MatchClockInput {
  milestones: readonly { type: MilestoneType; tMs: number; team: MatchSide | null }[];
  /** Length of a half. Extra time always has 2 x 15 minutes. */
  periodMinutes: number;
  /** LIVE-5: real time a recording is missing. The match went on meanwhile. Null = still open. */
  gaps?: readonly { atMs: number; lostMs: number | null }[];
}

export interface MatchTime {
  period: MatchPeriod;
  /** The running minute as in football (22:30 is the 23rd); null in the penalty shoot-out. */
  minute: number | null;
  /** Minutes of stoppage time, 0 during regular time. */
  added: number;
}

export interface MatchScore {
  home: number;
  away: number;
  /** Null before the penalty shoot-out; its goals do not count for the score. */
  penalties: { home: number; away: number } | null;
}

export interface MatchClock {
  /** The periods with a kick-off, in match order. */
  periods: readonly MatchPeriod[];
  /** Null before the match, in breaks and after the end. */
  periodAt: (ms: number) => MatchPeriod | null;
  timeAt: (ms: number) => MatchTime | null;
  /** Why there is no match time at this moment; null while a period runs. */
  stoppedAt: (ms: number) => 'before' | 'break' | 'end' | null;
  scoreAt: (ms: number) => MatchScore;
  /**
   * The moment that places a tag in the match. With its lead time a tag may start before the
   * kick-off it belongs to, in the break or, without an end mark, in the period before.
   */
  momentOf: (tag: { startMs: number; endMs: number }) => number;
}

export function createMatchClock({
  milestones,
  periodMinutes,
  gaps = [],
}: MatchClockInput): MatchClock {
  const at = (type: MilestoneType | null): number | undefined =>
    milestones.find((item) => item.type === type)?.tMs;

  const starts = MATCH_PERIODS.flatMap((period) => {
    const startMs = at(MARKS[period].start);
    return startMs === undefined ? [] : [{ period, startMs }];
  });
  const spans = starts.map(({ period, startMs }) => {
    // Without an end mark the period runs until the next kick-off, or on.
    const ends = [at(MARKS[period].end), ...starts.map((other) => other.startMs)].filter(
      (ms): ms is number => ms !== undefined && ms > startMs,
    );
    return { period, startMs, endMs: Math.min(...ends, Number.POSITIVE_INFINITY) };
  });
  const byStart = [...spans].sort((a, b) => a.startMs - b.startMs);
  const spanAt = (ms: number) =>
    byStart.filter((span) => ms >= span.startMs && ms <= span.endMs).at(-1);

  const penaltiesMs = at(MARKS.PEN.start);
  const goals = milestones.filter((item) => item.type === 'goal');
  const count = (fromMs: number, toMs: number): { home: number; away: number } => {
    const scored = goals.filter((goal) => goal.tMs >= fromMs && goal.tMs <= toMs);
    return {
      home: scored.filter((goal) => goal.team === 'home').length,
      away: scored.filter((goal) => goal.team === 'away').length,
    };
  };

  return {
    periods: starts.map(({ period }) => period),
    periodAt: (ms) => spanAt(ms)?.period ?? null,
    momentOf: ({ startMs, endMs }) =>
      byStart.filter((span) => span.startMs > startMs && span.startMs <= endMs).at(-1)?.startMs ??
      startMs,

    timeAt: (ms) => {
      const span = spanAt(ms);
      if (!span) return null;
      const { period, startMs } = span;
      if (period === 'PEN') return { period, minute: null, added: 0 };
      const lostMs = gaps
        .filter((gap) => gap.atMs > startMs && gap.atMs <= ms)
        .reduce((sum, gap) => sum + (gap.lostMs ?? 0), 0);
      const running = Math.floor((ms - startMs + lostMs) / 60_000) + 1;
      const length = period === '1H' || period === '2H' ? periodMinutes : EXTRA_TIME_MINUTES;
      const before = {
        '1H': 0,
        '2H': periodMinutes,
        ET1: 2 * periodMinutes,
        ET2: 2 * periodMinutes + EXTRA_TIME_MINUTES,
      }[period];
      return {
        period,
        minute: before + Math.min(running, length),
        added: Math.max(0, running - length),
      };
    },

    stoppedAt: (ms) => {
      if (spanAt(ms)) return null;
      const last = byStart.filter((span) => span.startMs <= ms).at(-1);
      if (!last) return 'before';
      const goesOn = byStart.some((span) => span.startMs > ms);
      // After the first half and in the middle of extra time there is always more to come.
      return goesOn || last.period === '1H' || last.period === 'ET1' ? 'break' : 'end';
    },

    scoreAt: (ms) =>
      penaltiesMs === undefined || ms < penaltiesMs
        ? { ...count(0, ms), penalties: null }
        : { ...count(0, penaltiesMs - 1), penalties: count(penaltiesMs, ms) },
  };
}

/** `23'`, `45+2'`; null in the penalty shoot-out. */
export function formatMatchTime({ minute, added }: MatchTime): string | null {
  if (minute === null) return null;
  return added > 0 ? `${String(minute)}+${String(added)}'` : `${String(minute)}'`;
}

export function tagMatchTime(
  clock: Pick<MatchClock, 'timeAt' | 'momentOf'>,
  tag: { startMs: number; endMs: number },
): MatchTime | null {
  return clock.timeAt(clock.momentOf(tag));
}
