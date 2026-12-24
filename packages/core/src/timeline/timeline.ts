// SPDX-License-Identifier: GPL-3.0-only
// TAG-10 timeline geometry: master-timeline ms (ADR 0003) ↔ horizontal pixels, zoom, trimming
// and lanes. Pure functions only; the renderer just draws what these return.

/** The visible window: first visible ms and the zoom level (ms per pixel). */
export interface TimelineView {
  startMs: number;
  msPerPx: number;
}

/** Deepest zoom: 10 ms per pixel shows single frames (40 ms at 25 fps) 4 px wide. */
export const MIN_MS_PER_PX = 10;
/** Trimming never makes a tag shorter than this. */
export const MIN_TAG_MS = 200;
/** Ruler labels need at least this much room. */
export const MIN_TICK_SPACING_PX = 80;

const TICK_INTERVALS_MS = [
  100, 200, 500, 1_000, 2_000, 5_000, 10_000, 15_000, 30_000, 60_000, 120_000, 300_000, 600_000,
  900_000, 1_800_000, 3_600_000,
] as const;
const MAX_TICK_INTERVAL_MS = 3_600_000;

/** ms per pixel at which the whole match fits; never zooms in past MIN_MS_PER_PX. */
export function fitMsPerPx(durationMs: number, widthPx: number): number {
  if (widthPx <= 0 || durationMs <= 0) return MIN_MS_PER_PX;
  return Math.max(MIN_MS_PER_PX, durationMs / widthPx);
}

export function fitView(durationMs: number, widthPx: number): TimelineView {
  return { startMs: 0, msPerPx: fitMsPerPx(durationMs, widthPx) };
}

/** Keeps zoom within bounds and the window inside the match (no empty space at either end). */
export function clampView(view: TimelineView, durationMs: number, widthPx: number): TimelineView {
  const msPerPx = Math.min(
    fitMsPerPx(durationMs, widthPx),
    Math.max(MIN_MS_PER_PX, Number.isFinite(view.msPerPx) ? view.msPerPx : MIN_MS_PER_PX),
  );
  const maxStart = Math.max(0, durationMs - widthPx * msPerPx);
  const startMs = Math.min(maxStart, Math.max(0, Number.isFinite(view.startMs) ? view.startMs : 0));
  return { startMs, msPerPx };
}

export function msToX(ms: number, view: TimelineView): number {
  return (ms - view.startMs) / view.msPerPx;
}

/** Pixel → integer ms on the master timeline. */
export function xToMs(x: number, view: TimelineView): number {
  return Math.round(view.startMs + x * view.msPerPx);
}

/**
 * Zooms by `factor` (> 1 zooms in) keeping the ms under `anchorX` in place, so Ctrl+wheel
 * zooms "into" the spot under the mouse.
 */
export function zoomAt(
  view: TimelineView,
  factor: number,
  anchorX: number,
  durationMs: number,
  widthPx: number,
): TimelineView {
  const anchorMs = view.startMs + anchorX * view.msPerPx;
  const msPerPx = view.msPerPx / factor;
  return clampView({ startMs: anchorMs - anchorX * msPerPx, msPerPx }, durationMs, widthPx);
}

export function scrollByPx(
  view: TimelineView,
  deltaPx: number,
  durationMs: number,
  widthPx: number,
): TimelineView {
  return clampView(
    { startMs: view.startMs + deltaPx * view.msPerPx, msPerPx: view.msPerPx },
    durationMs,
    widthPx,
  );
}

/**
 * Keeps the playhead visible during playback: when it leaves the window, page so it sits at
 * 10 % from the left (fewer jumps than centring while the match runs forward).
 */
export function followPlayhead(
  view: TimelineView,
  playheadMs: number,
  durationMs: number,
  widthPx: number,
): TimelineView {
  // The probed duration can be a few ms shorter than the element's currentTime: clamp, and
  // allow 1 ms of float slack, so the end of the video can never page forever.
  const playhead = Math.min(Math.max(0, playheadMs), Math.max(0, durationMs));
  const endMs = view.startMs + widthPx * view.msPerPx;
  if (playhead >= view.startMs - 1 && playhead <= endMs + 1) return view;
  const next = clampView(
    { startMs: playhead - widthPx * view.msPerPx * 0.1, msPerPx: view.msPerPx },
    durationMs,
    widthPx,
  );
  return next.startMs === view.startMs && next.msPerPx === view.msPerPx ? view : next;
}

/** Ruler spacing: the smallest "round" interval that leaves MIN_TICK_SPACING_PX between labels. */
export function tickInterval(msPerPx: number): number {
  const minMs = msPerPx * MIN_TICK_SPACING_PX;
  return TICK_INTERVALS_MS.find((interval) => interval >= minMs) ?? MAX_TICK_INTERVAL_MS;
}

/** Tick positions (ms) inside the visible window, aligned to multiples of the interval. */
export function ticksInView(view: TimelineView, widthPx: number, durationMs: number): number[] {
  const interval = tickInterval(view.msPerPx);
  const endMs = Math.min(durationMs, view.startMs + widthPx * view.msPerPx);
  const ticks: number[] = [];
  for (let ms = Math.ceil(view.startMs / interval) * interval; ms <= endMs; ms += interval) {
    ticks.push(ms);
  }
  return ticks;
}

export type TagEdge = 'start' | 'end';

/** New bounds after dragging one edge to `ms`: clamped to the match, never below MIN_TAG_MS. */
export function trimTagEdge(
  bounds: { startMs: number; endMs: number },
  edge: TagEdge,
  ms: number,
  durationMs: number,
): { startMs: number; endMs: number } {
  const target = Math.round(ms);
  if (edge === 'start') {
    const latest = Math.max(0, bounds.endMs - MIN_TAG_MS);
    return { startMs: Math.min(latest, Math.max(0, target)), endMs: bounds.endMs };
  }
  const end = durationMs > 0 ? durationMs : Number.MAX_SAFE_INTEGER;
  const earliest = Math.min(end, bounds.startMs + MIN_TAG_MS);
  return { startMs: bounds.startMs, endMs: Math.max(earliest, Math.min(end, target)) };
}

export interface TimelineTag {
  id: string;
  categoryId: string;
  startMs: number;
  endMs: number;
}

export interface TimelineLane<T extends TimelineTag> {
  /** Category id, or null for tags whose category is not in the active template. */
  categoryId: string | null;
  tags: T[];
}

/**
 * One lane per template category, in template order, tags sorted by start. Tags of
 * categories missing from the template (template switched later) go to a final "other" lane,
 * so no tag ever disappears from the timeline.
 */
export function buildLanes<T extends TimelineTag>(
  categoryIds: readonly string[],
  tags: readonly T[],
): TimelineLane<T>[] {
  const byCategory = new Map<string, T[]>(categoryIds.map((id) => [id, []]));
  const other: T[] = [];
  for (const tag of tags) (byCategory.get(tag.categoryId) ?? other).push(tag);
  const sort = (list: T[]): T[] => list.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
  const lanes: TimelineLane<T>[] = categoryIds.map((id) => ({
    categoryId: id,
    tags: sort(byCategory.get(id) ?? []),
  }));
  if (other.length > 0) lanes.push({ categoryId: null, tags: sort(other) });
  return lanes;
}

/** Tags overlapping the visible window (only these get DOM nodes). */
export function tagsInView<T extends TimelineTag>(
  tags: readonly T[],
  view: TimelineView,
  widthPx: number,
): T[] {
  const endMs = view.startMs + widthPx * view.msPerPx;
  return tags.filter((tag) => tag.endMs >= view.startMs && tag.startMs <= endMs);
}

/** Ruler label: `M:SS` (or `H:MM:SS` past an hour), tenths when ticks are under a second. */
export function formatRulerTime(ms: number, intervalMs: number): string {
  const total = Math.max(0, Math.round(ms));
  const hours = Math.floor(total / 3_600_000);
  const minutes = Math.floor((total % 3_600_000) / 60_000);
  const seconds = Math.floor((total % 60_000) / 1000);
  const ss = String(seconds).padStart(2, '0');
  const base =
    hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${ss}` : `${minutes}:${ss}`;
  return intervalMs < 1000 ? `${base}.${Math.floor((total % 1000) / 100)}` : base;
}
