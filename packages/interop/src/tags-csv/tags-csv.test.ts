// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import deBasic from '../../test/golden/tags-csv/de-basic.csv?raw';
import en from '../../test/golden/tags-csv/en.csv?raw';
import filtered from '../../test/golden/tags-csv/filtered.csv?raw';
import matchTime from '../../test/golden/tags-csv/match-time.csv?raw';
import offset from '../../test/golden/tags-csv/offset.csv?raw';
import { buildTagsCsv, buildTagsCsvRows, formatClock } from './build';
import { tagsCsvDoc, tagsCsvScenarios } from './test-scenarios';

const GOLDEN: Record<string, string> = {
  'de-basic': deBasic,
  en,
  filtered,
  offset,
  'match-time': matchTime,
};

describe('tags CSV golden files', () => {
  // Byte-exact; regenerate with `pnpm --filter @ofa/interop golden:write-csv`.
  for (const s of tagsCsvScenarios) {
    it(s.name, () => {
      const csv = buildTagsCsv(s.doc, s.options);
      expect(csv.startsWith('\uFEFF')).toBe(true);
      expect(csv).toBe(GOLDEN[s.name]);
    });
  }

  it('adds period and match time at the end', () => {
    expect(deBasic.split('\r\n')[0]).toMatch(/;Notiz;Abschnitt;Spielminute$/);
    expect(matchTime).toContain(";1. HZ;1'");
    expect(matchTime).toContain(";2. HZ;10+3'");
  });

  it('protects against formula injection and keeps ";" labels quoted', () => {
    expect(deBasic).toContain(`'=HYPERLINK`);
    expect(deBasic).toContain('"Ergebnis: Tor; Kopfball"');
  });
});

describe('buildTagsCsvRows', () => {
  it('has a localised header and sorts by start then id', () => {
    const rows = buildTagsCsvRows(tagsCsvDoc, { language: 'en' });
    expect(rows[0]?.[3]).toBe('Duration (s)');
    expect(rows.slice(1).map((r) => r[4])).toEqual(['Cross', 'Shot', 'Cross', 'Pressing', 'Shot']);
  });

  it('applies the time offset and clamps at zero', () => {
    const rows = buildTagsCsvRows(tagsCsvDoc, { language: 'de', timeOffsetMs: 60_000 });
    expect(rows[1]?.slice(0, 4)).toEqual(['0:00.0', '0:00.0', '0.0', '0.0']);
    expect(rows[4]?.slice(0, 4)).toEqual(['0:01.0', '0:15.5', '1.0', '14.5']);
  });
});

describe('formatClock', () => {
  it('formats m:ss.s and h:mm:ss.s', () => {
    expect(formatClock(5000)).toBe('0:05.0');
    expect(formatClock(754_500)).toBe('12:34.5');
    expect(formatClock(3_599_950)).toBe('1:00:00.0');
    expect(formatClock(3_725_450)).toBe('1:02:05.5');
  });
});
