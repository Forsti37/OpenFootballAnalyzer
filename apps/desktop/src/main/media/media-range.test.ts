// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { mediaContentType, parseRangeHeader } from './media-range';

describe('parseRangeHeader', () => {
  const size = 1000;

  it('serves the full body without a Range header', () => {
    expect(parseRangeHeader(null, size)).toEqual({ kind: 'full' });
    expect(parseRangeHeader(undefined, size)).toEqual({ kind: 'full' });
  });

  it('answers the open-ended range Chromium sends first', () => {
    expect(parseRangeHeader('bytes=0-', size)).toEqual({
      kind: 'partial',
      range: { start: 0, end: 999 },
    });
    expect(parseRangeHeader('bytes=400-', size)).toEqual({
      kind: 'partial',
      range: { start: 400, end: 999 },
    });
  });

  it('handles closed ranges and clamps the end to the file size', () => {
    expect(parseRangeHeader('bytes=100-199', size)).toEqual({
      kind: 'partial',
      range: { start: 100, end: 199 },
    });
    expect(parseRangeHeader('bytes=900-5000', size)).toEqual({
      kind: 'partial',
      range: { start: 900, end: 999 },
    });
    expect(parseRangeHeader('bytes=999-999', size)).toEqual({
      kind: 'partial',
      range: { start: 999, end: 999 },
    });
  });

  it('handles suffix ranges (last N bytes)', () => {
    expect(parseRangeHeader('bytes=-100', size)).toEqual({
      kind: 'partial',
      range: { start: 900, end: 999 },
    });
    expect(parseRangeHeader('bytes=-5000', size)).toEqual({
      kind: 'partial',
      range: { start: 0, end: 999 },
    });
  });

  it('is unsatisfiable when the range starts past the end', () => {
    expect(parseRangeHeader('bytes=1000-', size)).toEqual({ kind: 'unsatisfiable' });
    expect(parseRangeHeader('bytes=2000-3000', size)).toEqual({ kind: 'unsatisfiable' });
    expect(parseRangeHeader('bytes=-0', size)).toEqual({ kind: 'unsatisfiable' });
    expect(parseRangeHeader('bytes=0-', 0)).toEqual({ kind: 'unsatisfiable' });
    expect(parseRangeHeader('bytes=-10', 0)).toEqual({ kind: 'unsatisfiable' });
    // Beyond Number.MAX_SAFE_INTEGER: still past the end, never a wrong offset.
    expect(parseRangeHeader('bytes=99999999999999999999-', size)).toEqual({
      kind: 'unsatisfiable',
    });
  });

  it('ignores what it does not support and falls back to the full body', () => {
    for (const header of [
      '',
      'bytes=',
      'bytes=-',
      'bytes=200-100',
      'bytes=0-1,5-9',
      'items=0-10',
      'bytes=a-b',
      'bytes=1.5-2',
    ]) {
      expect(parseRangeHeader(header, size), header).toEqual({ kind: 'full' });
    }
  });

  it('accepts a case-insensitive unit and surrounding whitespace', () => {
    expect(parseRangeHeader(' Bytes=0-9 ', size)).toEqual({
      kind: 'partial',
      range: { start: 0, end: 9 },
    });
  });
});

describe('mediaContentType', () => {
  it('maps common media extensions case-insensitively', () => {
    expect(mediaContentType('C:\\m\\Spiel.MP4')).toBe('video/mp4');
    expect(mediaContentType('/m/live/index.m3u8')).toBe('application/vnd.apple.mpegurl');
    expect(mediaContentType('/m/live/seg-001.ts')).toBe('video/mp2t');
    expect(mediaContentType('/m/clip.mkv')).toBe('video/x-matroska');
  });

  it('falls back to a generic binary type', () => {
    expect(mediaContentType('/m/unknown.xyz')).toBe('application/octet-stream');
    expect(mediaContentType('/m/noext')).toBe('application/octet-stream');
  });
});
