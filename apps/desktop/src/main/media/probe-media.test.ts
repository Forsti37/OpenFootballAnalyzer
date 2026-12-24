// SPDX-License-Identifier: GPL-3.0-only
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { mediaInfoFromFfprobeJson, probeMedia, ProbeMediaError } from './probe-media';

const fixture = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../test/fixtures/testsrc-5s.mp4',
);

describe('mediaInfoFromFfprobeJson', () => {
  it('maps a typical H.264/AAC probe result', () => {
    const info = mediaInfoFromFfprobeJson({
      streams: [
        {
          codec_type: 'video',
          codec_name: 'h264',
          width: 320,
          height: 240,
          r_frame_rate: '25/1',
        },
        { codec_type: 'audio', codec_name: 'aac' },
      ],
      format: { duration: '5.000000' },
    });
    expect(info).toEqual({
      durationMs: 5000,
      fps: { num: 25, den: 1 },
      width: 320,
      height: 240,
      videoCodec: 'h264',
      audioCodec: 'aac',
    });
  });

  it('allows missing audio', () => {
    const info = mediaInfoFromFfprobeJson({
      streams: [
        {
          codec_type: 'video',
          codec_name: 'h264',
          width: 1920,
          height: 1080,
          r_frame_rate: '30000/1001',
        },
      ],
      format: { duration: '1.5' },
    });
    expect(info.durationMs).toBe(1500);
    expect(info.fps).toEqual({ num: 30000, den: 1001 });
    expect(info.audioCodec).toBeNull();
  });

  it('rejects invalid frame rates and missing video', () => {
    expect(() =>
      mediaInfoFromFfprobeJson({
        streams: [
          { codec_type: 'video', codec_name: 'h264', width: 1, height: 1, r_frame_rate: '0/0' },
        ],
        format: { duration: '1' },
      }),
    ).toThrow(ProbeMediaError);
    expect(() => mediaInfoFromFfprobeJson({ streams: [], format: { duration: '1' } })).toThrow(
      ProbeMediaError,
    );
  });
});

function systemFfprobe(): string | null {
  const result = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['ffprobe'], {
    encoding: 'utf8',
  });
  if (result.status !== 0) return null;
  const path = result.stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find(Boolean);
  return path ?? null;
}

describe('probeMedia (integration)', () => {
  it('probes the committed testsrc fixture when ffprobe is on PATH', async () => {
    const ffprobe = systemFfprobe();
    if (ffprobe === null || !existsSync(fixture)) {
      // Linux CI has ffprobe; local Windows without system ffmpeg skips until vendor is fetched.
      return;
    }
    const info = await probeMedia(fixture, ffprobe);
    expect(info.durationMs).toBe(5000);
    expect(info.fps).toEqual({ num: 25, den: 1 });
    expect(info.width).toBe(320);
    expect(info.height).toBe(240);
    expect(info.videoCodec).toBe('h264');
    expect(info.audioCodec).toBe('aac');
  });
});
