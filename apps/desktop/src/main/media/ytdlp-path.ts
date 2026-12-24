// SPDX-License-Identifier: GPL-3.0-only
// Resolves the bundled yt-dlp binary. Dev: <repo>/vendor/yt-dlp — Packaged: <resources>/yt-dlp.
import { join } from 'node:path';

export interface YtdlpPathOptions {
  isPackaged: boolean;
  resourcesPath: string;
  projectRoot: string;
  platform?: NodeJS.Platform;
}

export function resolveYtdlpDir(options: YtdlpPathOptions): string {
  if (options.isPackaged) return join(options.resourcesPath, 'yt-dlp');
  return join(options.projectRoot, 'vendor', 'yt-dlp');
}

export function ytdlpBinaryName(platform: NodeJS.Platform = process.platform): string {
  return platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
}

export function resolveYtdlpPath(options: YtdlpPathOptions): string {
  return join(resolveYtdlpDir(options), ytdlpBinaryName(options.platform ?? process.platform));
}
