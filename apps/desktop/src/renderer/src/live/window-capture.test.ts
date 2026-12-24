// SPDX-License-Identifier: GPL-3.0-only
import type { CaptureWindow, WebstreamStatus } from '@ofa/ipc';
import { describe, expect, it } from 'vitest';
import { reselectWindow, showCaptureFallback } from './window-capture';

const win = (id: string, isWebstream = false): CaptureWindow => ({
  id,
  title: id,
  thumbnail: null,
  isWebstream,
});

describe('reselectWindow', () => {
  it('preselects the web-stream window when nothing was selected', () => {
    expect(reselectWindow(null, [win('a'), win('b', true)])).toBe('b');
    expect(reselectWindow(null, [win('a')])).toBeNull();
  });

  it('finds only the web-stream window again after ids changed', () => {
    expect(reselectWindow(win('old', true), [win('new', true)])).toBe('new');
    expect(reselectWindow(win('old', true), [win('a')])).toBeNull();
    expect(reselectWindow(win('a'), [win('a'), win('b', true)])).toBeNull();
  });
});

describe('showCaptureFallback', () => {
  const stream = (drm: boolean): WebstreamStatus['streams'][number] => ({
    id: 's',
    label: '',
    width: null,
    height: null,
    bandwidth: null,
    best: false,
    drm,
  });

  it('offers capture for DRM streams or an open page without streams', () => {
    expect(showCaptureFallback({ open: true, streams: [stream(true)] })).toBe(true);
    expect(showCaptureFallback({ open: false, streams: [stream(true)] })).toBe(true);
    expect(showCaptureFallback({ open: true, streams: [] })).toBe(true);
    expect(showCaptureFallback({ open: true, streams: [stream(false)] })).toBe(false);
    expect(showCaptureFallback({ open: false, streams: [] })).toBe(false);
  });
});
