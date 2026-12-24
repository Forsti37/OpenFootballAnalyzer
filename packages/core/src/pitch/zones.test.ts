// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { PITCH_ZONE_IDS, isPitchZoneId, normalisePitchPos, zoneOf } from './zones';

describe('pitch zones', () => {
  it('has 15 distinct zones', () => {
    expect(new Set(PITCH_ZONE_IDS).size).toBe(15);
  });

  it('maps thirds along x and channels along y', () => {
    expect(zoneOf({ x: 0.05, y: 0.5 })).toBe('defensive-centre');
    expect(zoneOf({ x: 0.5, y: 0.1 })).toBe('middle-leftWing');
    expect(zoneOf({ x: 0.9, y: 0.3 })).toBe('attacking-leftHalf');
    expect(zoneOf({ x: 0.9, y: 0.7 })).toBe('attacking-rightHalf');
    expect(zoneOf({ x: 0.7, y: 0.95 })).toBe('attacking-rightWing');
  });

  it('puts the edges into the outer bands and clamps out-of-range values', () => {
    expect(zoneOf({ x: 1, y: 1 })).toBe('attacking-rightWing');
    expect(zoneOf({ x: 0, y: 0 })).toBe('defensive-leftWing');
    expect(zoneOf({ x: -3, y: 9 })).toBe('defensive-rightWing');
  });

  it('normalises positions to 3 decimals inside the pitch', () => {
    expect(normalisePitchPos({ x: 0.123456, y: 1.2 })).toEqual({ x: 0.123, y: 1 });
  });

  it('recognises zone ids', () => {
    expect(isPitchZoneId('middle-centre')).toBe(true);
    expect(isPitchZoneId('middle-left')).toBe(false);
  });
});
