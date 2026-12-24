// SPDX-License-Identifier: GPL-3.0-only
// SYNC-4: yellow diamonds with an icon in the top lane of the timeline (DESIGN.md §4).
import { formatTimecode, msToX, type MilestoneType, type TimelineView } from '@ofa/core';
import {
  ArrowLeftRight,
  Flag,
  Goal,
  Play,
  Square,
  SquareX,
  Target,
  type LucideIcon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useTaggingSession } from '../tag/tagging-context';
import { keepButtonKeys } from './keep-button-keys';
import { useMilestones } from './milestone-context';
import { milestoneText } from './milestone-text';

const ICONS: Record<MilestoneType, LucideIcon> = {
  kickoff_1h: Play,
  end_1h: Flag,
  kickoff_2h: Play,
  end_2h: Flag,
  kickoff_et1: Play,
  end_et1: Flag,
  kickoff_et2: Play,
  end_et2: Flag,
  penalties_start: Target,
  goal: Goal,
  card_yellow: Square,
  card_red: SquareX,
  substitution: ArrowLeftRight,
};

/** The width of a mark, so none covers its neighbour. */
const SAME_TIME_PX = 32;

export function MilestoneLane({
  view,
  widthPx,
}: {
  view: TimelineView;
  widthPx: number;
}): React.JSX.Element {
  const { t } = useTranslation();
  const { squad } = useTaggingSession();
  const { milestones, home, away, edit } = useMilestones();
  return (
    <div
      className="relative flex h-8 items-center overflow-hidden border-b border-border bg-surface-1 px-2"
      data-testid="milestone-lane"
    >
      {milestones.length === 0 && (
        <span className="truncate text-2xs text-fg-faint">{t('timeline.noMilestones')}</span>
      )}
      {milestones.map((milestone, index) => {
        // Marks at the same moment stand side by side; zooming could never separate them.
        const first = milestones.findIndex((other) => other.tMs === milestone.tMs);
        const x = msToX(milestone.tMs, view) + (index - first) * SAME_TIME_PX;
        if (x < 0 || x > widthPx) return null;
        const Icon = ICONS[milestone.type];
        const label = `${milestoneText(t, { home, away }, squad, milestone)} · ${formatTimecode(milestone.tMs)}`;
        return (
          <button
            key={milestone.id}
            type="button"
            className="absolute top-0 flex size-8 -translate-x-1/2 items-center justify-center rounded-sm hover:bg-surface-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
            style={{ left: x }}
            aria-label={label}
            title={label}
            data-testid="milestone-mark"
            data-type={milestone.type}
            onKeyDown={keepButtonKeys}
            onClick={() => {
              edit(milestone);
            }}
          >
            <span className="absolute size-4 rotate-45 bg-milestone" aria-hidden />
            <Icon className="relative size-3 text-bg" aria-hidden />
          </button>
        );
      })}
    </div>
  );
}
