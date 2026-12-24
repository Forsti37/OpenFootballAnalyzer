// SPDX-License-Identifier: GPL-3.0-only
// TAG-10 timeline: ruler, milestone lane, one lane per template category, playhead.
// Geometry lives in @ofa/core (timeline/); this component owns the view state and input.
import {
  bindingFromWheelEvent,
  buildLanes,
  clampView,
  fitView,
  followPlayhead,
  msToX,
  pickLocalizedName,
  resolveKeymap,
  scrollByPx,
  xToMs,
  zoomAt,
  type KeymapOverrides,
  type TimelineView,
  sourceToMasterMs,
} from '@ofa/core';
import type { TagDto } from '@ofa/ipc';
import { Button } from '@ofa/ui';
import { Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useHotkeys } from '../hotkeys/use-hotkeys';
import { useLiveStatus } from '../live/use-live-status';
import { MilestoneLane } from '../milestones/milestone-lane';
import { usePlayerController } from '../player/use-player-controller';
import { useTaggingSession } from './tagging-context';
import { TimelineGaps } from './timeline-gaps';
import { TimelineLane } from './timeline-lane';
import { TimelineRuler } from './timeline-ruler';

const ZOOM_STEP = 1.25;
/** Neutral lane colour for tags whose category left the template. */
const OTHER_LANE_COLOR = 'var(--rating-neutral)';

function isWholeSpanFit(view: TimelineView, durationMs: number, widthPx: number): boolean {
  const fit = fitView(durationMs, widthPx);
  return view.startMs === fit.startMs && view.msPerPx === fit.msPerPx;
}

export function Timeline({ keymap }: { keymap: KeymapOverrides }): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const {
    currentMs,
    durationMs: videoMs,
    displayDurationMs,
    seekToMs,
    playing,
    active,
  } = usePlayerController();
  const { template, tags, selectedId, selectTag, updateTag, readOnly, matchingIds } =
    useTaggingSession();
  const hasVideo = active !== null;
  const liveStatus = useLiveStatus();
  const recordedGaps = liveStatus?.recordings.find((r) => r.sourceId === active?.id)?.gaps;
  const offsetMs = active?.offsetMs ?? 0;
  // Gaps are stored in the recording's own time.
  const gaps = useMemo(
    () => recordedGaps?.map((gap) => ({ ...gap, atMs: sourceToMasterMs(gap.atMs, { offsetMs }) })),
    [recordedGaps, offsetMs],
  );
  // Live recordings keep videoMs at 0; the growing DVR length is displayDurationMs.
  // Without a video the tags still show, on a span that covers the last one.
  const spanMs = displayDurationMs > 0 ? displayDurationMs : videoMs;
  const durationMs = useMemo(
    () => spanMs || tags.reduce((max, tag) => Math.max(max, tag.endMs), 0),
    [tags, spanMs],
  );

  const trackRef = useRef<HTMLDivElement | null>(null);
  const [widthPx, setWidthPx] = useState(0);
  const [view, setView] = useState<TimelineView>({ startMs: 0, msPerPx: 1000 });

  // Track width drives the zoom range; refit when the video (duration) changes.
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      setWidthPx(Math.floor(entry?.contentRect.width ?? 0));
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, []);
  // Whole match on first layout and for every new video; afterwards keep the user's zoom.
  // Live duration grows every second: keep the whole-span fit until the user zooms or pans.
  // Track that with a boolean ref so the setView updater stays pure (Strict Mode runs it twice).
  const fittedFor = useRef<string | null>(null);
  const autoFit = useRef(true);
  useEffect(() => {
    if (widthPx <= 0) return;
    const nextFit = fitView(durationMs, widthPx);
    // Keyed by source only: finalising a live recording changes videoMs (0 → MP4 length) and
    // must not throw away a zoom the analyst set during the match.
    // All angles share this timeline: switching with F1–F4 must keep the zoom too.
    const key = hasVideo ? 'video' : 'none';
    if (fittedFor.current !== key) {
      fittedFor.current = key;
      autoFit.current = true;
      setView(nextFit);
      return;
    }
    if (autoFit.current) {
      setView(nextFit);
      return;
    }
    setView((current) => clampView(current, durationMs, widthPx));
  }, [hasVideo, durationMs, videoMs, widthPx]);

  // During playback keep the playhead in view: page forward when it leaves the window
  // (React's "adjust state while rendering"; followPlayhead returns the same view otherwise).
  if (playing && widthPx > 0) {
    const followed = followPlayhead(view, currentMs, durationMs, widthPx);
    if (followed !== view) setView(followed);
  }

  const clientXToMs = useCallback(
    (clientX: number): number => {
      const left = trackRef.current?.getBoundingClientRect().left ?? 0;
      return Math.min(durationMs, Math.max(0, xToMs(clientX - left, view)));
    },
    [durationMs, view],
  );

  // Read the playhead from a ref so zoom handlers (and the wheel listener) stay stable.
  const currentMsRef = useRef(currentMs);
  const seekRef = useRef(seekToMs);
  useEffect(() => {
    currentMsRef.current = currentMs;
    seekRef.current = seekToMs;
  });

  const zoomBy = useCallback(
    (factor: number, anchorX?: number): void => {
      if (widthPx <= 0) return;
      setView((current) => {
        // Keyboard/button zoom anchors at the playhead when it is visible, else the centre.
        const playheadX = msToX(currentMsRef.current, current);
        const anchor =
          anchorX ?? (playheadX >= 0 && playheadX <= widthPx ? playheadX : widthPx / 2);
        const next = zoomAt(current, factor, anchor, durationMs, widthPx);
        // Idempotent under Strict Mode double-invoke. A no-op zoom-out stays on the fit.
        autoFit.current = isWholeSpanFit(next, durationMs, widthPx);
        return next;
      });
    },
    [durationMs, widthPx],
  );
  const fit = useCallback((): void => {
    if (widthPx <= 0) return;
    autoFit.current = true;
    setView(fitView(durationMs, widthPx));
  }, [durationMs, widthPx]);

  useHotkeys({
    overrides: keymap,
    activeScopes: ['player'],
    handlers: {
      'player.timelineZoomIn': () => {
        zoomBy(ZOOM_STEP);
      },
      'player.timelineZoomOut': () => {
        zoomBy(1 / ZOOM_STEP);
      },
      'player.timelineFit': fit,
    },
  });

  // Wheel needs a non-passive native listener to preventDefault. The zoom binding is the
  // configurable `player.zoomTimeline` (default Ctrl+Wheel); Shift+wheel or a horizontal
  // trackpad swipe scrolls in time; a plain wheel keeps scrolling the lanes vertically.
  const zoomBindings = useMemo(
    () =>
      new Set(
        resolveKeymap(keymap).find((entry) => entry.action.id === 'player.zoomTimeline')
          ?.bindings ?? [],
      ),
    [keymap],
  );
  const rootRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent): void => {
      const left = trackRef.current?.getBoundingClientRect().left ?? 0;
      if (zoomBindings.has(bindingFromWheelEvent(event))) {
        event.preventDefault();
        event.stopPropagation();
        zoomBy(event.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP, event.clientX - left);
        return;
      }
      const horizontal = event.shiftKey ? event.deltaY : event.deltaX;
      if (horizontal === 0) return;
      event.preventDefault();
      event.stopPropagation();
      setView((current) => {
        const next = scrollByPx(current, horizontal, durationMs, widthPx);
        autoFit.current = isWholeSpanFit(next, durationMs, widthPx);
        return next;
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
    };
  }, [durationMs, widthPx, zoomBindings, zoomBy]);

  const startScrub = useCallback(
    (event: React.PointerEvent<HTMLElement>): void => {
      if (event.button !== 0 || !hasVideo) return;
      const target = event.currentTarget;
      target.setPointerCapture(event.pointerId);
      seekRef.current(clientXToMs(event.clientX));
      const onMove = (move: PointerEvent): void => {
        seekRef.current(clientXToMs(move.clientX));
      };
      const onUp = (): void => {
        target.removeEventListener('pointermove', onMove);
        target.removeEventListener('pointerup', onUp);
        target.removeEventListener('pointercancel', onUp);
      };
      target.addEventListener('pointermove', onMove);
      target.addEventListener('pointerup', onUp);
      target.addEventListener('pointercancel', onUp);
    },
    [clientXToMs, hasVideo],
  );

  const lanes = useMemo(
    () =>
      buildLanes(template?.categories.map((category) => category.id) ?? [], tags).map((lane) => {
        const category = template?.categories.find((item) => item.id === lane.categoryId);
        return {
          key: lane.categoryId ?? '__other',
          name: category ? pickLocalizedName(category.name, i18n.language) : t('timeline.other'),
          color: category?.color ?? OTHER_LANE_COLOR,
          tags: lane.tags,
        };
      }),
    [i18n.language, t, tags, template],
  );

  const onSelect = useCallback(
    (tag: TagDto): void => {
      selectTag(tag.id);
      if (hasVideo) seekRef.current(tag.startMs);
    },
    [hasVideo, selectTag],
  );
  const onTrim = useCallback(
    (tag: TagDto, bounds: { startMs: number; endMs: number }): void => {
      void updateTag({ id: tag.id, ...bounds });
    },
    [updateTag],
  );

  const playheadX = msToX(currentMs, view);
  const showPlayhead = active !== null && playheadX >= 0 && playheadX <= widthPx;

  return (
    <div
      ref={rootRef}
      className="flex h-full min-h-0 flex-col border-t border-border bg-surface-1"
      aria-label={t('layout.timeline')}
      data-testid="timeline"
    >
      <div className="flex shrink-0">
        <div className="flex w-36 shrink-0 items-center border-r border-b border-border">
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('timeline.zoomOut')}
            onClick={() => {
              zoomBy(1 / ZOOM_STEP);
            }}
          >
            <ZoomOut />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('timeline.zoomIn')}
            onClick={() => {
              zoomBy(ZOOM_STEP);
            }}
          >
            <ZoomIn />
          </Button>
          <Button variant="ghost" size="icon" aria-label={t('timeline.fit')} onClick={fit}>
            <Maximize2 />
          </Button>
        </div>
        <div ref={trackRef} className="relative min-w-0 flex-1">
          <TimelineRuler
            view={view}
            widthPx={widthPx}
            durationMs={durationMs}
            onScrubStart={startScrub}
          />
          {showPlayhead ? (
            <div
              className="pointer-events-none absolute inset-y-0 w-px bg-fg"
              style={{ left: playheadX }}
              aria-hidden
            />
          ) : null}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex">
          <div className="w-36 shrink-0 border-r border-border">
            <div className="flex h-8 items-center gap-1 border-b border-border px-2">
              <span className="size-2 rotate-45 bg-milestone" aria-hidden />
              <span className="truncate text-2xs text-fg-muted">{t('layout.milestones')}</span>
            </div>
            {lanes.map((lane) => (
              <div
                key={lane.key}
                className="flex h-8 items-center border-b border-l-(length:--bar-width) border-b-border px-2"
                style={{ borderLeftColor: lane.color }}
                title={lane.name}
              >
                <span className="truncate text-xs text-fg">{lane.name}</span>
              </div>
            ))}
          </div>
          <div className="relative min-w-0 flex-1">
            <MilestoneLane view={view} widthPx={widthPx} />
            {lanes.map((lane) => (
              <TimelineLane
                key={lane.key}
                name={lane.name}
                color={lane.color}
                tags={lane.tags}
                view={view}
                widthPx={widthPx}
                durationMs={durationMs}
                playheadMs={lane.tags.some((tag) => tag.open) ? currentMs : 0}
                selectedId={selectedId}
                matchingIds={matchingIds}
                readOnly={readOnly}
                clientXToMs={clientXToMs}
                onSelect={onSelect}
                onTrim={onTrim}
                onScrubStart={startScrub}
              />
            ))}
            {showPlayhead ? (
              <div
                className="pointer-events-none absolute inset-y-0 w-px bg-fg"
                style={{ left: playheadX }}
                aria-hidden
                data-testid="timeline-playhead"
              />
            ) : null}
            {gaps ? (
              <TimelineGaps gaps={gaps} view={view} widthPx={widthPx} onSeek={seekToMs} />
            ) : null}
          </div>
        </div>
        {!active ? (
          <p className="px-3 py-2 text-xs text-fg-muted">{t('timeline.noVideo')}</p>
        ) : null}
      </div>
    </div>
  );
}
