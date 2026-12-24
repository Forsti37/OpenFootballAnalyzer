// SPDX-License-Identifier: GPL-3.0-only

import { foldDiacritics, parsePositionField } from '@ofa/core';
import { decodeSquadCsvBytes, type SquadCsvEncoding } from './decode';
import type {
  SquadCsvDelimiter,
  SquadCsvLineError,
  SquadCsvParseResult,
  SquadCsvRow,
} from './types';

const HEADER_NUMBER = new Set(['number', 'nummer', 'nr', 'no', '#', 'trikot']);
const HEADER_FIRST = new Set([
  'firstname',
  'first_name',
  'first name',
  'vorname',
  'givenname',
  'given_name',
]);
const HEADER_LAST = new Set([
  'lastname',
  'last_name',
  'last name',
  'nachname',
  'surname',
  'familyname',
  'family_name',
  'name',
]);
const HEADER_POSITION = new Set(['position', 'positions', 'pos', 'positionen']);

function headerKey(cell: string): string {
  return foldDiacritics(cell).trim().toLowerCase().replace(/\s+/g, ' ');
}

function cellAt(cells: string[], index: number): string {
  return cells[index] ?? '';
}

function isHeaderRow(cells: string[]): boolean {
  if (cells.length < 4) return false;
  const a = headerKey(cellAt(cells, 0));
  const b = headerKey(cellAt(cells, 1));
  const c = headerKey(cellAt(cells, 2));
  const d = headerKey(cellAt(cells, 3));
  const looksLikeHeader =
    HEADER_NUMBER.has(a) || HEADER_FIRST.has(b) || HEADER_LAST.has(c) || HEADER_POSITION.has(d);
  if (!looksLikeHeader) return false;
  // Prefer header when the number column is not a shirt number.
  return Number.isNaN(Number.parseInt(cellAt(cells, 0).trim(), 10)) || HEADER_NUMBER.has(a);
}

function countDelimiter(text: string, delimiter: SquadCsvDelimiter): number {
  let count = 0;
  for (const ch of text) {
    if (ch === delimiter) count += 1;
  }
  return count;
}

/** Prefer `;` (de-DE Excel) when both appear; otherwise the one that yields ≥3 separators. */
export function detectDelimiter(sampleLines: string[]): SquadCsvDelimiter {
  let semi = 0;
  let comma = 0;
  for (const line of sampleLines) {
    semi += countDelimiter(line, ';');
    comma += countDelimiter(line, ',');
  }
  if (semi === 0 && comma === 0) return ';';
  if (semi >= comma) return ';';
  return ',';
}

function splitLine(line: string, delimiter: SquadCsvDelimiter): string[] {
  // RFC-4180 style: quoted fields may contain the delimiter and doubled quotes ("").
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line.charAt(i);
    if (inQuotes) {
      if (ch === '"') {
        if (line.charAt(i + 1) === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"' && current.trim().length === 0) {
      current = '';
      inQuotes = true;
    } else if (ch === delimiter) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function splitLines(text: string): string[] {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
}

/** Shirt numbers 0–99 (1–2 digits; leading zeros allowed). */
function parseShirtNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d{1,2}$/.test(trimmed)) return null;
  return Number.parseInt(trimmed, 10);
}

function parseDataRow(
  lineNumber: number,
  cells: string[],
): { row?: SquadCsvRow; errors: SquadCsvLineError[] } {
  const errors: SquadCsvLineError[] = [];

  if (cells.length !== 4) {
    errors.push({
      line: lineNumber,
      code: 'column_count',
      message: `Expected 4 columns (number;firstName;lastName;position), got ${cells.length}`,
    });
    return { errors };
  }

  const numberRaw = cellAt(cells, 0);
  const firstName = cellAt(cells, 1);
  const lastName = cellAt(cells, 2);
  const positionRaw = cellAt(cells, 3);

  const shirt = parseShirtNumber(numberRaw);
  if (shirt === null) {
    errors.push({
      line: lineNumber,
      code: 'invalid_number',
      message: `Invalid shirt number "${numberRaw}"`,
    });
  }

  if (firstName.length === 0) {
    errors.push({
      line: lineNumber,
      code: 'missing_first_name',
      message: 'Missing first name',
    });
  }
  if (lastName.length === 0) {
    errors.push({
      line: lineNumber,
      code: 'missing_last_name',
      message: 'Missing last name',
    });
  }

  const { positions, unknown } = parsePositionField(positionRaw);
  if (positionRaw.trim().length === 0) {
    errors.push({
      line: lineNumber,
      code: 'missing_position',
      message: 'Missing position',
    });
  } else if (unknown.length > 0 || positions.length === 0) {
    errors.push({
      line: lineNumber,
      code: 'unknown_position',
      message: `Unknown position "${positionRaw.trim()}"`,
    });
  }

  if (errors.length > 0 || shirt === null) return { errors };

  return {
    row: {
      line: lineNumber,
      number: shirt,
      firstName,
      lastName,
      positions,
    },
    errors: [],
  };
}

function parseDecodedText(text: string, encoding: SquadCsvEncoding): SquadCsvParseResult {
  const lines = splitLines(text);
  const nonEmpty = lines
    .map((content, index) => ({ content, line: index + 1 }))
    .filter(({ content }) => content.trim().length > 0);

  const delimiter = detectDelimiter(nonEmpty.slice(0, 5).map((l) => l.content));
  const rows: SquadCsvRow[] = [];
  const errors: SquadCsvLineError[] = [];
  let headerSkipped = false;
  let startIndex = 0;

  const first = nonEmpty[0];
  if (first !== undefined) {
    const firstCells = splitLine(first.content, delimiter);
    if (isHeaderRow(firstCells)) {
      headerSkipped = true;
      startIndex = 1;
    }
  }

  for (let i = startIndex; i < nonEmpty.length; i += 1) {
    const entry = nonEmpty[i];
    if (entry === undefined) continue;
    const cells = splitLine(entry.content, delimiter);
    const { row, errors: lineErrors } = parseDataRow(entry.line, cells);
    errors.push(...lineErrors);
    if (row) rows.push(row);
  }

  return { encoding, delimiter, headerSkipped, rows, errors };
}

/**
 * Parse a squad CSV. Accepts a decoded string or raw bytes (UTF-8 / Windows-1252).
 * Format: `number;firstName;lastName;position` (`,` also accepted).
 */
export function parseSquadCsv(input: string | Uint8Array): SquadCsvParseResult {
  if (typeof input === 'string') {
    return parseDecodedText(input, 'utf-8');
  }
  const { text, encoding } = decodeSquadCsvBytes(input);
  return parseDecodedText(text, encoding);
}
