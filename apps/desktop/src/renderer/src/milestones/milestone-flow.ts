// SPDX-License-Identifier: GPL-3.0-only
// SYNC-4 menu steps as plain data: what → which team → which player. The time is fixed when the
// menu opens, so the choice may take as long as it needs.
import {
  isPeriodMilestone,
  maxMilestonePlayers,
  type MatchSide,
  type MilestoneType,
} from '@ofa/core';
import type { MilestoneCreate } from '@ofa/ipc';

export type MilestoneFlow =
  | { step: 'type'; tMs: number }
  | { step: 'team'; tMs: number; type: MilestoneType }
  | { step: 'player'; tMs: number; type: MilestoneType; team: MatchSide; playerIds: string[] }
  | { step: 'done'; milestone: MilestoneCreate };

export function chooseType(tMs: number, type: MilestoneType): MilestoneFlow {
  return isPeriodMilestone(type)
    ? { step: 'done', milestone: { type, tMs, team: null, playerIds: [] } }
    : { step: 'team', tMs, type };
}

/** Players can only be chosen for the side whose squad is known. */
export function chooseTeam(
  flow: Extract<MilestoneFlow, { step: 'team' }>,
  team: MatchSide,
  hasSquad: boolean,
): MilestoneFlow {
  const { tMs, type } = flow;
  return hasSquad
    ? { step: 'player', tMs, type, team, playerIds: [] }
    : { step: 'done', milestone: { type, tMs, team, playerIds: [] } };
}

/** Null = nobody (more); saves with the players chosen so far. */
export function choosePlayer(
  flow: Extract<MilestoneFlow, { step: 'player' }>,
  playerId: string | null,
): MilestoneFlow {
  const { tMs, type, team } = flow;
  const playerIds = playerId === null ? flow.playerIds : [...flow.playerIds, playerId];
  return playerId === null || playerIds.length >= maxMilestonePlayers(type)
    ? { step: 'done', milestone: { type, tMs, team, playerIds } }
    : { ...flow, playerIds };
}
