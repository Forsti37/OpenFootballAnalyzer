// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { sanitizeCsvFileName } from './csv-file-name';

describe('sanitizeCsvFileName', () => {
  it('appends .csv once', () => {
    expect(sanitizeCsvFileName('Statistik')).toBe('Statistik.csv');
    expect(sanitizeCsvFileName('Statistik.CSV')).toBe('Statistik.csv');
  });
  it('strips path separators and traversal', () => {
    expect(sanitizeCsvFileName('..\\..\\evil/x')).toBe('evil x.csv');
    expect(sanitizeCsvFileName('../../etc')).toBe('etc.csv');
    expect(sanitizeCsvFileName('C:\\Windows\\a')).toBe('C Windows a.csv');
  });
  it('removes reserved characters and control chars', () => {
    expect(sanitizeCsvFileName('a<b>:"c"|?*\u0001d')).toBe('a b c d.csv');
  });
  it('falls back for empty or reserved names', () => {
    expect(sanitizeCsvFileName('...')).toBe('statistik.csv');
    expect(sanitizeCsvFileName('///')).toBe('statistik.csv');
    expect(sanitizeCsvFileName('CON')).toBe('CON_.csv');
  });
  it('limits length', () => {
    expect(sanitizeCsvFileName('a'.repeat(300)).length).toBe(104);
  });
});
