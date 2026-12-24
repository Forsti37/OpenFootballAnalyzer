// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { choosePlayer, chooseTeam, chooseType, type MilestoneFlow } from './milestone-flow';

const at = 61_000;
const teamStep = (type: 'goal' | 'substitution') => {
  const flow = chooseType(at, type);
  if (flow.step !== 'team') throw new Error('expected the team step');
  return flow;
};
const playerStep = (flow: MilestoneFlow) => {
  if (flow.step !== 'player') throw new Error('expected the player step');
  return flow;
};

describe('milestone flow', () => {
  it('saves a kick-off at once', () => {
    expect(chooseType(at, 'kickoff_1h')).toEqual({
      step: 'done',
      milestone: { type: 'kickoff_1h', tMs: at, team: null, playerIds: [] },
    });
  });

  it('goal: team, then scorer or nobody', () => {
    const flow = playerStep(chooseTeam(teamStep('goal'), 'home', true));
    expect(choosePlayer(flow, 'p9')).toEqual({
      step: 'done',
      milestone: { type: 'goal', tMs: at, team: 'home', playerIds: ['p9'] },
    });
    expect(choosePlayer(flow, null)).toMatchObject({ milestone: { playerIds: [] } });
  });

  it('saves at once for a side without a known squad', () => {
    expect(chooseTeam(teamStep('goal'), 'away', false)).toEqual({
      step: 'done',
      milestone: { type: 'goal', tMs: at, team: 'away', playerIds: [] },
    });
  });

  it('substitution: out, then in; either may stay open', () => {
    const first = playerStep(chooseTeam(teamStep('substitution'), 'home', true));
    const second = playerStep(choosePlayer(first, 'p7'));
    expect(choosePlayer(second, 'p14')).toMatchObject({
      milestone: { playerIds: ['p7', 'p14'] },
    });
    expect(choosePlayer(second, null)).toMatchObject({ milestone: { playerIds: ['p7'] } });
  });
});
