// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { decodeWindows1252, encodeUtf8 } from './decode';
import { detectDelimiter, parseSquadCsv } from './parse';

describe('parseSquadCsv', () => {
  it('parses semicolon CSV with optional header', () => {
    const csv = [
      'number;firstName;lastName;position',
      '1;Manuel;Neuer;Tor',
      '5;Mats;Hummels;Verteidiger',
      '10;Mesut;Özil;AM/W',
    ].join('\n');

    const result = parseSquadCsv(csv);
    expect(result.delimiter).toBe(';');
    expect(result.headerSkipped).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.rows).toEqual([
      {
        line: 2,
        number: 1,
        firstName: 'Manuel',
        lastName: 'Neuer',
        positions: ['GK'],
      },
      {
        line: 3,
        number: 5,
        firstName: 'Mats',
        lastName: 'Hummels',
        positions: ['CB'],
      },
      {
        line: 4,
        number: 10,
        firstName: 'Mesut',
        lastName: 'Özil',
        positions: ['AM', 'W'],
      },
    ]);
  });

  it('parses comma-delimited CSV without header', () => {
    const result = parseSquadCsv('7,Kai,Havertz,ST\n11,Marco,Reus,W');
    expect(result.delimiter).toBe(',');
    expect(result.headerSkipped).toBe(false);
    expect(result.errors).toEqual([]);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toMatchObject({
      number: 7,
      firstName: 'Kai',
      lastName: 'Havertz',
      positions: ['ST'],
    });
  });

  it('skips blank lines and collects per-line errors', () => {
    const csv = [
      'Nummer;Vorname;Nachname;Position',
      '1;Good;Player;GK',
      '',
      'xx;Bad;Number;GK',
      '2;;Missing;ST',
      '3;Only;;ST',
      '4;No;Pos;',
      '5;Unknown;Role;Libero',
      '6;Extra;Columns;ST;oops',
    ].join('\n');

    const result = parseSquadCsv(csv);
    expect(result.headerSkipped).toBe(true);
    expect(result.rows).toEqual([
      {
        line: 2,
        number: 1,
        firstName: 'Good',
        lastName: 'Player',
        positions: ['GK'],
      },
    ]);
    expect(result.errors.map((e) => e.code)).toEqual([
      'invalid_number',
      'missing_first_name',
      'missing_last_name',
      'missing_position',
      'unknown_position',
      'column_count',
    ]);
    expect(result.errors.every((e) => e.line >= 4)).toBe(true);
  });

  it('decodes Windows-1252 bytes and maps English synonyms', () => {
    const line = '9;Erling;Haaland;striker';
    // Build a 1252-only line: Ö=0xD6, ü=0xFC (invalid as UTF-8 alone).
    const bytes = Uint8Array.from(
      Array.from('1;J', (c) => c.charCodeAt(0))
        .concat([0xd6])
        .concat(Array.from('rg;M', (c) => c.charCodeAt(0)))
        .concat([0xfc])
        .concat(Array.from('ller;goalkeeper', (c) => c.charCodeAt(0))),
    );
    expect(decodeWindows1252(Uint8Array.from([0xd6, 0xfc]))).toBe('Öü');

    const result = parseSquadCsv(bytes);
    expect(result.encoding).toBe('windows-1252');
    expect(result.errors).toEqual([]);
    expect(result.rows).toEqual([
      {
        line: 1,
        number: 1,
        firstName: 'JÖrg',
        lastName: 'Müller',
        positions: ['GK'],
      },
    ]);

    const en = parseSquadCsv(line);
    expect(en.rows[0]?.positions).toEqual(['ST']);
  });

  it('handles UTF-8 BOM input', () => {
    const body = 'number;firstName;lastName;position\n1;Ada;Hegerberg;ST';
    const encoded = Uint8Array.from([0xef, 0xbb, 0xbf, ...encodeUtf8(body)]);
    const result = parseSquadCsv(encoded);
    expect(result.encoding).toBe('utf-8');
    expect(result.headerSkipped).toBe(true);
    expect(result.rows[0]?.lastName).toBe('Hegerberg');
  });

  it('detects semicolon when both delimiters appear', () => {
    expect(detectDelimiter(['1;Last, Jr;Name;ST'])).toBe(';');
    expect(detectDelimiter(['1,First,Last,ST'])).toBe(',');
  });

  it('handles quoted fields for ; and , delimiters', () => {
    const semi = parseSquadCsv('"7";"Max";"Muster";"ST"');
    expect(semi.errors).toEqual([]);
    expect(semi.rows[0]).toMatchObject({ number: 7, firstName: 'Max', lastName: 'Muster' });

    const comma = parseSquadCsv('9,"Max, Jr.","O""Brien",ST');
    expect(comma.errors).toEqual([]);
    expect(comma.delimiter).toBe(',');
    expect(comma.rows[0]).toMatchObject({ number: 9, firstName: 'Max, Jr.', lastName: 'O"Brien' });
  });
});
