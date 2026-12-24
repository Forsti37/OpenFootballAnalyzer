// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import {
  decodeSquadCsvBytes,
  decodeWindows1252,
  encodeUtf8,
  isValidUtf8,
  stripUtf8Bom,
} from './decode';

describe('squad-csv decode', () => {
  it('strips a UTF-8 BOM', () => {
    const withBom = Uint8Array.from([0xef, 0xbb, 0xbf, 0x31, 0x3b]);
    const { bytes, hadBom } = stripUtf8Bom(withBom);
    expect(hadBom).toBe(true);
    expect([...bytes]).toEqual([0x31, 0x3b]);
  });

  it('decodes UTF-8 with BOM as utf-8', () => {
    const text = '1;Jürgen;Müller;ST';
    const encoded = encodeUtf8(text);
    const withBom = Uint8Array.from([0xef, 0xbb, 0xbf, ...encoded]);
    const result = decodeSquadCsvBytes(withBom);
    expect(result.encoding).toBe('utf-8');
    expect(result.text).toBe(text);
  });

  it('falls back to Windows-1252 for invalid UTF-8', () => {
    // "Ö" in Windows-1252 is 0xD6; as UTF-8 that byte alone is invalid.
    const bytes = Uint8Array.from([
      0x31,
      0x3b, // 1;
      0x4a,
      0xd6, // JÖ
      0x72,
      0x67,
      0x3b, // rg;
      0x4d,
      0xfc, // Mü (ü = 0xFC in 1252)
      0x6c,
      0x6c,
      0x65,
      0x72,
      0x3b,
      0x53,
      0x54,
    ]);
    expect(isValidUtf8(bytes)).toBe(false);
    const result = decodeSquadCsvBytes(bytes);
    expect(result.encoding).toBe('windows-1252');
    expect(result.text).toBe('1;JÖrg;Müller;ST');
    expect(decodeWindows1252(Uint8Array.from([0xd6]))).toBe('Ö');
  });

  it('keeps valid UTF-8 without BOM', () => {
    const bytes = encodeUtf8('1;José;García;AM');
    const result = decodeSquadCsvBytes(bytes);
    expect(result.encoding).toBe('utf-8');
    expect(result.text).toBe('1;José;García;AM');
  });
});
