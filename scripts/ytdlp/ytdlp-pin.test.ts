// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { YTDLP_PIN } from './ytdlp-pin.ts';

describe('YTDLP_PIN', () => {
  it('pins a Windows yt-dlp.exe with a 64-char lowercase SHA-256', () => {
    expect(YTDLP_PIN.url).toContain('yt-dlp/yt-dlp');
    expect(YTDLP_PIN.fileName).toBe('yt-dlp.exe');
    // The source is Unlicense; the .exe contains GPL libraries.
    expect(YTDLP_PIN.license).toBe('GPL-3.0-or-later');
    expect(YTDLP_PIN.licensesUrl).toContain(`/${YTDLP_PIN.version}/`);
    expect(YTDLP_PIN.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(YTDLP_PIN.url.endsWith(YTDLP_PIN.fileName)).toBe(true);
  });
});
