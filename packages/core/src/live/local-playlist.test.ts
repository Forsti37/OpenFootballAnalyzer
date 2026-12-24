// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { localPlaylistDurationMs, repairLocalPlaylist } from './local-playlist';

const HEADER = [
  '#EXTM3U',
  '#EXT-X-VERSION:6',
  '#EXT-X-TARGETDURATION:3',
  '#EXT-X-MEDIA-SEQUENCE:0',
  '#EXT-X-PLAYLIST-TYPE:EVENT',
  '#EXT-X-INDEPENDENT-SEGMENTS',
];
const entry = (n: number): string[] => ['#EXTINF:2.002000,', `seg_00000${String(n)}.ts`];
const playlist = (...lines: string[]): string => `${[...HEADER, ...lines].join('\n')}\n`;
const files = new Set([0, 1, 2].map((n) => `seg_00000${String(n)}.ts`));

describe('localPlaylistDurationMs', () => {
  it('sums EXTINF and rounds once', () => {
    expect(localPlaylistDurationMs(playlist(...entry(0), ...entry(1), ...entry(2)))).toBe(6006);
    expect(localPlaylistDurationMs(playlist())).toBe(0);
  });
});

describe('repairLocalPlaylist', () => {
  it('keeps a complete playlist, without ENDLIST', () => {
    const body = [...entry(0), '#EXT-X-DISCONTINUITY', ...entry(1)];
    expect(repairLocalPlaylist(playlist(...body, '#EXT-X-ENDLIST'), files)).toEqual({
      text: playlist(...body),
      durationMs: 4004,
      segments: 2,
    });
  });

  it('cuts at the first missing segment', () => {
    const text = playlist(...entry(0), '#EXT-X-DISCONTINUITY', ...entry(7), ...entry(1));
    expect(repairLocalPlaylist(text, files)).toEqual({
      text: playlist(...entry(0)),
      durationMs: 2002,
      segments: 1,
    });
  });

  it.each([
    ['#EXTINF:2.002000,'],
    ['#EXTINF:2.0'],
    ['#EXTINF:2.002000,\nseg_0000'],
    ['#EXT-X-DISCONTINUITY'],
  ])('drops a truncated or dangling tail: %s', (tail) => {
    expect(repairLocalPlaylist(`${playlist(...entry(0))}${tail}`, files).text).toBe(
      playlist(...entry(0)),
    );
  });

  it.each(['../seg_000001.ts', 'C:\\seg_000001.ts', 'http://x/seg_000001.ts', 'other.ts'])(
    'treats a foreign name as missing: %s',
    (name) => {
      const text = playlist(...entry(0), '#EXTINF:2.0,', name, ...entry(1));
      expect(repairLocalPlaylist(text, new Set([...files, name])).segments).toBe(1);
    },
  );

  it('stops at a tag that references another file', () => {
    const text = playlist(...entry(0), '#EXT-X-MAP:URI="file:///x"', ...entry(1));
    expect(repairLocalPlaylist(text, files).segments).toBe(1);
  });

  it.each([
    '#x\u0000\\\\server\\share\\a.ts',
    '#x\r\\\\server\\share\\a.ts',
    '#x\u000bfile:///x',
    '#EXTINF:2.0,\u0000//server/share/a.ts',
  ])('never copies text another parser could read as a path: %j', (line) => {
    for (const text of [playlist(line, ...entry(0)), playlist(...entry(0), line, ...entry(1))]) {
      expect(repairLocalPlaylist(text, files).text).not.toMatch(/server|file:|#x/);
    }
  });
});
