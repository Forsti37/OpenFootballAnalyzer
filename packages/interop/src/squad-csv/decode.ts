// SPDX-License-Identifier: GPL-3.0-only

export type SquadCsvEncoding = 'utf-8' | 'windows-1252';

const UTF8_BOM = [0xef, 0xbb, 0xbf] as const;

/** Windows-1252 bytes 0x80–0x9F → Unicode (others map 1:1). */
const WINDOWS_1252_80_9F: readonly number[] = [
  0x20ac, 0x81, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039,
  0x0152, 0x8d, 0x017d, 0x8f, 0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc,
  0x2122, 0x0161, 0x203a, 0x0153, 0x9d, 0x017e, 0x0178,
];

function byteAt(bytes: Uint8Array, index: number): number | undefined {
  return bytes[index];
}

export function stripUtf8Bom(bytes: Uint8Array): { bytes: Uint8Array; hadBom: boolean } {
  if (
    bytes.length >= 3 &&
    byteAt(bytes, 0) === UTF8_BOM[0] &&
    byteAt(bytes, 1) === UTF8_BOM[1] &&
    byteAt(bytes, 2) === UTF8_BOM[2]
  ) {
    return { bytes: bytes.subarray(3), hadBom: true };
  }
  return { bytes, hadBom: false };
}

/** True when `bytes` is well-formed UTF-8 (no overlongs / surrogates). */
export function isValidUtf8(bytes: Uint8Array): boolean {
  let i = 0;
  while (i < bytes.length) {
    const b0 = byteAt(bytes, i);
    if (b0 === undefined) return false;
    if (b0 <= 0x7f) {
      i += 1;
      continue;
    }

    let expected: number;
    let minCode: number;
    let code: number;
    if (b0 >= 0xc2 && b0 <= 0xdf) {
      expected = 1;
      minCode = 0x80;
      code = b0 & 0x1f;
    } else if (b0 >= 0xe0 && b0 <= 0xef) {
      expected = 2;
      minCode = 0x800;
      code = b0 & 0x0f;
    } else if (b0 >= 0xf0 && b0 <= 0xf4) {
      expected = 3;
      minCode = 0x10000;
      code = b0 & 0x07;
    } else {
      return false;
    }

    if (i + expected >= bytes.length) return false;
    for (let j = 1; j <= expected; j += 1) {
      const bj = byteAt(bytes, i + j);
      if (bj === undefined || bj < 0x80 || bj > 0xbf) return false;
      code = (code << 6) | (bj & 0x3f);
    }
    if (code < minCode || code > 0x10ffff) return false;
    if (code >= 0xd800 && code <= 0xdfff) return false;

    const b1 = byteAt(bytes, i + 1);
    if (b1 === undefined) return false;
    if (b0 === 0xe0 && b1 < 0xa0) return false;
    if (b0 === 0xed && b1 > 0x9f) return false;
    if (b0 === 0xf0 && b1 < 0x90) return false;
    if (b0 === 0xf4 && b1 > 0x8f) return false;
    i += 1 + expected;
  }
  return true;
}

/** Encode a JS string as UTF-8 bytes (for tests and round-trips). */
export function encodeUtf8(text: string): Uint8Array {
  const out: number[] = [];
  for (const char of text) {
    const cp = char.codePointAt(0);
    if (cp === undefined) continue;
    if (cp <= 0x7f) {
      out.push(cp);
    } else if (cp <= 0x7ff) {
      out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else if (cp <= 0xffff) {
      out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      out.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
    }
  }
  return Uint8Array.from(out);
}

export function decodeUtf8(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b0 = byteAt(bytes, i);
    if (b0 === undefined) break;
    if (b0 <= 0x7f) {
      out += String.fromCharCode(b0);
      i += 1;
      continue;
    }

    let expected: number;
    let code: number;
    if (b0 >= 0xc2 && b0 <= 0xdf) {
      expected = 1;
      code = b0 & 0x1f;
    } else if (b0 >= 0xe0 && b0 <= 0xef) {
      expected = 2;
      code = b0 & 0x0f;
    } else {
      expected = 3;
      code = b0 & 0x07;
    }

    for (let j = 1; j <= expected; j += 1) {
      const bj = byteAt(bytes, i + j);
      if (bj === undefined) {
        return out;
      }
      code = (code << 6) | (bj & 0x3f);
    }
    out += String.fromCodePoint(code);
    i += 1 + expected;
  }
  return out;
}

export function decodeWindows1252(bytes: Uint8Array): string {
  let out = '';
  for (const b of bytes) {
    if (b >= 0x80 && b <= 0x9f) {
      const mapped = WINDOWS_1252_80_9F[b - 0x80];
      out += String.fromCharCode(mapped ?? b);
    } else {
      out += String.fromCharCode(b);
    }
  }
  return out;
}

/**
 * Detect encoding and decode bytes to a JS string.
 * UTF-8 BOM → utf-8; otherwise valid UTF-8 → utf-8; else windows-1252.
 */
export function decodeSquadCsvBytes(input: Uint8Array): {
  text: string;
  encoding: SquadCsvEncoding;
} {
  const { bytes, hadBom } = stripUtf8Bom(input);
  if (hadBom || isValidUtf8(bytes)) {
    return { text: decodeUtf8(bytes), encoding: 'utf-8' };
  }
  return { text: decodeWindows1252(bytes), encoding: 'windows-1252' };
}
