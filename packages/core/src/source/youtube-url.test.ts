// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { parseYouTubeStartMs, parseYouTubeUrl } from './youtube-url';

const ID = 'dQw4w9wgGcQ';

describe('parseYouTubeUrl', () => {
  it('never throws on malformed escapes in the query (paste handler calls it on any text)', () => {
    expect(parseYouTubeUrl(`https://youtube.com/watch?%&v=${ID}`)?.videoId).toBe(ID);
    expect(parseYouTubeUrl('https://youtube.com/watch?%E0%A4%A=1')).toBeNull();
  });

  it.each([
    [`https://www.youtube.com/watch?v=${ID}`, ID, 0],
    [`https://youtube.com/watch?v=${ID}`, ID, 0],
    [`https://m.youtube.com/watch?v=${ID}`, ID, 0],
    [`https://music.youtube.com/watch?v=${ID}`, ID, 0],
    [`https://youtu.be/${ID}`, ID, 0],
    [`https://www.youtu.be/${ID}`, ID, 0],
    [`https://www.youtube.com/shorts/${ID}`, ID, 0],
    [`https://www.youtube.com/embed/${ID}`, ID, 0],
    [`https://www.youtube.com/live/${ID}`, ID, 0],
    [`https://www.youtube-nocookie.com/embed/${ID}`, ID, 0],
    [`youtube.com/watch?v=${ID}`, ID, 0],
    [`https://www.youtube.com/watch?v=${ID}&t=90`, ID, 90_000],
    [`https://www.youtube.com/watch?v=${ID}&t=1m30s`, ID, 90_000],
    [`https://www.youtube.com/watch?v=${ID}&t=1h2m3s`, ID, 3_723_000],
    [`https://youtu.be/${ID}?t=45`, ID, 45_000],
    [`https://www.youtube.com/embed/${ID}?start=12`, ID, 12_000],
    [`  https://www.youtube.com/watch?v=${ID}  `, ID, 0],
    [`https://www.youtube.com/watch?v=${ID}&list=PLabc`, ID, 0],
  ] as const)('parses %s', (input, videoId, startMs) => {
    expect(parseYouTubeUrl(input)).toEqual({ videoId, startMs });
  });

  it.each([
    '',
    'not a url',
    'https://example.com/watch?v=dQw4w9wgGcQ',
    'https://www.youtube.com/watch?v=short',
    'https://www.youtube.com/watch?v=tooLongVideoId1',
    'https://www.youtube.com/playlist?list=PLabc',
    'https://www.youtube.com/watch?v=dQw4w9wgGc!',
    'ftp://www.youtube.com/watch?v=dQw4w9wgGcQ',
    'javascript:alert(1)',
    'https://www.youtube.com/embed/',
    'dQw4w9wgGcQ',
  ])('rejects %s', (input) => {
    expect(parseYouTubeUrl(input)).toBeNull();
  });
});

describe('parseYouTubeStartMs', () => {
  it('reads seconds and h/m/s forms', () => {
    expect(parseYouTubeStartMs('90')).toBe(90_000);
    expect(parseYouTubeStartMs('1h2m3s')).toBe(3_723_000);
    expect(parseYouTubeStartMs('2m')).toBe(120_000);
    expect(parseYouTubeStartMs(null)).toBe(0);
    expect(parseYouTubeStartMs('nope')).toBe(0);
  });
});
