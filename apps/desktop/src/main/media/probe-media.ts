// SPDX-License-Identifier: GPL-3.0-only
// Runs ffprobe -print_format json and maps the result to MediaInfo (zod-validated).
import { spawn } from 'node:child_process';
import { mediaInfoSchema, type MediaInfo, type RationalFps } from '@ofa/ipc';

interface FfprobeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  r_frame_rate?: string;
}

interface FfprobeFormat {
  duration?: string;
}

interface FfprobeJson {
  streams?: FfprobeStream[];
  format?: FfprobeFormat;
}

export class ProbeMediaError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'ProbeMediaError';
  }
}

function parseRational(raw: string | undefined): RationalFps | null {
  if (raw === undefined || raw === '0/0') return null;
  const match = /^(\d+)\/(\d+)$/.exec(raw);
  if (!match) return null;
  const num = Number(match[1]);
  const den = Number(match[2]);
  if (!Number.isInteger(num) || !Number.isInteger(den) || num <= 0 || den <= 0) return null;
  return { num, den };
}

function mapFfprobeJson(raw: FfprobeJson): MediaInfo {
  const video = raw.streams?.find((s) => s.codec_type === 'video');
  if (!video) throw new ProbeMediaError('No video stream found');
  if (video.codec_name === undefined || video.codec_name === '') {
    throw new ProbeMediaError('Video stream has no codec_name');
  }
  if (video.width === undefined || video.height === undefined) {
    throw new ProbeMediaError('Video stream missing width/height');
  }

  const fps = parseRational(video.r_frame_rate);
  if (fps === null) throw new ProbeMediaError(`Invalid r_frame_rate: ${video.r_frame_rate ?? ''}`);

  const durationSec = Number(raw.format?.duration);
  if (!Number.isFinite(durationSec) || durationSec < 0) {
    throw new ProbeMediaError('Missing or invalid format.duration');
  }

  const audio = raw.streams?.find((s) => s.codec_type === 'audio');
  const audioCodec =
    audio?.codec_name !== undefined && audio.codec_name !== '' ? audio.codec_name : null;

  return mediaInfoSchema.parse({
    durationMs: Math.round(durationSec * 1000),
    fps,
    width: video.width,
    height: video.height,
    videoCodec: video.codec_name,
    audioCodec,
  });
}

/** Exported for unit tests that feed synthetic ffprobe JSON. */
export function mediaInfoFromFfprobeJson(raw: unknown): MediaInfo {
  return mapFfprobeJson(raw as FfprobeJson);
}

export interface RunFfprobeOptions {
  /** Input options placed before the input (e.g. `-headers`). Never logged. */
  inputArgs?: readonly string[];
  /** Kill ffprobe after this many ms (remote inputs can hang). */
  timeoutMs?: number;
}

export function runFfprobe(
  ffprobePath: string,
  filePath: string,
  options: RunFfprobeOptions = {},
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      ffprobePath,
      [
        '-v',
        'error',
        '-print_format',
        'json',
        '-show_format',
        '-show_streams',
        ...(options.inputArgs ?? []),
        filePath,
      ],
      { windowsHide: true },
    );
    const timer =
      options.timeoutMs === undefined
        ? undefined
        : setTimeout(() => {
            child.kill();
          }, options.timeoutMs);
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(new ProbeMediaError(`Failed to start ffprobe: ${error.message}`, { cause: error }));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(
          new ProbeMediaError(`ffprobe exited ${String(code)}: ${stderr.trim() || 'no stderr'}`),
        );
        return;
      }
      try {
        resolve(JSON.parse(stdout) as unknown);
      } catch (error) {
        reject(new ProbeMediaError('ffprobe returned invalid JSON', { cause: error }));
      }
    });
  });
}

export type ProbeMediaFn = (filePath: string, ffprobePath: string) => Promise<MediaInfo>;

/**
 * Probe a local media file with ffprobe.
 * @param filePath absolute path to the media file
 * @param ffprobePath path to the ffprobe binary (from resolveFfprobePath, or system for tests)
 */
export async function probeMedia(filePath: string, ffprobePath: string): Promise<MediaInfo> {
  const json = await runFfprobe(ffprobePath, filePath);
  try {
    return mediaInfoFromFfprobeJson(json);
  } catch (error) {
    if (error instanceof ProbeMediaError) throw error;
    throw new ProbeMediaError('Failed to map ffprobe output', { cause: error });
  }
}
