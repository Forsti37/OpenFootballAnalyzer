// SPDX-License-Identifier: GPL-3.0-only
// SYNC-4: kick-offs, period ends, goals, cards and substitutions on the master timeline.

/** In match order. Each exists at most once per match. */
export const PERIOD_MILESTONES = [
  'kickoff_1h',
  'end_1h',
  'kickoff_2h',
  'end_2h',
  'kickoff_et1',
  'end_et1',
  'kickoff_et2',
  'end_et2',
  'penalties_start',
] as const;
/** Belong to a team and can happen any number of times. */
export const EVENT_MILESTONES = ['goal', 'card_yellow', 'card_red', 'substitution'] as const;
export const MILESTONE_TYPES = [...PERIOD_MILESTONES, ...EVENT_MILESTONES] as const;
export const MATCH_SIDES = ['home', 'away'] as const;

export type PeriodMilestone = (typeof PERIOD_MILESTONES)[number];
export type EventMilestone = (typeof EVENT_MILESTONES)[number];
export type MilestoneType = (typeof MILESTONE_TYPES)[number];
export type MatchSide = (typeof MATCH_SIDES)[number];

export function isPeriodMilestone(type: MilestoneType): type is PeriodMilestone {
  return PERIOD_MILESTONES.some((period) => period === type);
}

/** How many players an event can name: a substitution is player out, player in. */
export function maxMilestonePlayers(type: MilestoneType): 0 | 1 | 2 {
  if (isPeriodMilestone(type)) return 0;
  return type === 'substitution' ? 2 : 1;
}

/** The first period mark after the latest one set, null after the last. */
export function nextPeriodMilestone(
  milestones: readonly { type: MilestoneType }[],
): PeriodMilestone | null {
  const last = Math.max(
    -1,
    ...milestones.map(({ type }) => PERIOD_MILESTONES.findIndex((period) => period === type)),
  );
  return PERIOD_MILESTONES[last + 1] ?? null;
}

/** While playing, "previous" must get past the mark that was just jumped to. */
const PREVIOUS_GRACE_MS = 1000;

/** The mark to jump to from `ms`, null at either end. */
export function neighbourMilestone<T extends { tMs: number }>(
  milestones: readonly T[],
  ms: number,
  direction: -1 | 1,
): T | null {
  const sorted = [...milestones].sort((a, b) => a.tMs - b.tMs);
  if (direction === 1) return sorted.find((item) => item.tMs > ms) ?? null;
  const before = sorted.filter((item) => item.tMs < ms - PREVIOUS_GRACE_MS);
  return before[before.length - 1] ?? null;
}
