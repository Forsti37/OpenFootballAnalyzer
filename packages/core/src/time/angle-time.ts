// SPDX-License-Identifier: GPL-3.0-only
// SYNC-1/2: conversion between the master timeline and the media time of one angle (ADR 0003:
// `sourceTime = master − offsetMs`). The only place that knows this formula.

/** The fields of a video source that place it on the master timeline. */
export interface AngleTiming {
  /** Master time at which this angle's first frame was filmed; negative = started earlier. */
  offsetMs: number;
  /** 0 = unknown (YouTube before its first load, a recording that is still running). */
  durationMs: number;
}

export function masterToSourceMs(masterMs: number, angle: Pick<AngleTiming, 'offsetMs'>): number {
  return masterMs - angle.offsetMs;
}

export function sourceToMasterMs(sourceMs: number, angle: Pick<AngleTiming, 'offsetMs'>): number {
  return sourceMs + angle.offsetMs;
}

/** The offset under which both videos show the same moment right now. */
export function offsetFromSameMoment(masterMs: number, sourceMs: number): number {
  return Math.round(masterMs) - Math.round(sourceMs);
}

/** Whether the angle has a picture at this master time. An unknown length counts as endless. */
export function angleCovers(masterMs: number, angle: AngleTiming): boolean {
  const sourceMs = masterToSourceMs(masterMs, angle);
  return sourceMs >= 0 && (angle.durationMs <= 0 || sourceMs <= angle.durationMs);
}

/** The timeline runs from 0 (start of the main video) to the end of the angle that ends last. */
export function masterSpanMs(angles: readonly AngleTiming[]): number {
  return angles.reduce(
    (end, angle) => (angle.durationMs > 0 ? Math.max(end, angle.offsetMs + angle.durationMs) : end),
    0,
  );
}
