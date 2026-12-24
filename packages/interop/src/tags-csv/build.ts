// SPDX-License-Identifier: GPL-3.0-only
// Tag list as CSV (IO-3): one row per tag. Excel note: seconds columns use a dot as decimal
// separator on purpose (stable, locale-independent); German Excel may treat them as text, the
// m:ss.s columns are always text.
import {
  createMatchClock,
  formatMatchTime,
  PERIOD_MINUTES,
  pickLocalizedName,
  tagMatchTime,
  zoneParts,
  type MatchClock,
  type MatchPeriod,
} from '@ofa/core';
import type { OfaDocument, OfaTag } from '../ofa-json/schema';
import { categoryName } from '../sportscode-xml/build';
import { VOCABULARY, type SportscodeLanguage } from '../sportscode-xml/vocabulary';
import { applyTimeOffset } from '../time-base';
import { tableToCsv } from '../table-csv';

export interface TagsCsvOptions {
  language: SportscodeLanguage;
  /** Export scope (filter); unknown ids are ignored. Omitted = all tags. */
  tagIds?: readonly string[];
  /** Time base shift in ms (see time-base). Default 0. */
  timeOffsetMs?: number;
}

const HEADERS: Record<SportscodeLanguage, string[]> = {
  de: [
    'Start',
    'Ende',
    'Start (s)',
    'Dauer (s)',
    'Kategorie',
    'Spieler',
    'Bewertung',
    'Labels',
    'Zone',
    'führt zu',
    'Notiz',
    // Last, so sheets built on earlier exports keep their columns.
    'Abschnitt',
    'Spielminute',
  ],
  en: [
    'Start',
    'End',
    'Start (s)',
    'Duration (s)',
    'Category',
    'Players',
    'Rating',
    'Labels',
    'Zone',
    'Leads to',
    'Note',
    'Period',
    'Match time',
  ],
};

const PERIODS: Record<SportscodeLanguage, Record<MatchPeriod, string>> = {
  de: { '1H': '1. HZ', '2H': '2. HZ', ET1: '1. VL', ET2: '2. VL', PEN: 'Elfmeter' },
  en: { '1H': '1H', '2H': '2H', ET1: 'ET1', ET2: 'ET2', PEN: 'PEN' },
};

/** Integer tenths of a second, rounded half up. */
function tenths(ms: number): number {
  return Math.round(ms / 100);
}

function secondsText(t: number): string {
  return `${Math.floor(t / 10)}.${t % 10}`;
}

/** `m:ss.s`, or `h:mm:ss.s` from one hour on. */
export function formatClock(ms: number): string {
  const t = tenths(ms);
  const totalSeconds = Math.floor(t / 10);
  const frac = t % 10;
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}.${frac}` : `${m}:${ss}.${frac}`;
}

function compareTags(a: OfaTag, b: OfaTag): number {
  if (a.startMs !== b.startMs) return a.startMs - b.startMs;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function row(
  doc: OfaDocument,
  tag: OfaTag,
  options: TagsCsvOptions,
  tagById: ReadonlyMap<string, OfaTag>,
  clock: MatchClock,
): string[] {
  const { language } = options;
  const words = VOCABULARY[language];
  const offset = options.timeOffsetMs ?? 0;
  const start = applyTimeOffset(tag.startMs, offset);
  const end = applyTimeOffset(tag.endMs, offset);

  const ownPlayers = doc.match?.ownPlayers ?? [];
  const players = tag.playerIds.flatMap((id) => {
    const p = ownPlayers.find((candidate) => candidate.id === id);
    return p ? [`#${p.number} ${p.lastName}`] : [];
  });

  const selected = new Set(tag.labelIds);
  const labels = doc.template.labelGroups.flatMap((group) =>
    group.labels
      .filter((label) => selected.has(label.id))
      .map(
        (label) =>
          `${pickLocalizedName(group.name, language)}: ${pickLocalizedName(label.name, language)}`,
      ),
  );

  let zone = '';
  if (tag.pitchPos) {
    const { third, channel } = zoneParts(tag.pitchPos);
    zone = `${words.thirds[third]} · ${words.channels[channel]}`;
  }

  const leadsTo = doc.tagLinks.flatMap((link) => {
    if (link.fromTagId !== tag.id || link.kind !== 'leads_to') return [];
    const target = tagById.get(link.toTagId);
    return target ? [categoryName(doc, target.categoryId, language)] : [];
  });

  const matchTime = tagMatchTime(clock, tag);

  return [
    formatClock(start),
    formatClock(end),
    secondsText(tenths(start)),
    secondsText(Math.max(0, tenths(end) - tenths(start))),
    categoryName(doc, tag.categoryId, language),
    players.join(', '),
    tag.rating ? words.ratings[tag.rating] : '',
    labels.join('; '),
    zone,
    leadsTo.join('; '),
    tag.note,
    matchTime ? PERIODS[language][matchTime.period] : '',
    (matchTime && formatMatchTime(matchTime)) ?? '',
  ];
}

export function buildTagsCsvRows(doc: OfaDocument, options: TagsCsvOptions): string[][] {
  const tagById = new Map(doc.tags.map((tag) => [tag.id, tag]));
  const clock = createMatchClock({
    milestones: doc.milestones ?? [],
    periodMinutes: doc.periodMinutes ?? PERIOD_MINUTES.default,
    gaps: doc.recordingGaps ?? [],
  });
  const scope = options.tagIds ? new Set(options.tagIds) : null;
  const tags = doc.tags.filter((tag) => !scope || scope.has(tag.id)).sort(compareTags);
  return [
    [...HEADERS[options.language]],
    ...tags.map((tag) => row(doc, tag, options, tagById, clock)),
  ];
}

export function buildTagsCsv(doc: OfaDocument, options: TagsCsvOptions): string {
  return tableToCsv(buildTagsCsvRows(doc, options));
}
