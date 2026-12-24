// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { POSITIONS, isPosition, parsePositionField, parsePositionLabel } from './position';

describe('Position', () => {
  it('exposes the fixed id list', () => {
    expect(POSITIONS).toEqual(['GK', 'CB', 'FB', 'DM', 'CM', 'AM', 'W', 'ST']);
  });

  it('accepts canonical ids', () => {
    expect(isPosition('GK')).toBe(true);
    expect(isPosition('XX')).toBe(false);
    expect(parsePositionLabel('ST')).toBe('ST');
    expect(parsePositionLabel('am')).toBe('AM');
  });

  it('maps German and English synonyms', () => {
    expect(parsePositionLabel('Tor')).toBe('GK');
    expect(parsePositionLabel('Torwart')).toBe('GK');
    expect(parsePositionLabel('Verteidiger')).toBe('CB');
    expect(parsePositionLabel('Innenverteidiger')).toBe('CB');
    expect(parsePositionLabel('Außenverteidiger')).toBe('FB');
    expect(parsePositionLabel('Flügel')).toBe('W');
    expect(parsePositionLabel('Stürmer')).toBe('ST');
    expect(parsePositionLabel('goalkeeper')).toBe('GK');
    expect(parsePositionLabel('centre back')).toBe('CB');
    expect(parsePositionLabel('winger')).toBe('W');
    expect(parsePositionLabel('striker')).toBe('ST');
  });

  it('parses multi-position cells', () => {
    expect(parsePositionField('AM/W')).toEqual({
      positions: ['AM', 'W'],
      unknown: [],
    });
    expect(parsePositionField('IV | ZM')).toEqual({
      positions: ['CB', 'CM'],
      unknown: [],
    });
  });

  it('collects unknown tokens', () => {
    expect(parsePositionField('GK/Libero')).toEqual({
      positions: ['GK'],
      unknown: ['Libero'],
    });
    expect(parsePositionLabel('')).toBeNull();
    expect(parsePositionLabel('  ')).toBeNull();
  });
});
