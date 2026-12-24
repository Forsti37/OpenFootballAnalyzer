// SPDX-License-Identifier: GPL-3.0-only
// TAG-5 pitch zones: 3 thirds × 5 channels (decided 2026-12-19).
// Positions are normalised: x = 0 own goal line → 1 opponent goal line (own team attacks
// right, whatever the half); y = 0 the touchline on the left of the attacking direction.
import type { PitchPos } from '../tag/tag';

export const PITCH_THIRDS = ['defensive', 'middle', 'attacking'] as const;
export type PitchThird = (typeof PITCH_THIRDS)[number];

/** Seen in the attacking direction: wing, half-space, centre, half-space, wing. */
export const PITCH_CHANNELS = ['leftWing', 'leftHalf', 'centre', 'rightHalf', 'rightWing'] as const;
export type PitchChannel = (typeof PITCH_CHANNELS)[number];

export type PitchZoneId = `${PitchThird}-${PitchChannel}`;

export const PITCH_ZONE_IDS: readonly PitchZoneId[] = PITCH_THIRDS.flatMap((third) =>
  PITCH_CHANNELS.map((channel): PitchZoneId => `${third}-${channel}`),
);

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/** Rounds to 3 decimals and clamps into the pitch, so stored positions stay small and valid. */
export function normalisePitchPos(pos: PitchPos): PitchPos {
  return {
    x: Math.round(clamp01(pos.x) * 1000) / 1000,
    y: Math.round(clamp01(pos.y) * 1000) / 1000,
  };
}

/** Band index for a 0–1 value split into `count` equal bands; 1.0 belongs to the last band. */
function band(value: number, count: number): number {
  return Math.min(count - 1, Math.floor(clamp01(value) * count));
}

export function zoneParts(pos: PitchPos): { third: PitchThird; channel: PitchChannel } {
  return {
    third: PITCH_THIRDS[band(pos.x, PITCH_THIRDS.length)] ?? 'middle',
    channel: PITCH_CHANNELS[band(pos.y, PITCH_CHANNELS.length)] ?? 'centre',
  };
}

export function zoneOf(pos: PitchPos): PitchZoneId {
  const { third, channel } = zoneParts(pos);
  return `${third}-${channel}`;
}

export function isPitchZoneId(value: string): value is PitchZoneId {
  return (PITCH_ZONE_IDS as readonly string[]).includes(value);
}
