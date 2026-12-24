// SPDX-License-Identifier: GPL-3.0-only
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveYtdlpPath, ytdlpBinaryName } from './ytdlp-path';

describe('yt-dlp paths', () => {
  it('uses yt-dlp.exe on Windows', () => {
    expect(ytdlpBinaryName('win32')).toBe('yt-dlp.exe');
    expect(ytdlpBinaryName('linux')).toBe('yt-dlp');
  });

  it('points at vendor/yt-dlp in development', () => {
    const projectRoot = join('repo');
    expect(
      resolveYtdlpPath({
        isPackaged: false,
        resourcesPath: 'res',
        projectRoot,
        platform: 'win32',
      }),
    ).toBe(join(projectRoot, 'vendor', 'yt-dlp', 'yt-dlp.exe'));
  });
});
