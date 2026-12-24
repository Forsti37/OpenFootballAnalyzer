// SPDX-License-Identifier: GPL-3.0-only
// SYNC-4: milestones of the open project, the M menu and the jump hotkeys.
import { neighbourMilestone, type KeymapOverrides } from '@ofa/core';
import type { MilestoneUpdate } from '@ofa/ipc';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useHotkeys } from '../hotkeys/use-hotkeys';
import { useMatch } from '../match/match-context';
import { usePlayerController } from '../player/use-player-controller';
import { useTaggingSession } from '../tag/tagging-context';
import { MilestoneContext, type MilestonePanel } from './milestone-context';
import { choosePlayer, chooseTeam, chooseType, type MilestoneFlow } from './milestone-flow';
import { milestoneText } from './milestone-text';

export function MilestoneProvider({
  keymap,
  projectPath,
  children,
}: {
  keymap: KeymapOverrides;
  projectPath: string;
  children: ReactNode;
}): React.JSX.Element {
  const { t } = useTranslation();
  const { active, currentMs, seekToMs } = usePlayerController();
  const { readOnly, squad, notify } = useTaggingSession();
  const { state, refresh, updateMilestone } = useMatch();
  const [panel, setPanel] = useState<MilestonePanel | null>(null);
  const [failed, setFailed] = useState(false);
  // Another project was opened: an open menu still holds a time of the previous match.
  const [shownPath, setShownPath] = useState(projectPath);
  if (shownPath !== projectPath) {
    setShownPath(projectPath);
    setPanel(null);
  }

  /**
   * A second Enter must not save a second goal. Held until the panel is really gone, not just
   * until main has answered: the old step still takes keys in between.
   */
  const saving = useRef(false);
  useEffect(() => {
    saving.current = false;
  }, [panel]);

  const show = (next: MilestonePanel | null): void => {
    setFailed(false);
    setPanel(next);
  };

  const advance = async (next: MilestoneFlow, editId: string | undefined): Promise<void> => {
    if (next.step !== 'done') {
      show({ ...next, ...(editId === undefined ? {} : { editId }) });
      return;
    }
    if (saving.current) return;
    saving.current = true;
    const { milestone } = next;
    try {
      const result =
        editId === undefined
          ? await window.ofa.milestones.create(milestone)
          : await window.ofa.milestones.update({
              id: editId,
              playerIds: milestone.playerIds,
              ...(milestone.team ? { team: milestone.team } : {}),
            });
      if (result.ok) {
        notify(milestoneText(t, state, squad, result.milestone));
        show(null);
        refresh();
        return;
      }
    } catch {
      // Shown below like a refusal.
    }
    saving.current = false;
    setFailed(true);
  };

  const update = async (input: MilestoneUpdate): Promise<void> => {
    if (input.tMs !== undefined) seekToMs(input.tMs);
    setFailed(!(await updateMilestone(input)));
  };

  const jump = (direction: -1 | 1): void => {
    const target = neighbourMilestone(state.milestones, currentMs, direction);
    if (!target) return;
    seekToMs(target.tMs);
    notify(milestoneText(t, state, squad, target), { undo: false });
  };

  useHotkeys({
    overrides: keymap,
    activeScopes: ['player', 'tagging'],
    handlers: {
      'tagging.milestoneMenu': () => {
        if (active && !readOnly) show({ step: 'type', tMs: currentMs });
      },
      'player.previousMilestone': () => {
        jump(-1);
      },
      'player.nextMilestone': () => {
        jump(1);
      },
    },
  });

  const editId = panel && 'editId' in panel ? panel.editId : undefined;
  return (
    <MilestoneContext.Provider
      value={{
        ...state,
        // Undone or deleted meanwhile: nothing left to edit.
        panel:
          panel?.step === 'edit' && !state.milestones.some(({ id }) => id === panel.id)
            ? null
            : panel,
        failed,
        pickType: (type) => {
          if (panel?.step === 'type') void advance(chooseType(panel.tMs, type), undefined);
        },
        pickTeam: (team) => {
          if (panel?.step !== 'team') return;
          const hasSquad = team === state.ownSide && squad.length > 0;
          void advance(chooseTeam(panel, team, hasSquad), editId);
        },
        pickPlayer: (playerId) => {
          if (panel?.step === 'player') void advance(choosePlayer(panel, playerId), editId);
        },
        edit: (milestone) => {
          seekToMs(milestone.tMs);
          if (!readOnly) show({ step: 'edit', id: milestone.id });
        },
        changePlayers: ({ id, type, tMs }) => {
          show({ step: 'team', type, tMs, editId: id });
        },
        update,
        remove: async (id) => {
          const result = await window.ofa.milestones.delete(id);
          if (!result.ok) {
            setFailed(true);
            return;
          }
          show(null);
          refresh();
        },
        close: () => {
          show(null);
        },
      }}
    >
      {children}
    </MilestoneContext.Provider>
  );
}
