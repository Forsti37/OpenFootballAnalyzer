// SPDX-License-Identifier: GPL-3.0-only
// Classic Sportscode XML (<file><SESSION_INFO/><ALL_INSTANCES/><ROWS/></file>), IO-1.
import Builder from 'fast-xml-builder';
import { pickLocalizedName, zoneParts } from '@ofa/core';
import type { OfaDocument, OfaTag } from '../ofa-json/schema';
import { applyTimeOffset } from '../time-base';
import { SPORTSCODE_LANGUAGES, VOCABULARY, type SportscodeLanguage } from './vocabulary';

export { SPORTSCODE_LANGUAGES };

export interface SportscodeGroups {
  players: boolean;
  rating: boolean;
  zone: boolean;
  leadsTo: boolean;
  note: boolean;
}

export interface SportscodeExportOptions {
  language: SportscodeLanguage;
  /** Export scope (filter); unknown ids are ignored. Omitted = all tags. */
  tagIds?: readonly string[];
  groups: SportscodeGroups;
  /** U14: players appear as `#<number>` only, no names. */
  anonymise: boolean;
  /** Time base shift in ms subtracted from start/end (see time-base). Default 0 = video start. */
  timeOffsetMs?: number;
}

export const DEFAULT_SPORTSCODE_GROUPS: SportscodeGroups = {
  players: true,
  rating: true,
  zone: true,
  leadsTo: true,
  note: true,
};

interface Label {
  group: string;
  text: string;
}

/** Sportscode times are seconds; 2 decimals keeps golden files stable. */
/** XML 1.0 `Char` production: tab, LF, CR and the non-control ranges (no lone surrogates). */
function isXmlChar(codePoint: number): boolean {
  return (
    codePoint === 0x9 ||
    codePoint === 0xa ||
    codePoint === 0xd ||
    (codePoint >= 0x20 && codePoint <= 0xd7ff) ||
    (codePoint >= 0xe000 && codePoint <= 0xfffd) ||
    (codePoint >= 0x10000 && codePoint <= 0x10ffff)
  );
}

/**
 * Makes user text safe for XML 1.0 element content: CR/CRLF → LF, characters XML forbids
 * (control characters, U+FFFE/FFFF, lone surrogates) removed. The builder only escapes
 * & < > " ', so text pasted from other apps could otherwise yield a file the target tools
 * refuse as not well-formed.
 */
export function xmlSafeText(value: string): string {
  let out = '';
  // for…of iterates code points; a lone surrogate arrives as its own code unit.
  for (const char of value.replace(/\r\n?/g, '\n')) {
    if (isXmlChar(char.codePointAt(0) ?? 0)) out += char;
  }
  return out;
}

export function sportscodeSeconds(ms: number): string {
  return (ms / 1000).toFixed(2);
}

/** 8-bit channel → Sportscode's 0–65535 scale (255 × 257 = 65535). */
export function sportscodeColor(hex: string): { R: number; G: number; B: number } {
  const channel = (offset: number) => parseInt(hex.slice(offset, offset + 2), 16) * 257;
  return { R: channel(1), G: channel(3), B: channel(5) };
}

function labelsFor(
  doc: OfaDocument,
  tag: OfaTag,
  options: SportscodeExportOptions,
  tagById: ReadonlyMap<string, OfaTag>,
): Label[] {
  const { language, groups, anonymise } = options;
  const words = VOCABULARY[language];
  const out: Label[] = [];

  const selected = new Set(tag.labelIds);
  for (const group of doc.template.labelGroups) {
    for (const label of group.labels) {
      if (selected.has(label.id)) {
        out.push({
          group: pickLocalizedName(group.name, language),
          text: pickLocalizedName(label.name, language),
        });
      }
    }
  }

  if (groups.players) {
    const players = doc.match?.ownPlayers ?? [];
    for (const playerId of tag.playerIds) {
      const player = players.find((p) => p.id === playerId);
      if (!player) continue;
      const text = anonymise ? `#${player.number}` : `#${player.number} ${player.lastName}`;
      out.push({ group: words.players, text });
    }
  }

  if (groups.rating && tag.rating) {
    out.push({ group: words.rating, text: words.ratings[tag.rating] });
  }

  if (groups.zone && tag.pitchPos) {
    const { third, channel } = zoneParts(tag.pitchPos);
    out.push({ group: words.zone, text: `${words.thirds[third]} · ${words.channels[channel]}` });
  }

  if (groups.leadsTo) {
    for (const link of doc.tagLinks) {
      if (link.fromTagId !== tag.id || link.kind !== 'leads_to') continue;
      const target = tagById.get(link.toTagId);
      if (!target) continue;
      out.push({ group: words.leadsTo, text: categoryName(doc, target.categoryId, language) });
    }
  }

  if (groups.note && tag.note.length > 0) {
    out.push({ group: words.note, text: tag.note });
  }
  return out;
}

export function categoryName(
  doc: OfaDocument,
  categoryId: string,
  language: SportscodeLanguage,
): string {
  const category = doc.template.categories.find((c) => c.id === categoryId);
  return category ? pickLocalizedName(category.name, language) : categoryId;
}

function compareTags(a: OfaTag, b: OfaTag): number {
  if (a.startMs !== b.startMs) return a.startMs - b.startMs;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function buildSportscodeXml(doc: OfaDocument, options: SportscodeExportOptions): string {
  const tagById = new Map(doc.tags.map((tag) => [tag.id, tag]));
  const scope = options.tagIds ? new Set(options.tagIds) : null;
  const tags = doc.tags.filter((tag) => !scope || scope.has(tag.id)).sort(compareTags);

  const offsetMs = options.timeOffsetMs ?? 0;
  const instances = tags.map((tag, index) => ({
    ID: index + 1,
    start: sportscodeSeconds(applyTimeOffset(tag.startMs, offsetMs)),
    end: sportscodeSeconds(applyTimeOffset(tag.endMs, offsetMs)),
    code: xmlSafeText(categoryName(doc, tag.categoryId, options.language)),
    label: labelsFor(doc, tag, options, tagById).map((l) => ({
      group: xmlSafeText(l.group),
      text: xmlSafeText(l.text),
    })),
  }));

  const rows = doc.template.categories.map((category) => ({
    code: xmlSafeText(pickLocalizedName(category.name, options.language)),
    ...sportscodeColor(category.color),
  }));

  const builder = new Builder({
    format: true,
    indentBy: '  ',
    suppressEmptyNode: false,
    processEntities: true,
    ignoreAttributes: true,
  });
  const body = builder.build({
    file: {
      SESSION_INFO: { start_time: xmlSafeText(doc.exportedAt) },
      ALL_INSTANCES: instances.length > 0 ? { instance: instances } : '',
      ROWS: rows.length > 0 ? { row: rows } : '',
    },
  });

  const text = `<?xml version="1.0" encoding="utf-8"?>\n${body}`;
  return `${text.replace(/\r\n?/g, '\n').replace(/\n+$/, '')}\n`;
}
