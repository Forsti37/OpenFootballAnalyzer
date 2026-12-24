// SPDX-License-Identifier: GPL-3.0-only
// TAG-10 time ruler: round-interval ticks in mono; pointer down/drag scrubs the playhead.
import { formatRulerTime, msToX, tickInterval, ticksInView, type TimelineView } from '@ofa/core';
import { useTranslation } from 'react-i18next';

export interface TimelineRulerProps {
  view: TimelineView;
  widthPx: number;
  durationMs: number;
  onScrubStart: (event: React.PointerEvent<HTMLElement>) => void;
}

export function TimelineRuler({
  view,
  widthPx,
  durationMs,
  onScrubStart,
}: TimelineRulerProps): React.JSX.Element {
  const { t } = useTranslation();
  const interval = tickInterval(view.msPerPx);
  return (
    <div
      className="relative h-8 cursor-col-resize touch-none overflow-hidden border-b border-border bg-surface-1 select-none"
      aria-label={t('timeline.ruler')}
      data-testid="timeline-ruler"
      onPointerDown={onScrubStart}
    >
      {ticksInView(view, widthPx, durationMs).map((ms) => (
        <div
          key={ms}
          className="absolute inset-y-0 border-l border-border pl-1 font-mono text-2xs leading-8 text-fg-muted tabular-nums"
          style={{ left: msToX(ms, view) }}
        >
          {formatRulerTime(ms, interval)}
        </div>
      ))}
    </div>
  );
}
