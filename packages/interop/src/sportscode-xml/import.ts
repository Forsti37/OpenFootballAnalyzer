// SPDX-License-Identifier: GPL-3.0-only
// Sportscode XML → OfaDocument (IO-2). Pure, never throws; the document then goes through the
// same import path as OFA JSON.
import { XMLParser } from 'fast-xml-parser';
import { DEFAULT_TAG_COLOR, categoryHotkeyPool, type Category, type LabelGroup } from '@ofa/core';
import { OFA_FORMAT, OFA_SCHEMA_VERSION, OFA_MAX_PLAYERS, OFA_MAX_TAGS } from '../ofa-json/schema';
import type { OfaDocument, OfaMatch, OfaPlayer, OfaTag, OfaTagLink } from '../ofa-json/schema';
import { OWN_GROUPS, RATING_WORDS, foldKey, zoneCentre } from './import-vocabulary';

export const SPORTSCODE_MAX_XML_CHARS = 50 * 1024 * 1024;
export const SPORTSCODE_MAX_INSTANCES = OFA_MAX_TAGS;
/** A "leads to <category>" label links to the next such tag starting within this window. */
export const LEADS_TO_WINDOW_MS = 60_000;

const MAX_WARNINGS = 50;
const MAX_ISSUES = 20;
const NAME_MAX = 80;
const NOTE_MAX = 10_000;
const LABELS_PER_TAG_MAX = 256;
const MAX_MS = 1e7 * 1000; // ~115 days; anything larger is garbage

export interface SportscodeImportContext {
  now: Date;
  /** Used for the project name (extension stripped). */
  fileName: string;
  newId: () => string;
  appInfo: { name: string; version: string };
}

export interface SportscodeImportReport {
  /** Tags actually imported. */
  instances: number;
  categories: number;
  labelGroups: number;
  players: number;
  warnings: string[];
}

export type SportscodeImportError = 'too_large' | 'invalid_xml' | 'not_sportscode';

export type SportscodeImportResult =
  | { ok: true; document: OfaDocument; report: SportscodeImportReport }
  | { ok: false; error: SportscodeImportError; issues: string[] };

/** IPC import reports cap each warning/issue at 500 characters. */
const MAX_REPORT_CHARS = 500;

function clipReportText(value: string): string {
  return value.length > MAX_REPORT_CHARS ? value.slice(0, MAX_REPORT_CHARS) : value;
}

function fail(error: SportscodeImportError, issues: string[] = []): SportscodeImportResult {
  return { ok: false, error, issues: issues.slice(0, MAX_ISSUES).map(clipReportText) };
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Element text as string: '' for empty/missing, trimmed; nested objects → ''. */
function text(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

function asList(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  return value === undefined || value === '' || value === null ? [] : [value];
}

const parser = new XMLParser({
  // Strings only: "007" must stay "007".
  parseTagValue: false,
  parseAttributeValue: false,
  ignoreAttributes: true,
  trimValues: true,
  // Only the 5 predefined entities + numeric references; `<!ENTITY` is rejected beforehand.
  processEntities: { enabled: true, maxEntityCount: 0, maxTotalExpansions: 10_000_000 },
  isArray: (name) => name === 'instance' || name === 'label' || name === 'row',
});

const PREDEFINED: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

function isXmlChar(code: number): boolean {
  return (
    code === 0x9 ||
    code === 0xa ||
    code === 0xd ||
    (code >= 0x20 && code <= 0xd7ff) ||
    (code >= 0xe000 && code <= 0xfffd) ||
    (code >= 0x10000 && code <= 0x10ffff)
  );
}

/** fast-xml-parser leaves numeric references undecoded; resolve them before parsing. */
function decodeNumericRefs(xml: string): string {
  return xml.replace(
    /&#(?:x([0-9a-fA-F]{1,6})|([0-9]{1,7}));/g,
    (_match, hex: string | undefined, dec: string | undefined) => {
      const code = hex !== undefined ? parseInt(hex, 16) : Number(dec);
      if (!isXmlChar(code)) return '';
      const char = String.fromCodePoint(code);
      return PREDEFINED[char] ?? char;
    },
  );
}

function truncate(value: string, max: number): string {
  return value.length > max ? value.slice(0, max) : value;
}

/** 0–65535 channel → 0–255. */
function channel(value: unknown): number | null {
  const n = Number(text(value));
  if (!Number.isFinite(n) || text(value) === '') return null;
  return Math.min(255, Math.max(0, Math.round(n / 257)));
}

function rowColour(row: Json): string | null {
  const r = channel(row.R);
  const g = channel(row.G);
  const b = channel(row.B);
  if (r === null || g === null || b === null) return null;
  return `#${[r, g, b]
    .map((c) => c.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()}`;
}

/** Seconds with dot or comma decimals → integer ms, or null when not a plain number. */
function parseSeconds(value: unknown): number | null {
  const s = text(value).replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const ms = Math.round(Number(s) * 1000);
  return Number.isSafeInteger(ms) && ms <= MAX_MS ? ms : null;
}

function baseName(fileName: string): string {
  const leaf = fileName.split(/[\\/]/).pop() ?? '';
  const stem = leaf.replace(/\.[^.]*$/, '').trim();
  return truncate(stem.length > 0 ? stem : 'Sportscode', 200);
}

interface RawLabel {
  group: string;
  text: string;
}

interface RawInstance {
  index: number;
  start: number;
  end: number;
  code: string;
  labels: RawLabel[];
}

/** Letters available for category hotkeys: A–Z minus the reserved transport keys. */
export function sportscodeXmlToOfaDocument(
  xml: string,
  ctx: SportscodeImportContext,
): SportscodeImportResult {
  try {
    return convert(xml, ctx);
  } catch (err) {
    return fail('invalid_xml', [err instanceof Error ? err.message : 'unexpected error']);
  }
}

function convert(xml: string, ctx: SportscodeImportContext): SportscodeImportResult {
  if (typeof xml !== 'string') return fail('invalid_xml');
  if (xml.length > SPORTSCODE_MAX_XML_CHARS) return fail('too_large');
  if (/<!ENTITY/i.test(xml)) return fail('invalid_xml', ['DTD entities are not supported']);

  let root: unknown;
  try {
    root = parser.parse(decodeNumericRefs(xml.replace(/^\uFEFF/, '')));
  } catch (err) {
    return fail('invalid_xml', [err instanceof Error ? err.message : 'not well-formed']);
  }
  if (!isObject(root)) return fail('invalid_xml');
  const file = root.file;
  if (!isObject(file) && file !== '') return fail('not_sportscode', ['root element is not <file>']);
  if (!isObject(file) || !('ALL_INSTANCES' in file)) {
    return fail('not_sportscode', ['missing <ALL_INSTANCES>']);
  }

  const warnings: string[] = [];
  let suppressed = 0;
  const warn = (message: string): void => {
    if (warnings.length < MAX_WARNINGS) warnings.push(clipReportText(message));
    else suppressed += 1;
  };

  // --- instances -------------------------------------------------------------------------
  const allInstances = file.ALL_INSTANCES;
  const rawInstances = isObject(allInstances) ? asList(allInstances.instance) : [];
  const instances: RawInstance[] = [];
  let skippedForCap = 0;
  for (const [index, item] of rawInstances.entries()) {
    const label = `instance #${String(index + 1)}`;
    if (!isObject(item)) {
      warn(`${label}: skipped (empty)`);
      continue;
    }
    if (instances.length >= SPORTSCODE_MAX_INSTANCES) {
      skippedForCap += 1;
      continue;
    }
    const code = truncate(text(item.code), NAME_MAX);
    if (code === '') {
      warn(`${label}: skipped (no <code>)`);
      continue;
    }
    const start = parseSeconds(item.start);
    if (start === null) {
      warn(`${label}: skipped (missing or invalid <start>)`);
      continue;
    }
    let end = parseSeconds(item.end);
    if (end === null || end < start) {
      warn(`${label}: <end> missing or before <start>, using start`);
      end = start;
    }
    const labels: RawLabel[] = [];
    for (const rawLabel of asList(item.label)) {
      if (!isObject(rawLabel)) continue;
      const labelText = text(rawLabel.text);
      if (labelText === '') continue;
      labels.push({ group: text(rawLabel.group), text: labelText });
    }
    instances.push({ index, start, end, code, labels });
  }
  if (skippedForCap > 0) {
    warn(
      `${String(skippedForCap)} instances beyond the ${String(SPORTSCODE_MAX_INSTANCES)} limit were skipped`,
    );
  }

  // --- categories (ROWS colours; first appearance order, then rows without instances) ----
  const colours = new Map<string, string>();
  const rows = isObject(file.ROWS) ? asList(file.ROWS.row) : [];
  const rowOrder: string[] = [];
  for (const row of rows) {
    if (!isObject(row)) continue;
    const code = truncate(text(row.code), NAME_MAX);
    if (code === '' || colours.has(code)) continue;
    colours.set(code, rowColour(row) ?? DEFAULT_TAG_COLOR);
    rowOrder.push(code);
  }
  const categoryOrder: string[] = [];
  const seenCodes = new Set<string>();
  for (const code of [...instances.map((i) => i.code), ...rowOrder]) {
    if (!seenCodes.has(code)) {
      seenCodes.add(code);
      categoryOrder.push(code);
    }
  }

  // Hotkeys must be unique, non-reserved letters (validateTemplate). Prefer the name's initial;
  // categories beyond the letter pool get no hotkey (null).
  const pool = categoryHotkeyPool();
  const free = new Set(pool);
  const categories: Category[] = [];
  const categoryIdByCode = new Map<string, string>();
  let withoutHotkey = 0;
  for (const code of categoryOrder) {
    const initial = code.charAt(0).toUpperCase();
    const letter = free.has(initial) ? initial : (pool.find((l) => free.has(l)) ?? null);
    if (letter === null) withoutHotkey += 1;
    else free.delete(letter);
    const id = ctx.newId();
    categoryIdByCode.set(code, id);
    categories.push({
      id,
      name: { de: code, en: code },
      color: colours.get(code) ?? DEFAULT_TAG_COLOR,
      hotkey: letter,
      mode: 'fixed',
      leadMs: 0,
      lagMs: 0,
      defaultLabels: [],
      askPlayer: false,
      askRating: false,
    });
  }
  if (withoutHotkey > 0)
    warn(`${String(withoutHotkey)} categories have no hotkey (set them in the template editor)`);
  if (categories.length === 0) {
    return fail('not_sportscode', ['no instances or categories found']);
  }

  // --- tags, label groups, players -------------------------------------------------------
  const nowMs = ctx.now.getTime();
  const groups = new Map<string, LabelGroup>();
  const labelIdByKey = new Map<string, string>();
  const players: OfaPlayer[] = [];
  const playerIdByKey = new Map<string, string>();
  const tags: OfaTag[] = [];
  const pendingLinks: { tagIndex: number; targetCode: string }[] = [];

  const plainLabel = (groupName: string, labelText: string): string => {
    const groupLabel = truncate(groupName === '' ? 'Labels' : groupName, NAME_MAX);
    const groupKey = foldKey(groupLabel);
    let group = groups.get(groupKey);
    if (!group) {
      group = {
        id: ctx.newId(),
        name: { de: groupLabel, en: groupLabel },
        exclusive: false,
        labels: [],
      };
      groups.set(groupKey, group);
    }
    const name = truncate(labelText, NAME_MAX);
    const key = `${groupKey}\u0000${name}`;
    let id = labelIdByKey.get(key);
    if (id === undefined) {
      id = ctx.newId();
      labelIdByKey.set(key, id);
      group.labels.push({ id, name: { de: name, en: name } });
    }
    return id;
  };

  const playerFor = (labelText: string): string | null => {
    const match = /^#(\d{1,3})(?:\s+(.+))?$/.exec(labelText);
    if (!match) return null;
    const number = Number(match[1]);
    const lastName = truncate(match[2]?.trim() ?? '', 80);
    const key = `${String(number)}\u0000${lastName}`;
    const known = playerIdByKey.get(key);
    if (known !== undefined) return known;
    if (players.length >= OFA_MAX_PLAYERS) return null;
    const id = ctx.newId();
    playerIdByKey.set(key, id);
    players.push({ id, firstName: '', lastName, number, positions: [] });
    return id;
  };

  for (const instance of instances) {
    const categoryId = categoryIdByCode.get(instance.code);
    if (categoryId === undefined) continue;
    const tag: OfaTag = {
      id: ctx.newId(),
      categoryId,
      startMs: instance.start,
      endMs: instance.end,
      playerIds: [],
      labelIds: [],
      rating: null,
      pitchPos: null,
      note: '',
      createdAt: nowMs,
      updatedAt: nowMs,
      // IPC tag DTOs require a non-empty author; local tagging uses the same default.
      authorId: 'local',
    };
    const notes: string[] = [];
    const label = `instance #${String(instance.index + 1)}`;
    for (const raw of instance.labels) {
      const own = OWN_GROUPS.get(foldKey(raw.group));
      if (own === 'players') {
        const playerId = playerFor(raw.text);
        if (playerId !== null) {
          if (!tag.playerIds.includes(playerId)) tag.playerIds.push(playerId);
          continue;
        }
      } else if (own === 'rating') {
        const rating = RATING_WORDS.get(foldKey(raw.text));
        if (rating && tag.rating === null) {
          tag.rating = rating;
          continue;
        }
      } else if (own === 'zone') {
        const centre = zoneCentre(raw.text);
        if (centre && tag.pitchPos === null) {
          tag.pitchPos = centre;
          continue;
        }
      } else if (own === 'note') {
        notes.push(raw.text);
        continue;
      } else if (own === 'leadsTo') {
        pendingLinks.push({ tagIndex: tags.length, targetCode: raw.text });
        continue;
      }
      if (own !== undefined) warn(`${label}: label "${raw.text}" not understood, kept as label`);
      if (tag.labelIds.length < LABELS_PER_TAG_MAX) {
        const id = plainLabel(raw.group, raw.text);
        if (!tag.labelIds.includes(id)) tag.labelIds.push(id);
      }
    }
    tag.note = truncate(notes.join('\n'), NOTE_MAX);
    tags.push(tag);
  }

  // --- leads-to links: next tag of the named category within the window --------------------
  const byCategory = new Map<string, OfaTag[]>();
  for (const tag of tags) {
    const list = byCategory.get(tag.categoryId) ?? [];
    list.push(tag);
    byCategory.set(tag.categoryId, list);
  }
  for (const list of byCategory.values()) list.sort((a, b) => a.startMs - b.startMs);

  const tagLinks: OfaTagLink[] = [];
  const linked = new Set<string>();
  for (const pending of pendingLinks) {
    const source = tags[pending.tagIndex];
    if (!source) continue;
    const targetCategory = categoryIdByCode.get(pending.targetCode);
    const target = (targetCategory ? byCategory.get(targetCategory) : undefined)?.find(
      (t) =>
        t.id !== source.id &&
        t.startMs >= source.startMs &&
        t.startMs - source.startMs <= LEADS_TO_WINDOW_MS,
    );
    const pairKey = target ? `${source.id}>${target.id}` : '';
    if (target && !linked.has(pairKey)) {
      linked.add(pairKey);
      tagLinks.push({
        id: ctx.newId(),
        fromTagId: source.id,
        toTagId: target.id,
        kind: 'leads_to',
        createdAt: nowMs,
      });
    } else if (!target) {
      warn(`"leads to ${pending.targetCode}" has no matching tag within 60 s, kept as label`);
      const id = plainLabel('leads to', pending.targetCode);
      if (!source.labelIds.includes(id) && source.labelIds.length < LABELS_PER_TAG_MAX) {
        source.labelIds.push(id);
      }
    }
  }

  // --- document ----------------------------------------------------------------------------
  // Players need a match snapshot to live in (own squad); the schema allows blank fields.
  const match: OfaMatch | null =
    players.length === 0
      ? null
      : {
          id: ctx.newId(),
          date: '',
          competition: '',
          venue: '',
          notes: '',
          homeTeam: {
            id: ctx.newId(),
            name: '',
            shortName: '',
            color: DEFAULT_TAG_COLOR,
            kind: 'own',
          },
          awayTeam: {
            id: ctx.newId(),
            name: '',
            shortName: '',
            color: DEFAULT_TAG_COLOR,
            kind: 'opponent',
          },
          ownPlayers: players,
        };

  const date = ctx.now.toISOString().slice(0, 10);
  const document: OfaDocument = {
    format: OFA_FORMAT,
    schemaVersion: OFA_SCHEMA_VERSION,
    exportedAt: ctx.now.toISOString(),
    app: { name: ctx.appInfo.name, version: ctx.appInfo.version },
    project: { name: baseName(ctx.fileName) },
    match,
    template: {
      id: ctx.newId(),
      version: 1,
      name: { de: `Importiert ${date}`, en: `Imported ${date}` },
      categories,
      labelGroups: [...groups.values()],
    },
    tags,
    tagLinks,
    sources: [],
  };

  if (suppressed > 0) warnings.push(`${String(suppressed)} more warnings not shown`);
  return {
    ok: true,
    document,
    report: {
      instances: tags.length,
      categories: categories.length,
      labelGroups: groups.size,
      players: players.length,
      warnings,
    },
  };
}
