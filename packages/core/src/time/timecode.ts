// SPDX-License-Identifier: GPL-3.0-only
// Master-timeline helpers (ADR 0003): integer milliseconds, rational fps from ffprobe.

export interface RationalFps {
  readonly num: number;
  readonly den: number;
}

/** Duration of one frame in milliseconds (may be fractional; callers round for seeks). */
export function frameDurationMs(fps: RationalFps): number {
  if (fps.num <= 0 || fps.den <= 0) throw new RangeError('fps must be positive');
  return (1000 * fps.den) / fps.num;
}

/** Frame length rounded to the nearest integer ms (HTMLMediaElement seeks are ms-granular enough). */
export function frameStepMs(fps: RationalFps): number {
  return Math.max(1, Math.round(frameDurationMs(fps)));
}

export function clampMediaMs(ms: number, durationMs: number): number {
  if (!Number.isFinite(ms)) return 0;
  if (durationMs <= 0) return 0;
  return Math.min(durationMs, Math.max(0, Math.round(ms)));
}

export function seekByMs(currentMs: number, deltaMs: number, durationMs: number): number {
  return clampMediaMs(currentMs + deltaMs, durationMs);
}

/** Index of the frame shown at `ms` (ms is a rounded presentation time, hence the +0.5). */
export function frameIndexAt(ms: number, fps: RationalFps): number {
  return Math.floor(((ms + 0.5) * fps.num) / (fps.den * 1000));
}

/**
 * Steps by whole frames. Works on frame indices, not on a rounded per-frame ms delta: at
 * 29.97 fps a 33 ms step lands before frame 1 (33.37 ms) and repeats frame 0 (ADR 0003).
 * Seeks to the first whole ms inside the target frame, so the browser shows exactly that frame.
 */
export function seekByFrames(
  currentMs: number,
  frames: number,
  fps: RationalFps,
  durationMs: number,
): number {
  const target = Math.max(0, frameIndexAt(currentMs, fps) + frames);
  return clampMediaMs(Math.ceil((target * fps.den * 1000) / fps.num), durationMs);
}

/**
 * Formats master-timeline ms as `HH:MM:SS.cc` (centiseconds) for the transport clock.
 * Always includes hours so the width stays stable during a match.
 */
export function formatTimecode(ms: number): string {
  const total = Math.max(0, Math.round(ms));
  const centiseconds = Math.floor((total % 1000) / 10);
  const totalSeconds = Math.floor(total / 1000);
  const seconds = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const minutes = totalMinutes % 60;
  const hours = Math.floor(totalMinutes / 60);
  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  const cs = String(centiseconds).padStart(2, '0');
  return `${hh}:${mm}:${ss}.${cs}`;
}

/** Preferred local-MP4 codecs (SRC-1): H.264 video + AAC audio (or silent). */
export function needsCodecWarning(videoCodec: string, audioCodec: string | null): boolean {
  const video = videoCodec.toLowerCase();
  const videoOk = video === 'h264' || video === 'avc1' || video === 'avc';
  if (!videoOk) return true;
  if (audioCodec === null) return false;
  const audio = audioCodec.toLowerCase();
  return audio !== 'aac' && audio !== 'mp4a';
}

/** Shuttle rates used by J/L (SPEC KEY-3: repeat = faster). */
export const SHUTTLE_RATES = [1, 2, 4, 8] as const;
export type ShuttleRate = (typeof SHUTTLE_RATES)[number];

/**
 * Next shuttle magnitude when the user presses (or holds) J/L.
 * `current` null = first press → 1× in `direction`.
 */
export function nextShuttleRate(current: number | null): ShuttleRate {
  if (current === null || current <= 0) return 1;
  const idx = SHUTTLE_RATES.findIndex((rate) => rate === current);
  if (idx < 0) return 1;
  return SHUTTLE_RATES[Math.min(SHUTTLE_RATES.length - 1, idx + 1)] ?? 8;
}

/**
 * Parses a typed match time — `45`, `45:00`, `1:02:30` (minutes, mm:ss or h:mm:ss) — into ms.
 * Returns null for anything else, so filter inputs can show "invalid" instead of guessing.
 */
export function parseClockInput(input: string): number | null {
  const value = input.trim();
  if (!/^\d{1,3}(:[0-5]\d){0,2}$/.test(value)) return null;
  const parts = value.split(':').map(Number);
  if (parts.length === 1) return (parts[0] ?? 0) * 60_000;
  const [a = 0, b = 0, c] = parts;
  return c === undefined ? (a * 60 + b) * 1000 : ((a * 60 + b) * 60 + c) * 1000;
}
