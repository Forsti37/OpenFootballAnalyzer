// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { contrastRatio, contrastText, parseHexColor, relativeLuminance } from './contrast';

describe('parseHexColor', () => {
  it('parses #RRGGBB case-insensitively', () => {
    expect(parseHexColor('#3D8BFD')).toEqual([61, 139, 253]);
    expect(parseHexColor('#3d8bfd')).toEqual([61, 139, 253]);
  });

  it('rejects other formats', () => {
    expect(() => parseHexColor('#fff')).toThrow();
    expect(() => parseHexColor('red')).toThrow();
  });
});

describe('contrast', () => {
  it('has WCAG reference values for black and white', () => {
    expect(relativeLuminance('#000000')).toBe(0);
    expect(relativeLuminance('#FFFFFF')).toBeCloseTo(1, 10);
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 10);
    expect(contrastRatio('#FFFFFF', '#000000')).toBeCloseTo(21, 10);
  });

  it('picks black text on the default accent (matches tokens.css)', () => {
    expect(contrastText('#3D8BFD')).toBe('#000000');
  });

  it('picks white text on dark club colors and black on light ones', () => {
    expect(contrastText('#8B0000')).toBe('#FFFFFF'); // dark red
    expect(contrastText('#0B3D91')).toBe('#FFFFFF'); // navy
    expect(contrastText('#FFD700')).toBe('#000000'); // gold
  });
});
