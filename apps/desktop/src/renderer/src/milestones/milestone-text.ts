// SPDX-License-Identifier: GPL-3.0-only
import type { MatchSide } from '@ofa/core';
import type { MilestoneDto, MilestoneState, PlayerSnapshot } from '@ofa/ipc';
import type { TFunction } from 'i18next';

export function sideName(
  t: TFunction,
  teams: Pick<MilestoneState, 'home' | 'away'>,
  side: MatchSide,
): string {
  const name = teams[side]?.name ?? '';
  return name === '' ? t(`milestone.side.${side}`) : name;
}

/** `Tor · Heim · #9`, for the lane, the panel and the toast. */
export function milestoneText(
  t: TFunction,
  teams: Pick<MilestoneState, 'home' | 'away'>,
  squad: readonly PlayerSnapshot[],
  { type, team, playerIds }: Pick<MilestoneDto, 'type' | 'team' | 'playerIds'>,
): string {
  const players = playerIds
    .map((id) => squad.find((player) => player.id === id))
    .filter((player) => player !== undefined)
    .map((player) => `#${String(player.number)}`);
  return [
    t(`milestone.type.${type}`),
    ...(team ? [sideName(t, teams, team)] : []),
    ...(players.length > 0 ? [players.join(' → ')] : []),
  ].join(' · ');
}
