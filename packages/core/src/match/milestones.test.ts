// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { maxMilestonePlayers, neighbourMilestone, nextPeriodMilestone } from './milestones';

describe('nextPeriodMilestone', () => {
  it('walks through the match and ignores events', () => {
    expect(nextPeriodMilestone([])).toBe('kickoff_1h');
    expect(nextPeriodMilestone([{ type: 'goal' }])).toBe('kickoff_1h');
    expect(nextPeriodMilestone([{ type: 'kickoff_1h' }, { type: 'goal' }])).toBe('end_1h');
    // A forgotten half-time whistle does not hold up the second half.
    expect(nextPeriodMilestone([{ type: 'kickoff_2h' }, { type: 'kickoff_1h' }])).toBe('end_2h');
    expect(nextPeriodMilestone([{ type: 'penalties_start' }])).toBeNull();
  });
});

describe('neighbourMilestone', () => {
  const marks = [{ tMs: 60_000 }, { tMs: 5_000 }, { tMs: 30_000 }];

  it('finds the next and the previous one in any order', () => {
    expect(neighbourMilestone(marks, 0, 1)?.tMs).toBe(5_000);
    expect(neighbourMilestone(marks, 5_000, 1)?.tMs).toBe(30_000);
    expect(neighbourMilestone(marks, 60_000, 1)).toBeNull();
    expect(neighbourMilestone(marks, 40_000, -1)?.tMs).toBe(30_000);
    expect(neighbourMilestone(marks, 5_000, -1)).toBeNull();
  });

  it('gets past the mark it just jumped to while playing', () => {
    expect(neighbourMilestone(marks, 30_800, -1)?.tMs).toBe(5_000);
  });
});

it('knows how many players an event names', () => {
  expect(maxMilestonePlayers('kickoff_1h')).toBe(0);
  expect(maxMilestonePlayers('goal')).toBe(1);
  expect(maxMilestonePlayers('substitution')).toBe(2);
});
