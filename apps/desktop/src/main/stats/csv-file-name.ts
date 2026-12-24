// SPDX-License-Identifier: GPL-3.0-only
// Turns a renderer-supplied name hint into a safe single path segment ending in .csv.

const FALLBACK = 'statistik';

export function sanitizeCsvFileName(hint: string): string {
  const base = hint
    // eslint-disable-next-line no-control-regex -- control characters are exactly what we strip
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, ' ')
    .replace(/\.{2,}/g, ' ')
    .replace(/\.csv$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|[. ]+$/g, '')
    .slice(0, 100)
    .trim();
  const safe = /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(base) ? `${base}_` : base;
  return `${safe === '' ? FALLBACK : safe}.csv`;
}
