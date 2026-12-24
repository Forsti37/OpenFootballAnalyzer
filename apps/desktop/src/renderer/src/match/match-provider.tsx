// SPDX-License-Identifier: GPL-3.0-only
// Milestones of the open project and the match clock derived from them. Above the tagging session,
// whose filter needs the periods.
import { createMatchClock, PERIOD_MINUTES } from '@ofa/core';
import type { LiveGap, MilestoneState, MilestoneUpdate } from '@ofa/ipc';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLiveStatus } from '../live/use-live-status';
import { usePlayerController } from '../player/use-player-controller';
import { MatchContext, type MatchValue } from './match-context';

const NOTHING: MilestoneState = {
  milestones: [],
  home: null,
  away: null,
  ownSide: null,
  periodMinutes: PERIOD_MINUTES.default,
};

export function MatchProvider({
  projectPath,
  children,
}: {
  projectPath: string;
  children: ReactNode;
}): React.JSX.Element {
  const { sources } = usePlayerController();
  const liveStatus = useLiveStatus();
  const [state, setState] = useState<MilestoneState>(NOTHING);
  const [shownPath, setShownPath] = useState(projectPath);
  if (shownPath !== projectPath) {
    setShownPath(projectPath);
    setState(NOTHING);
  }

  /** Changes on their way to main: until they are back, only the local state is current. */
  const updates = useRef(0);
  const requests = useRef(0);
  const refresh = useCallback((): void => {
    requests.current += 1;
    const request = requests.current;
    void window.ofa.milestones.state().then((next) => {
      if (updates.current > 0 || request !== requests.current) return;
      // Most history changes are tags. The same object keeps clock, filter and list as they are.
      setState((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
    });
  }, []);
  // Every change, also undo and redo, comes back through the history.
  useEffect(() => {
    refresh();
    return window.ofa.edit.onHistoryChange(refresh);
  }, [refresh, projectPath]);

  const updateMilestone = useCallback(
    async (input: MilestoneUpdate): Promise<boolean> => {
      const { tMs } = input;
      if (tMs !== undefined) {
        // At once, so that fast presses add up.
        setState((current) => ({
          ...current,
          milestones: current.milestones.map((item) =>
            item.id === input.id ? { ...item, tMs } : item,
          ),
        }));
      }
      updates.current += 1;
      try {
        return (await window.ofa.milestones.update(input)).ok;
      } catch {
        return false;
      } finally {
        updates.current -= 1;
        refresh();
      }
    },
    [refresh],
  );

  const setPeriodMinutes = useCallback(
    async (minutes: number): Promise<boolean> => {
      try {
        return (await window.ofa.milestones.setPeriodMinutes(minutes)).ok;
      } catch {
        return false;
      } finally {
        refresh();
      }
    },
    [refresh],
  );

  // The live status is a new object every second; the clock must only change with the gaps, or
  // filter and tag list would be rebuilt all the time. The main video's own time is master time.
  const mainId = sources.find((source) => source.isPrimary)?.id;
  const gapsKey = JSON.stringify(
    liveStatus?.recordings.find((recording) => recording.sourceId === mainId)?.gaps ?? [],
  );
  const { milestones, periodMinutes } = state;
  const clock = useMemo(
    () => createMatchClock({ milestones, periodMinutes, gaps: JSON.parse(gapsKey) as LiveGap[] }),
    [milestones, periodMinutes, gapsKey],
  );

  const value = useMemo<MatchValue>(
    () => ({ state, clock, refresh, updateMilestone, setPeriodMinutes }),
    [state, clock, refresh, updateMilestone, setPeriodMinutes],
  );
  return <MatchContext.Provider value={value}>{children}</MatchContext.Provider>;
}
