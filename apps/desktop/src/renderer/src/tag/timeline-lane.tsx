// SPDX-License-Identifier: GPL-3.0-only
// TAG-10 lane: the tags of one category as blocks in the lane colour. The selected tag gets
// trim handles; a drag previews locally and commits once on pointer-up (one undo step).
import {
  formatTimecode,
  msToX,
  tagsInView,
  trimTagEdge,
  type TagEdge,
  type TimelineView,
} from '@ofa/core';
import type { TagDto } from '@ofa/ipc';
import { memo, useState } from 'react';
import { useTranslation } from 'react-i18next';

export interface TimelineLaneProps {
  name: string;
  color: string;
  tags: TagDto[];
  view: TimelineView;
  widthPx: number;
  durationMs: number;
  playheadMs: number;
  selectedId: string | null;
  /** TAG-8: tags outside the active filter are dimmed, not hidden (context stays visible). */
  matchingIds: ReadonlySet<string> | null;
  readOnly: boolean;
  /** Only lanes with an open start/stop tag get the live playhead (fewer re-renders). */
  /** Converts a pointer clientX to master-timeline ms. */
  clientXToMs: (clientX: number) => number;
  onSelect: (tag: TagDto) => void;
  onTrim: (tag: TagDto, bounds: { startMs: number; endMs: number }) => void;
  onScrubStart: (event: React.PointerEvent<HTMLElement>) => void;
}

interface Drag {
  tagId: string;
  edge: TagEdge;
  startMs: number;
  endMs: number;
}

/** Narrowest drawn block, so a 1 s tag stays clickable when zoomed out over a whole match. */
const MIN_BLOCK_PX = 4;

export const TimelineLane = memo(function TimelineLane({
  name,
  color,
  tags,
  view,
  widthPx,
  durationMs,
  playheadMs,
  selectedId,
  matchingIds,
  readOnly,
  clientXToMs,
  onSelect,
  onTrim,
  onScrubStart,
}: TimelineLaneProps): React.JSX.Element {
  const { t } = useTranslation();
  const [drag, setDrag] = useState<Drag | null>(null);

  const startTrim = (event: React.PointerEvent<HTMLElement>, tag: TagDto, edge: TagEdge): void => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ tagId: tag.id, edge, startMs: tag.startMs, endMs: tag.endMs });
  };
  const moveTrim = (event: React.PointerEvent<HTMLElement>, tag: TagDto): void => {
    if (drag?.tagId !== tag.id) return;
    const next = trimTagEdge(tag, drag.edge, clientXToMs(event.clientX), durationMs);
    setDrag({ ...drag, ...next });
  };
  const endTrim = (tag: TagDto): void => {
    if (drag?.tagId !== tag.id) return;
    const { startMs, endMs } = drag;
    setDrag(null);
    if (startMs !== tag.startMs || endMs !== tag.endMs) onTrim(tag, { startMs, endMs });
  };

  return (
    <div
      className="relative h-8 border-b border-border"
      data-testid="timeline-lane"
      data-lane={name}
    >
      <div
        className="absolute inset-0 touch-none bg-surface-2"
        onPointerDown={onScrubStart}
        aria-hidden
      />
      {tagsInView(tags, view, widthPx).map((tag) => {
        const preview = drag?.tagId === tag.id ? drag : null;
        const startMs = preview?.startMs ?? tag.startMs;
        // Open start/stop tags grow with the playhead until they are closed.
        const endMs = preview?.endMs ?? (tag.open ? Math.max(tag.endMs, playheadMs) : tag.endMs);
        const left = msToX(startMs, view);
        const width = Math.max(MIN_BLOCK_PX, (endMs - startMs) / view.msPerPx);
        const selected = tag.id === selectedId;
        const canTrim = selected && !readOnly && !tag.open;
        return (
          <div
            key={tag.id}
            className={`absolute inset-y-1 rounded-sm ${
              selected ? 'ring-2 ring-accent' : ''
            } ${matchingIds && !matchingIds.has(tag.id) ? 'opacity-25' : tag.open ? 'opacity-70' : ''}`}
            style={{ left, width, backgroundColor: color }}
            data-testid="timeline-tag"
            data-tag-id={tag.id}
            data-start-ms={startMs}
            data-end-ms={endMs}
            data-dimmed={matchingIds !== null && !matchingIds.has(tag.id)}
          >
            <button
              type="button"
              className="absolute inset-0 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
              aria-label={t('timeline.tag', { name, time: formatTimecode(tag.startMs) })}
              aria-pressed={selected}
              onPointerDown={(event) => {
                event.stopPropagation();
              }}
              onClick={() => {
                onSelect(tag);
              }}
            />
            {canTrim
              ? (['start', 'end'] as const).map((edge) => (
                  <div
                    key={edge}
                    role="separator"
                    aria-orientation="vertical"
                    aria-label={t(edge === 'start' ? 'timeline.trimStart' : 'timeline.trimEnd', {
                      name,
                    })}
                    data-testid={`timeline-trim-${edge}`}
                    className={`absolute inset-y-0 w-2 cursor-ew-resize touch-none bg-accent ${
                      edge === 'start' ? '-left-1 rounded-l-sm' : '-right-1 rounded-r-sm'
                    }`}
                    onPointerDown={(event) => {
                      startTrim(event, tag, edge);
                    }}
                    onPointerMove={(event) => {
                      moveTrim(event, tag);
                    }}
                    onPointerUp={() => {
                      endTrim(tag);
                    }}
                    onPointerCancel={() => {
                      setDrag(null);
                    }}
                  />
                ))
              : null}
          </div>
        );
      })}
    </div>
  );
});
