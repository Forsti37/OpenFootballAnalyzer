// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { youtubeEmbedBase, youtubeEmbedUrl } from './embed-url';

describe('youtubeEmbedUrl', () => {
  it('builds a nocookie embed URL in production', () => {
    const url = youtubeEmbedUrl('dQw4w9wgGcQ', { isPackaged: true });
    expect(url.startsWith('https://www.youtube-nocookie.com/embed/dQw4w9wgGcQ?')).toBe(true);
    expect(url).toContain('enablejsapi=1');
  });

  it('honours the e2e embed base only when unpackaged', () => {
    expect(youtubeEmbedBase({ isPackaged: false, e2eEmbedBase: 'http://127.0.0.1:9/embed' })).toBe(
      'http://127.0.0.1:9/embed',
    );
    expect(youtubeEmbedBase({ isPackaged: true, e2eEmbedBase: 'http://127.0.0.1:9/embed' })).toBe(
      'https://www.youtube-nocookie.com/embed',
    );
  });
});
