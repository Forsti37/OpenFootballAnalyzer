// SPDX-License-Identifier: GPL-3.0-only
import type { MatchClock } from '@ofa/core';
import type { MilestoneState, MilestoneUpdate } from '@ofa/ipc';
import { createContext, useContext } from 'react';

export interface MatchValue {
  state: MilestoneState;
  clock: MatchClock;
  refresh: () => void;
  /** Shows a new time at once. False when main refused the change. */
  updateMilestone: (input: MilestoneUpdate) => Promise<boolean>;
  setPeriodMinutes: (minutes: number) => Promise<boolean>;
}

export const MatchContext = createContext<MatchValue | null>(null);

export function useMatch(): MatchValue {
  const value = useContext(MatchContext);
  if (!value) throw new Error('useMatch requires MatchProvider');
  return value;
}

/** Exports can only count from the kick-off when it is set. */
export function useHasKickoff(): boolean {
  return useMatch().clock.periods.includes('1H');
}
