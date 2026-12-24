// SPDX-License-Identifier: GPL-3.0-only
// PRJ-1: a project is one match, stored as a portable folder `<Name>.ofa/` (ADR 0002).
// Everything inside is referenced by relative paths so the folder can move between PCs.

export const PROJECT_EXTENSION = '.ofa';
export const PROJECT_DB_FILE = 'project.sqlite';
export const PROJECT_LOCK_FILE = '.lock';
export const PROJECT_SUBFOLDERS = ['media', 'recordings', 'renders', 'tracking', 'thumbs'] as const;
export type ProjectSubfolder = (typeof PROJECT_SUBFOLDERS)[number];

const MAX_NAME_LENGTH = 80;
// Characters Windows does not allow in file names, plus ASCII control characters.
// eslint-disable-next-line no-control-regex -- control characters are exactly what we strip
const INVALID_CHARS = /[<>:"/\\|?*\u0000-\u001f]/g;
const RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/**
 * Turns a user-entered match name into a safe folder base name (without `.ofa`), or null if
 * nothing usable remains. Keeps umlauts and spaces: "U14 – FC Bergtal 12.04." stays readable.
 */
export function sanitizeProjectName(input: string): string | null {
  let name = input.normalize('NFC').replace(INVALID_CHARS, ' ').replace(/\s+/g, ' ').trim();
  if (name.toLowerCase().endsWith(PROJECT_EXTENSION)) {
    name = name.slice(0, -PROJECT_EXTENSION.length).trim();
  }
  // Windows silently drops trailing dots and spaces, which would make two names collide.
  name = name.slice(0, MAX_NAME_LENGTH).replace(/[. ]+$/, '');
  if (name === '') return null;
  return RESERVED_NAMES.test(name) ? `_${name}` : name;
}

export function projectFolderName(sanitizedName: string): string {
  return `${sanitizedName}${PROJECT_EXTENSION}`;
}
