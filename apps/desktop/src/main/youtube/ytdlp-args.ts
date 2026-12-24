// SPDX-License-Identifier: GPL-3.0-only
// Pure yt-dlp argv builder and progress parser. Spawn uses this array; never a shell.
import { youtubeWatchUrl } from './youtube-id';

export interface YtdlpArgsInput {
  videoId: string;
  ffmpegDir: string;
  outputPath: string;
}

export function buildYtdlpArgs(input: YtdlpArgsInput): string[] {
  return [
    // A user/system yt-dlp config could change format, output or add --exec.
    '--ignore-config',
    '--no-playlist',
    '--no-mtime',
    '--newline',
    '--no-colors',
    '--progress',
    '--progress-template',
    'download:%(progress._percent_str)s',
    '--ffmpeg-location',
    input.ffmpegDir,
    '-f',
    'bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]',
    '--merge-output-format',
    'mp4',
    // Output must end in .mp4: merge rewrites any other extension to <name>.mp4.
    '-o',
    // -o is an output template: a literal `%` in the project path (e.g. "100% U14") must be `%%`.
    input.outputPath.replaceAll('%', '%%'),
    youtubeWatchUrl(input.videoId),
  ];
}

/** Progress 0..1 from a yt-dlp `--newline` line, or null. */
export function parseYtdlpProgress(line: string): number | null {
  const match = /download:\s*([0-9]+(?:\.[0-9]+)?)\s*%/.exec(line);
  if (!match?.[1]) return null;
  const percent = Number(match[1]);
  if (!Number.isFinite(percent)) return null;
  return Math.min(1, Math.max(0, percent / 100));
}

export type YtdlpFailure = 'unavailable' | 'private' | 'offline' | 'failed';

export function classifyYtdlpFailure(output: string): YtdlpFailure {
  const text = output.toLowerCase();
  if (
    text.includes('private video') ||
    text.includes('login required') ||
    text.includes('members-only') ||
    text.includes('join this channel')
  ) {
    return 'private';
  }
  if (
    text.includes('confirm your age') ||
    text.includes('age-restricted') ||
    text.includes('inappropriate for some users')
  ) {
    return 'unavailable';
  }
  if (
    text.includes('video unavailable') ||
    text.includes('this video is unavailable') ||
    text.includes('has been removed')
  ) {
    return 'unavailable';
  }
  if (
    text.includes('network is unreachable') ||
    text.includes('failed to resolve') ||
    text.includes('temporary failure in name resolution') ||
    text.includes('urlopen error') ||
    text.includes('connection refused')
  ) {
    return 'offline';
  }
  return 'failed';
}
