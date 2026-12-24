// SPDX-License-Identifier: GPL-3.0-only

/** Fixed pitch positions (ids). de/en labels come from i18n. */
export const POSITIONS = ['GK', 'CB', 'FB', 'DM', 'CM', 'AM', 'W', 'ST'] as const;

export type Position = (typeof POSITIONS)[number];

const POSITION_SET: ReadonlySet<string> = new Set(POSITIONS);

/**
 * Common de/en spellings and abbreviations → Position id.
 * Keys are lowercased, diacritics stripped, whitespace collapsed.
 */
const POSITION_SYNONYMS: ReadonlyMap<string, Position> = new Map([
  // GK
  ['gk', 'GK'],
  ['tw', 'GK'],
  ['tor', 'GK'],
  ['torwart', 'GK'],
  ['tormann', 'GK'],
  ['goalkeeper', 'GK'],
  ['goalie', 'GK'],
  ['keeper', 'GK'],
  ['goal keeper', 'GK'],
  // CB
  ['cb', 'CB'],
  ['iv', 'CB'],
  ['innenverteidiger', 'CB'],
  ['verteidiger', 'CB'],
  ['center back', 'CB'],
  ['centre back', 'CB'],
  ['central defender', 'CB'],
  ['centreback', 'CB'],
  ['centerback', 'CB'],
  // FB
  ['fb', 'FB'],
  ['av', 'FB'],
  ['aussenverteidiger', 'FB'],
  ['full back', 'FB'],
  ['fullback', 'FB'],
  ['wing back', 'FB'],
  ['wingback', 'FB'],
  ['lb', 'FB'],
  ['rb', 'FB'],
  ['left back', 'FB'],
  ['right back', 'FB'],
  ['linksverteidiger', 'FB'],
  ['rechtsverteidiger', 'FB'],
  // DM
  ['dm', 'DM'],
  ['defensives mittelfeld', 'DM'],
  ['defensive midfielder', 'DM'],
  ['defensive midfield', 'DM'],
  ['holding midfielder', 'DM'],
  ['sechser', 'DM'],
  ['6', 'DM'],
  // CM
  ['cm', 'CM'],
  ['zm', 'CM'],
  ['zentrales mittelfeld', 'CM'],
  ['central midfielder', 'CM'],
  ['central midfield', 'CM'],
  ['midfielder', 'CM'],
  ['mittelfeld', 'CM'],
  ['mittelfeldspieler', 'CM'],
  ['8', 'CM'],
  // AM
  ['am', 'AM'],
  ['om', 'AM'],
  ['offensives mittelfeld', 'AM'],
  ['attacking midfielder', 'AM'],
  ['attacking midfield', 'AM'],
  ['zehn', 'AM'],
  ['10', 'AM'],
  // W
  ['w', 'W'],
  ['fl', 'W'],
  ['flugel', 'W'],
  ['flugelspieler', 'W'],
  ['wing', 'W'],
  ['winger', 'W'],
  ['lw', 'W'],
  ['rw', 'W'],
  ['left wing', 'W'],
  ['right wing', 'W'],
  ['linksausen', 'W'],
  ['rechtsausen', 'W'],
  // ST
  ['st', 'ST'],
  ['sturm', 'ST'],
  ['sturmer', 'ST'],
  ['striker', 'ST'],
  ['forward', 'ST'],
  ['cf', 'ST'],
  ['centre forward', 'ST'],
  ['center forward', 'ST'],
  ['9', 'ST'],
]);

/** Strip combining marks; map ß→ss so "Außen…" matches synonym keys. */
export function foldDiacritics(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').replace(/ß/g, 'ss').replace(/ẞ/g, 'ss');
}

/** Normalise a free-text position label for synonym lookup. */
export function normalisePositionKey(raw: string): string {
  return foldDiacritics(raw).trim().toLowerCase().replace(/\s+/g, ' ');
}

export function isPosition(value: string): value is Position {
  return POSITION_SET.has(value);
}

/**
 * Map a single free-text label (de/en spelling or id) to a Position.
 * Returns null when unknown.
 */
export function parsePositionLabel(raw: string): Position | null {
  const key = normalisePositionKey(raw);
  if (key.length === 0) return null;
  if (isPosition(key.toUpperCase())) return key.toUpperCase() as Position;
  return POSITION_SYNONYMS.get(key) ?? null;
}

/**
 * Parse one or more positions from a CSV cell.
 * Separators: `/`, `|`, `+`, or whitespace-only lists of known tokens.
 */
export function parsePositionField(raw: string): { positions: Position[]; unknown: string[] } {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { positions: [], unknown: [] };
  }

  const parts = trimmed
    .split(/[/|+]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  const positions: Position[] = [];
  const unknown: string[] = [];
  const seen = new Set<Position>();

  for (const part of parts) {
    const parsed = parsePositionLabel(part);
    if (parsed === null) {
      unknown.push(part);
      continue;
    }
    if (!seen.has(parsed)) {
      seen.add(parsed);
      positions.push(parsed);
    }
  }

  return { positions, unknown };
}
