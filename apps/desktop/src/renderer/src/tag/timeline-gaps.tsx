// SPDX-License-Identifier: GPL-3.0-only
// LIVE-5 gap markers: a line across the lanes where a live recording is missing real time.
// The label sits in the milestone lane, so tags below stay clickable and draggable.
import { formatTimecode, msToX, type TimelineView } from '@ofa/core';
import type { LiveGap } from '@ofa/ipc';
import { useTranslation } from 'react-i18next';
import { formatElapsed } from '../live/live-status';

/** Closer to the right edge than this, the label opens to the left of its line. */
const LABEL_FLIP_PX = 96;

export interface TimelineGapsProps {
  gaps: readonly LiveGap[];
  view: TimelineView;
  widthPx: number;
  onSeek: (ms: number) => void;
}

export function TimelineGaps({
  gaps,
  view,
  widthPx,
  onSeek,
}: TimelineGapsProps): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <>
      {gaps.map((gap, index) => {
        const x = msToX(gap.atMs, view);
        if (x < 0 || x > widthPx) return null;
        const text =
          gap.lostMs === null
            ? t('live.gap.open')
            : t('live.gap.label', { duration: formatElapsed(gap.lostMs) });
        const description = t('live.gap.aria', {
          gap: text,
          position: formatTimecode(gap.atMs),
        });
        return (
          <div
            key={`${String(gap.atMs)}-${String(index)}`}
            className="pointer-events-none absolute inset-y-0"
            style={{ left: x }}
          >
            <div className="absolute inset-y-0 w-px bg-fg-muted" aria-hidden />
            <button
              type="button"
              className={`pointer-events-auto absolute top-0 h-8 min-w-8 rounded-sm px-1 font-mono text-2xs whitespace-nowrap text-fg-muted tabular-nums hover:bg-surface-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent ${
                x > widthPx - LABEL_FLIP_PX ? 'right-0' : 'left-0'
              }`}
              data-testid="timeline-gap"
              aria-label={description}
              title={description}
              onClick={() => {
                onSeek(gap.atMs);
              }}
            >
              {text}
            </button>
          </div>
        );
      })}
    </>
  );
}
