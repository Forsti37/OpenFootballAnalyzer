// SPDX-License-Identifier: GPL-3.0-only
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ffmpegBinaryName,
  ffprobeBinaryName,
  resolveFfmpegDir,
  resolveFfmpegPath,
  resolveFfprobePath,
} from './ffmpeg-path';

describe('ffmpeg binary names', () => {
  it('uses .exe on Windows and bare names elsewhere', () => {
    expect(ffmpegBinaryName('win32')).toBe('ffmpeg.exe');
    expect(ffprobeBinaryName('win32')).toBe('ffprobe.exe');
    expect(ffmpegBinaryName('linux')).toBe('ffmpeg');
    expect(ffprobeBinaryName('darwin')).toBe('ffprobe');
  });
});

describe('resolveFfmpegDir / paths', () => {
  const projectRoot = '/repo';
  const resourcesPath = '/app/resources';

  it('points at vendor/ffmpeg in development', () => {
    const options = { isPackaged: false, resourcesPath, projectRoot, platform: 'win32' as const };
    expect(resolveFfmpegDir(options)).toBe(join(projectRoot, 'vendor', 'ffmpeg'));
    expect(resolveFfmpegPath(options)).toBe(join(projectRoot, 'vendor', 'ffmpeg', 'ffmpeg.exe'));
    expect(resolveFfprobePath(options)).toBe(join(projectRoot, 'vendor', 'ffmpeg', 'ffprobe.exe'));
  });

  it('points at resources/ffmpeg when packaged', () => {
    const options = { isPackaged: true, resourcesPath, projectRoot, platform: 'win32' as const };
    expect(resolveFfmpegDir(options)).toBe(join(resourcesPath, 'ffmpeg'));
    expect(resolveFfmpegPath(options)).toBe(join(resourcesPath, 'ffmpeg', 'ffmpeg.exe'));
    expect(resolveFfprobePath(options)).toBe(join(resourcesPath, 'ffmpeg', 'ffprobe.exe'));
  });
});
