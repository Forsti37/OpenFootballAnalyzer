// SPDX-License-Identifier: GPL-3.0-only
import type { MatchSide, MilestoneType } from '@ofa/core';
import type { MilestoneDto, MilestoneState, MilestoneUpdate } from '@ofa/ipc';
import { createContext, useContext } from 'react';
import type { MilestoneFlow } from './milestone-flow';

/** `editId`: the players of this milestone are chosen again. */
export type MilestonePanel =
  (Exclude<MilestoneFlow, { step: 'done' }> & { editId?: string }) | { step: 'edit'; id: string };

export interface MilestoneValue extends MilestoneState {
  panel: MilestonePanel | null;
  /** The last save was refused; the panel stays open. */
  failed: boolean;
  pickType: (type: MilestoneType) => void;
  pickTeam: (team: MatchSide) => void;
  pickPlayer: (playerId: string | null) => void;
  /** Opens a milestone for changing and moves the playhead there. */
  edit: (milestone: MilestoneDto) => void;
  changePlayers: (milestone: MilestoneDto) => void;
  update: (input: MilestoneUpdate) => Promise<void>;
  remove: (id: string) => Promise<void>;
  close: () => void;
}

export const MilestoneContext = createContext<MilestoneValue | null>(null);

export function useMilestones(): MilestoneValue {
  const value = useContext(MilestoneContext);
  if (!value) throw new Error('useMilestones requires MilestoneProvider');
  return value;
}
