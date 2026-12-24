// SPDX-License-Identifier: GPL-3.0-only
// Resolves the bundled ffmpeg/ffprobe binaries (CONTRIBUTING.md).
// Dev: <repo>/vendor/ffmpeg — Packaged: <resources>/ffmpeg (electron-builder extraResources).
import { join } from 'node:path';

export interface FfmpegPathOptions {
  /** `app.isPackaged` from Electron. */
  isPackaged: boolean;
  /** `process.resourcesPath` when packaged (directory that contains extraResources). */
  resourcesPath: string;
  /** Repository root in development (parent of `vendor/`). */
  projectRoot: string;
  /** Override for tests; defaults to `process.platform`. */
  platform?: NodeJS.Platform;
}

/** Directory that contains ffmpeg(.exe) and ffprobe(.exe). */
export function resolveFfmpegDir(options: FfmpegPathOptions): string {
  if (options.isPackaged) return join(options.resourcesPath, 'ffmpeg');
  return join(options.projectRoot, 'vendor', 'ffmpeg');
}

export function ffmpegBinaryName(platform: NodeJS.Platform = process.platform): string {
  return platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
}

export function ffprobeBinaryName(platform: NodeJS.Platform = process.platform): string {
  return platform === 'win32' ? 'ffprobe.exe' : 'ffprobe';
}

export function resolveFfmpegPath(options: FfmpegPathOptions): string {
  return join(resolveFfmpegDir(options), ffmpegBinaryName(options.platform ?? process.platform));
}

export function resolveFfprobePath(options: FfmpegPathOptions): string {
  return join(resolveFfmpegDir(options), ffprobeBinaryName(options.platform ?? process.platform));
}
