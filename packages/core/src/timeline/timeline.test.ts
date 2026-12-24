// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import {
  MIN_MS_PER_PX,
  MIN_TAG_MS,
  buildLanes,
  clampView,
  fitView,
  formatRulerTime,
  followPlayhead,
  msToX,
  scrollByPx,
  tagsInView,
  tickInterval,
  ticksInView,
  trimTagEdge,
  xToMs,
  zoomAt,
} from './timeline';

const MATCH = 90 * 60_000;
const WIDTH = 1000;

describe('view geometry', () => {
  it('fits the whole match and converts both ways in integer ms', () => {
    const view = fitView(MATCH, WIDTH);
    expect(view).toEqual({ startMs: 0, msPerPx: 5400 });
    expect(msToX(MATCH, view)).toBe(WIDTH);
    expect(xToMs(500, view)).toBe(MATCH / 2);
    expect(Number.isInteger(xToMs(333.3, view))).toBe(true);
  });

  it('zooms around the cursor and clamps to the deepest zoom and the match', () => {
    const view = fitView(MATCH, WIDTH);
    const anchorMs = xToMs(250, view);
    const zoomed = zoomAt(view, 4, 250, MATCH, WIDTH);
    expect(zoomed.msPerPx).toBe(1350);
    expect(xToMs(250, zoomed)).toBe(anchorMs);

    const deepest = zoomAt(zoomed, 1e6, 250, MATCH, WIDTH);
    expect(deepest.msPerPx).toBe(MIN_MS_PER_PX);
    // Zooming out past "fit" snaps back to the whole match, no empty space.
    expect(zoomAt(view, 0.1, 900, MATCH, WIDTH)).toEqual(fitView(MATCH, WIDTH));
  });

  it('scrolls within the match only', () => {
    const view = { startMs: 0, msPerPx: 100 };
    expect(scrollByPx(view, -50, MATCH, WIDTH).startMs).toBe(0);
    expect(scrollByPx(view, 1e9, MATCH, WIDTH).startMs).toBe(MATCH - WIDTH * 100);
    expect(clampView({ startMs: Number.NaN, msPerPx: Number.NaN }, MATCH, WIDTH)).toEqual({
      startMs: 0,
      msPerPx: MIN_MS_PER_PX,
    });
  });

  it('pages forward when the playhead leaves the window', () => {
    const view = { startMs: 0, msPerPx: 100 }; // 0–100 s visible
    expect(followPlayhead(view, 50_000, MATCH, WIDTH)).toBe(view);
    expect(followPlayhead(view, 120_000, MATCH, WIDTH).startMs).toBe(110_000);
    expect(followPlayhead({ startMs: 200_000, msPerPx: 100 }, 0, MATCH, WIDTH).startMs).toBe(0);
  });

  it('is stable at and past the end of the video (no endless paging)', () => {
    const atEnd = clampView({ startMs: MATCH, msPerPx: 100 }, MATCH, WIDTH);
    expect(followPlayhead(atEnd, MATCH, MATCH, WIDTH)).toBe(atEnd);
    expect(followPlayhead(atEnd, MATCH + 40, MATCH, WIDTH)).toBe(atEnd);
    const fit = fitView(MATCH, WIDTH);
    expect(followPlayhead(fit, MATCH + 500, MATCH, WIDTH)).toBe(fit);
    // Tags-only span (no video): a playhead past it must not loop either.
    const tagsOnly = fitView(5_000, WIDTH);
    expect(followPlayhead(tagsOnly, 9_000, 5_000, WIDTH)).toBe(tagsOnly);
  });
});

describe('ruler ticks', () => {
  it('picks round intervals with enough room for labels', () => {
    expect(tickInterval(10)).toBe(1_000);
    expect(tickInterval(100)).toBe(10_000);
    expect(tickInterval(5400)).toBe(600_000);
    expect(ticksInView({ startMs: 1_500, msPerPx: 10 }, 400, MATCH)).toEqual([
      2_000, 3_000, 4_000, 5_000,
    ]);
  });
});

describe('trimTagEdge', () => {
  const tag = { startMs: 10_000, endMs: 15_000 };

  it('moves one edge and keeps the other', () => {
    expect(trimTagEdge(tag, 'start', 8_000.4, MATCH)).toEqual({ startMs: 8_000, endMs: 15_000 });
    expect(trimTagEdge(tag, 'end', 20_000, MATCH)).toEqual({ startMs: 10_000, endMs: 20_000 });
  });

  it('clamps to the match and a minimum length', () => {
    expect(trimTagEdge(tag, 'start', -500, MATCH).startMs).toBe(0);
    expect(trimTagEdge(tag, 'start', 30_000, MATCH).startMs).toBe(15_000 - MIN_TAG_MS);
    expect(trimTagEdge(tag, 'end', 0, MATCH).endMs).toBe(10_000 + MIN_TAG_MS);
    expect(trimTagEdge(tag, 'end', MATCH + 1, MATCH).endMs).toBe(MATCH);
  });
});

describe('lanes', () => {
  const tags = [
    { id: 'b', categoryId: 'shot', startMs: 5_000, endMs: 6_000 },
    { id: 'a', categoryId: 'regain', startMs: 9_000, endMs: 12_000 },
    { id: 'c', categoryId: 'regain', startMs: 1_000, endMs: 4_000 },
    { id: 'x', categoryId: 'removed', startMs: 2_000, endMs: 3_000 },
  ];

  it('orders lanes like the template and keeps unknown categories in an other lane', () => {
    const lanes = buildLanes(['regain', 'turnover', 'shot'], tags);
    expect(lanes.map((lane) => lane.categoryId)).toEqual(['regain', 'turnover', 'shot', null]);
    expect(lanes[0]?.tags.map((tag) => tag.id)).toEqual(['c', 'a']);
    expect(lanes[1]?.tags).toEqual([]);
    expect(lanes[3]?.tags.map((tag) => tag.id)).toEqual(['x']);
  });

  it('renders only tags overlapping the window', () => {
    const visible = tagsInView(tags, { startMs: 4_500, msPerPx: 10 }, 100); // 4.5–5.5 s
    expect(visible.map((tag) => tag.id)).toEqual(['b']);
  });
});

describe('formatRulerTime', () => {
  it('formats minutes, hours and tenths', () => {
    expect(formatRulerTime(0, 60_000)).toBe('0:00');
    expect(formatRulerTime(754_000, 60_000)).toBe('12:34');
    expect(formatRulerTime(3_725_000, 600_000)).toBe('1:02:05');
    expect(formatRulerTime(1_500, 500)).toBe('0:01.5');
  });
});
