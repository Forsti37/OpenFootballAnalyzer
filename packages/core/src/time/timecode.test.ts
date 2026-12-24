// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import {
  clampMediaMs,
  formatTimecode,
  frameDurationMs,
  frameIndexAt,
  parseClockInput,
  frameStepMs,
  needsCodecWarning,
  nextShuttleRate,
  seekByFrames,
  seekByMs,
} from './timecode';

describe('frameDurationMs / frameStepMs', () => {
  it('handles 25 fps and NTSC', () => {
    expect(frameDurationMs({ num: 25, den: 1 })).toBe(40);
    expect(frameStepMs({ num: 25, den: 1 })).toBe(40);
    expect(frameDurationMs({ num: 30000, den: 1001 })).toBeCloseTo(1001 / 30, 5);
    expect(frameStepMs({ num: 30000, den: 1001 })).toBe(33);
  });
});

describe('seek helpers', () => {
  it('clamps and steps by ms / frames', () => {
    expect(clampMediaMs(-10, 5000)).toBe(0);
    expect(clampMediaMs(6000, 5000)).toBe(5000);
    expect(seekByMs(1000, -5000, 5000)).toBe(0);
    expect(seekByMs(4800, 500, 5000)).toBe(5000);
    expect(seekByFrames(0, 1, { num: 25, den: 1 }, 5000)).toBe(40);
    expect(seekByFrames(40, -1, { num: 25, den: 1 }, 5000)).toBe(0);
  });

  it('steps exactly one frame at a time on NTSC rates without drift', () => {
    const fps = { num: 30000, den: 1001 };
    let ms = 0;
    for (let frame = 1; frame <= 300; frame += 1) {
      ms = seekByFrames(ms, 1, fps, 60_000);
      expect(frameIndexAt(ms, fps)).toBe(frame);
      // Inside the frame: at or after its exact start, before the next one.
      expect(ms).toBeGreaterThanOrEqual((frame * 1001) / 30);
      expect(ms).toBeLessThan(((frame + 1) * 1001) / 30);
    }
    for (let frame = 299; frame >= 0; frame -= 1) {
      ms = seekByFrames(ms, -1, fps, 60_000);
      expect(frameIndexAt(ms, fps)).toBe(frame);
    }
    // From a rounded presentation time inside frame 1 (33.37 ms → 33), +1 reaches frame 2.
    expect(frameIndexAt(seekByFrames(33, 1, fps, 60_000), fps)).toBe(2);
    expect(
      frameIndexAt(seekByFrames(0, 10, { num: 60000, den: 1001 }, 60_000), {
        num: 60000,
        den: 1001,
      }),
    ).toBe(10);
  });
});

describe('formatTimecode', () => {
  it('formats with hours and centiseconds', () => {
    expect(formatTimecode(0)).toBe('00:00:00.00');
    expect(formatTimecode(1240)).toBe('00:00:01.24');
    expect(formatTimecode(3_661_230)).toBe('01:01:01.23');
  });
});

describe('needsCodecWarning', () => {
  it('accepts H.264/AAC and silent H.264', () => {
    expect(needsCodecWarning('h264', 'aac')).toBe(false);
    expect(needsCodecWarning('avc1', 'mp4a')).toBe(false);
    expect(needsCodecWarning('h264', null)).toBe(false);
  });

  it('warns on other codecs', () => {
    expect(needsCodecWarning('hevc', 'aac')).toBe(true);
    expect(needsCodecWarning('h264', 'mp3')).toBe(true);
  });
});

describe('nextShuttleRate', () => {
  it('ramps 1 → 2 → 4 → 8 and stays at 8', () => {
    expect(nextShuttleRate(null)).toBe(1);
    expect(nextShuttleRate(1)).toBe(2);
    expect(nextShuttleRate(2)).toBe(4);
    expect(nextShuttleRate(4)).toBe(8);
    expect(nextShuttleRate(8)).toBe(8);
  });
});

describe('parseClockInput', () => {
  it('reads minutes, mm:ss and h:mm:ss', () => {
    expect(parseClockInput('45')).toBe(2_700_000);
    expect(parseClockInput(' 45:30 ')).toBe(2_730_000);
    expect(parseClockInput('90:00')).toBe(5_400_000);
    expect(parseClockInput('1:02:05')).toBe(3_725_000);
  });

  it('rejects anything ambiguous', () => {
    for (const bad of ['', 'abc', '45:7', '45:60', '1:2:3:4', '-5', '12.5']) {
      expect(parseClockInput(bad)).toBeNull();
    }
  });
});
