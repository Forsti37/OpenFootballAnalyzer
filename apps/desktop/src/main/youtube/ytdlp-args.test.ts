// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { buildYtdlpArgs, classifyYtdlpFailure, parseYtdlpProgress } from './ytdlp-args';

describe('buildYtdlpArgs', () => {
  it('ignores user yt-dlp config and escapes % in the output template', () => {
    const args = buildYtdlpArgs({
      videoId: 'dQw4w9wgGcQ',
      ffmpegDir: 'C:\\ffmpeg',
      outputPath: 'C:\\Matches\\100% U14\\media\\a.mp4.ytdl.mp4',
    });
    expect(args[0]).toBe('--ignore-config');
    expect(args[args.indexOf('-o') + 1]).toBe('C:\\Matches\\100%% U14\\media\\a.mp4.ytdl.mp4');
  });

  it('builds an argument array with a watch URL from the validated id', () => {
    const args = buildYtdlpArgs({
      videoId: 'dQw4w9wgGcQ',
      ffmpegDir: 'C:\\\\ffmpeg',
      outputPath: 'C:\\\\media\\\\clip.mp4.ytdl.mp4',
    });
    expect(args).toContain('--no-playlist');
    expect(args).toContain('--ffmpeg-location');
    expect(args.at(-1)).toBe('https://www.youtube.com/watch?v=dQw4w9wgGcQ');
    expect(args.some((part) => part.includes(' ') && part.startsWith('http'))).toBe(false);
  });

  it('rejects a non-id so a URL can never be injected', () => {
    expect(() =>
      buildYtdlpArgs({
        videoId: 'https://evil.example/x',
        ffmpegDir: '/ff',
        outputPath: '/out.part',
      }),
    ).toThrow(/invalid youtube video id/);
  });
});

describe('parseYtdlpProgress', () => {
  it('reads the download percent', () => {
    expect(parseYtdlpProgress('download:  12.3%')).toBeCloseTo(0.123);
    expect(parseYtdlpProgress('[download]  45.0% of 10MiB')).toBeNull();
    expect(parseYtdlpProgress('download:100%')).toBe(1);
  });
});

describe('classifyYtdlpFailure', () => {
  it('maps private, unavailable and offline without suggesting a workaround', () => {
    expect(classifyYtdlpFailure('ERROR: Private video')).toBe('private');
    expect(classifyYtdlpFailure('Sign in to confirm your age')).toBe('unavailable');
    expect(classifyYtdlpFailure('Video unavailable')).toBe('unavailable');
    expect(classifyYtdlpFailure('Failed to resolve host')).toBe('offline');
    expect(classifyYtdlpFailure('something else')).toBe('failed');
  });
});
