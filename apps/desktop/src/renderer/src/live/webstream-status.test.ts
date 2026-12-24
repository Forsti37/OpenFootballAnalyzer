// SPDX-License-Identifier: GPL-3.0-only
import type { WebstreamStream } from '@ofa/ipc';
import { describe, expect, it } from 'vitest';
import { webstreamRecordResultSchema } from '@ofa/ipc';
import {
  failedStreamCount,
  formatStreamQuality,
  isPanelVisible,
  needsWebstreamPolling,
  nextSelection,
} from './webstream-status';

const stream = (id: string, over: Partial<WebstreamStream> = {}): WebstreamStream => ({
  id,
  label: id,
  width: null,
  height: 1080,
  bandwidth: 5_000_000,
  drm: false,
  best: false,
  ...over,
});
const empty = { selected: new Set<string>(), known: new Set<string>() };

describe('nextSelection', () => {
  it('preselects best non-DRM streams once', () => {
    const streams = [
      stream('a', { best: true }),
      stream('b'),
      stream('c', { best: true, drm: true }),
    ];
    const first = nextSelection(empty, streams);
    expect([...first.selected]).toEqual(['a']);
    expect(first.known.size).toBe(3);
  });

  it('does not re-select a stream the user unchecked', () => {
    const streams = [stream('a', { best: true })];
    const first = nextSelection(empty, streams);
    const unchecked = { selected: new Set<string>(), known: first.known };
    expect(nextSelection(unchecked, streams).selected.size).toBe(0);
  });

  it('keeps user picks, adds new best streams and drops vanished ids', () => {
    const first = nextSelection(empty, [stream('a'), stream('b')]);
    const picked = { selected: new Set(['a', 'b']), known: first.known };
    const next = nextSelection(picked, [stream('a'), stream('c', { best: true })]);
    expect([...next.selected].sort()).toEqual(['a', 'c']);
  });
});

describe('status helpers', () => {
  it('polls only while open; panel visible while open or streams exist', () => {
    expect(needsWebstreamPolling(null)).toBe(false);
    expect(needsWebstreamPolling({ open: true, host: null, streams: [] })).toBe(true);
    expect(needsWebstreamPolling({ open: false, host: null, streams: [stream('a')] })).toBe(false);
    expect(isPanelVisible({ open: false, host: null, streams: [stream('a')] })).toBe(true);
    expect(isPanelVisible({ open: false, host: null, streams: [] })).toBe(false);
  });

  it('formats quality', () => {
    expect(formatStreamQuality(stream('a'))).toBe('1080p · 5.0 Mbit/s');
    expect(formatStreamQuality(stream('a', { height: null, bandwidth: null }))).toBe('');
  });
});

describe('failedStreamCount', () => {
  it('reports partial failures of a successful record call', () => {
    expect(failedStreamCount({ ok: true, sources: [], failed: 2 } as never)).toBe(2);
    expect(failedStreamCount({ ok: false, error: 'drm' })).toBe(0);
  });
  it('the record result schema requires failed', () => {
    const base = { ok: true, sources: [] };
    expect(webstreamRecordResultSchema.safeParse({ ...base, failed: 1 }).success).toBe(false); // sources min(1)
    expect(webstreamRecordResultSchema.safeParse({ ok: false, error: 'drm' }).success).toBe(true);
  });
});
