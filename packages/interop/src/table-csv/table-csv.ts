// SPDX-License-Identifier: GPL-3.0-only
// Generic table -> CSV writer (stats matrix export). German Excel expects `;` and a UTF-8 BOM.

export interface TableCsvOptions {
  delimiter?: ';' | ',';
  /** Prefix a UTF-8 byte order mark so Excel detects the encoding. Default true. */
  bom?: boolean;
}

const BOM = '\uFEFF';

function escapeField(value: string | number, delimiter: string): string {
  let text = typeof value === 'number' ? String(value) : value;
  // Formula injection: spreadsheets evaluate cells starting with these characters. A leading
  // apostrophe makes Excel/Calc show the text literally. Numbers are never prefixed.
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (text.includes(delimiter) || /["\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function tableToCsv(
  rows: readonly (readonly (string | number)[])[],
  options: TableCsvOptions = {},
): string {
  const delimiter = options.delimiter ?? ';';
  const body = rows.map((row) => row.map((v) => escapeField(v, delimiter)).join(delimiter));
  return (options.bom === false ? '' : BOM) + body.join('\r\n') + (body.length > 0 ? '\r\n' : '');
}
