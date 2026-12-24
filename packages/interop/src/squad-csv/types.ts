// SPDX-License-Identifier: GPL-3.0-only

import type { Position } from '@ofa/core';
import type { SquadCsvEncoding } from './decode';

export type SquadCsvDelimiter = ';' | ',';

export interface SquadCsvRow {
  /** 1-based line number in the source text (after decoding). */
  line: number;
  number: number;
  firstName: string;
  lastName: string;
  positions: Position[];
}

export type SquadCsvErrorCode =
  | 'column_count'
  | 'invalid_number'
  | 'missing_first_name'
  | 'missing_last_name'
  | 'missing_position'
  | 'unknown_position';

export interface SquadCsvLineError {
  line: number;
  code: SquadCsvErrorCode;
  message: string;
}

export interface SquadCsvParseResult {
  encoding: SquadCsvEncoding;
  delimiter: SquadCsvDelimiter;
  /** True when the first non-empty line was treated as a header and skipped. */
  headerSkipped: boolean;
  rows: SquadCsvRow[];
  errors: SquadCsvLineError[];
}
