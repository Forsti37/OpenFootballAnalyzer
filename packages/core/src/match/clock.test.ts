// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { createMatchClock, formatMatchTime, tagMatchTime, type MatchClockInput } from './clock';
import type { MatchSide, MilestoneType } from './milestones';

const min = (minutes: number, seconds = 0): number => (minutes * 60 + seconds) * 1000;
const mark = (type: MilestoneType, tMs: number, team: MatchSide | null = null) => ({
  type,
  tMs,
  team,
});
/** Kick-off at 2:00 of the video, half-time 49:00 to 60:00. */
const match = [
  mark('kickoff_1h', min(2)),
  mark('end_1h', min(49)),
  mark('kickoff_2h', min(60)),
  mark('end_2h', min(109)),
];
const clockOf = (input: Partial<MatchClockInput> = {}) =>
  createMatchClock({ milestones: match, periodMinutes: 45, ...input });
const shown = (input: Partial<MatchClockInput>, ms: number): string | null => {
  const time = clockOf(input).timeAt(ms);
  return time && `${time.period} ${formatMatchTime(time) ?? ''}`.trim();
};

describe('match clock', () => {
  it.each([
    [min(2), "1H 1'"],
    [min(24, 30), "1H 23'"],
    [min(46, 59), "1H 45'"],
    [min(47), "1H 45+1'"],
    [min(48, 30), "1H 45+2'"],
    [min(60), "2H 46'"],
    [min(104, 59), "2H 90'"],
    [min(108, 30), "2H 90+4'"],
  ])('2 x 45: %i ms is %s', (ms, text) => {
    expect(shown({}, ms)).toBe(text);
  });

  it('2 x 35', () => {
    expect(shown({ periodMinutes: 35 }, min(38, 30))).toBe("1H 35+2'");
    expect(shown({ periodMinutes: 35 }, min(60))).toBe("2H 36'");
  });

  it('extra time and penalties', () => {
    const milestones = [
      ...match,
      mark('kickoff_et1', min(115)),
      mark('end_et1', min(131)),
      mark('kickoff_et2', min(132)),
      mark('penalties_start', min(150)),
    ];
    expect(shown({ milestones }, min(115))).toBe("ET1 91'");
    expect(shown({ milestones }, min(130, 30))).toBe("ET1 105+1'");
    expect(shown({ milestones }, min(132))).toBe("ET2 106'");
    // No end mark: the period runs until the next one starts.
    expect(shown({ milestones }, min(149))).toBe("ET2 120+3'");
    expect(shown({ milestones }, min(150))).toBe('PEN');
  });

  it('has no time before the match, at half-time and after the end', () => {
    const clock = clockOf();
    for (const [ms, stopped] of [
      [min(1), 'before'],
      [min(55), 'break'],
      [min(115), 'end'],
      [min(20), null],
    ] as const) {
      expect(clock.stoppedAt(ms)).toBe(stopped);
      expect(clock.timeAt(ms) === null).toBe(stopped !== null);
      expect(clock.periodAt(ms) === null).toBe(stopped !== null);
    }
    // Live at half-time: the second half is not known yet.
    expect(clockOf({ milestones: match.slice(0, 2) }).stoppedAt(min(55))).toBe('break');
  });

  it('works with missing or misplaced marks', () => {
    expect(clockOf({ milestones: [] }).periods).toEqual([]);
    expect(clockOf({ milestones: [] }).stoppedAt(0)).toBe('before');
    const secondOnly = { milestones: [mark('kickoff_2h', min(5))] };
    expect(shown(secondOnly, min(5))).toBe("2H 46'");
    // An end mark before its kick-off is ignored.
    const early = { milestones: [mark('kickoff_1h', min(5)), mark('end_1h', min(3))] };
    expect(shown(early, min(10))).toBe("1H 6'");
  });

  it('adds the time a recording is missing, only within its period', () => {
    const gaps = [
      { atMs: min(12), lostMs: min(3) },
      { atMs: min(70), lostMs: null },
    ];
    expect(shown({ gaps }, min(11, 59))).toBe("1H 10'");
    expect(shown({ gaps }, min(12))).toBe("1H 14'");
    expect(shown({ gaps }, min(71))).toBe("2H 57'");
  });

  it('counts goals up to the moment, penalties apart', () => {
    const milestones = [
      ...match,
      mark('goal', min(10), 'home'),
      mark('goal', min(70), 'away'),
      mark('card_red', min(71), 'away'),
      mark('penalties_start', min(120)),
      mark('goal', min(121), 'home'),
    ];
    const { scoreAt } = clockOf({ milestones });
    expect(scoreAt(min(9))).toEqual({ home: 0, away: 0, penalties: null });
    expect(scoreAt(min(10))).toEqual({ home: 1, away: 0, penalties: null });
    expect(scoreAt(min(119))).toEqual({ home: 1, away: 1, penalties: null });
    expect(scoreAt(min(125))).toEqual({ home: 1, away: 1, penalties: { home: 1, away: 0 } });
  });

  it('a tag with lead time belongs to the kick-off it runs into', () => {
    const clock = clockOf();
    expect(tagMatchTime(clock, { startMs: min(1, 57), endMs: min(2, 5) })).toMatchObject({
      period: '1H',
      minute: 1,
    });
    expect(tagMatchTime(clock, { startMs: min(0), endMs: min(1) })).toBeNull();
    // Also when the end of the first half was never marked.
    const open = clockOf({ milestones: match.filter(({ type }) => type !== 'end_1h') });
    const restart = { startMs: min(59, 57), endMs: min(60, 5) };
    expect(tagMatchTime(open, restart)).toMatchObject({ period: '2H', minute: 46 });
    expect(tagMatchTime(open, { startMs: min(30), endMs: min(31) })?.period).toBe('1H');
  });
});
