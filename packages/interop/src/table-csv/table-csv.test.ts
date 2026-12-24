// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { tableToCsv } from './table-csv';

describe('tableToCsv', () => {
  it('uses ; , BOM and CRLF by default', () => {
    expect(
      tableToCsv([
        ['a', 'b'],
        ['c', 'd'],
      ]),
    ).toBe('\uFEFFa;b\r\nc;d\r\n');
  });
  it('can drop the BOM and switch the delimiter', () => {
    expect(tableToCsv([['a', 'b;c']], { bom: false, delimiter: ',' })).toBe('a,b;c\r\n');
  });
  it('quotes delimiter, quotes and line breaks', () => {
    expect(tableToCsv([['a;b', 'say "hi"', 'x\ny', 'p\rq']], { bom: false })).toBe(
      '"a;b";"say ""hi""";"x\ny";"p\rq"\r\n',
    );
  });
  it('writes numbers plainly', () => {
    expect(tableToCsv([[1, -2, 3.5, 0]], { bom: false })).toBe('1;-2;3.5;0\r\n');
  });
  it('neutralises formula injection in strings only', () => {
    expect(tableToCsv([['=1+1', '+a', '-b', '@c', '\td', 'ok', -5]], { bom: false })).toBe(
      "'=1+1;'+a;'-b;'@c;'\td;ok;-5\r\n",
    );
    expect(tableToCsv([['\rx']], { bom: false })).toBe('"\'\rx"\r\n');
  });
  it('handles empty tables and empty rows', () => {
    expect(tableToCsv([], { bom: false })).toBe('');
    expect(tableToCsv([[], ['a']], { bom: false })).toBe('\r\na\r\n');
  });
});
