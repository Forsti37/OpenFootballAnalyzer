// SPDX-License-Identifier: GPL-3.0-only
// @ofa/interop — Exporters/importers: Sportscode XML, CSV, OFA JSON, EDL/FCPXML.
export const PACKAGE_NAME = '@ofa/interop';

export {
  decodeSquadCsvBytes,
  decodeUtf8,
  decodeWindows1252,
  detectDelimiter,
  encodeUtf8,
  isValidUtf8,
  parseSquadCsv,
  stripUtf8Bom,
  type SquadCsvDelimiter,
  type SquadCsvEncoding,
  type SquadCsvErrorCode,
  type SquadCsvLineError,
  type SquadCsvParseResult,
  type SquadCsvRow,
} from './squad-csv';

export { tableToCsv, type TableCsvOptions } from './table-csv';

export * from './ofa-json';

export * from './sportscode-xml';

export * from './time-base';

export * from './tags-csv';
