// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { FFMPEG_PIN } from './ffmpeg-pin.ts';

describe('FFMPEG_PIN', () => {
  it('pins a BtbN GPL win64 archive with a 64-char lowercase SHA-256', () => {
    expect(FFMPEG_PIN.url).toContain('BtbN/FFmpeg-Builds');
    expect(FFMPEG_PIN.archiveName).toMatch(/win64-gpl/);
    expect(FFMPEG_PIN.license).toBe('GPL-3.0-or-later');
    expect(FFMPEG_PIN.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(FFMPEG_PIN.url.endsWith(FFMPEG_PIN.archiveName)).toBe(true);
  });

  it('pins the last build of a month: upstream deletes all others after two weeks', () => {
    const day = /^autobuild-(\d{4}-\d{2}-\d{2})-/.exec(FFMPEG_PIN.releaseTag)?.[1] ?? '';
    const next = new Date(`${day}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    expect(next.getUTCDate()).toBe(1);
  });

  it('knows the commit the binary was built from', () => {
    const short = /-g([0-9a-f]+)$/.exec(FFMPEG_PIN.version)?.[1];
    expect(short).toBeTruthy();
    expect(FFMPEG_PIN.commit.startsWith(short ?? '-')).toBe(true);
  });
});
