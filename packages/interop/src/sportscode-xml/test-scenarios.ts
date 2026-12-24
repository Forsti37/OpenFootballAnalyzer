// SPDX-License-Identifier: GPL-3.0-only
// Synthetic documents shared by the golden-file test and the golden writer script.
import type { OfaDocument, OfaTag } from '../ofa-json/schema';
import { DEFAULT_SPORTSCODE_GROUPS, type SportscodeExportOptions } from './build';

function tag(partial: Partial<OfaTag> & Pick<OfaTag, 'id' | 'categoryId'>): OfaTag {
  return {
    startMs: 0,
    endMs: 0,
    playerIds: [],
    labelIds: [],
    rating: null,
    pitchPos: null,
    note: '',
    createdAt: 0,
    updatedAt: 0,
    authorId: 'a',
    ...partial,
  };
}

export function baseDoc(tags: OfaTag[], overrides: Partial<OfaDocument> = {}): OfaDocument {
  return {
    format: 'ofa-project',
    schemaVersion: 1,
    exportedAt: '2026-12-19T10:00:00.000Z',
    app: { name: 'OpenFootballAnalyzer', version: '0.0.0' },
    project: { name: 'Testspiel' },
    match: {
      id: 'm1',
      date: '2026-12-19',
      competition: 'Testliga',
      venue: 'Platz 1',
      notes: '',
      homeTeam: { id: 't1', name: 'Heim', shortName: 'HEI', color: '#3D8BFD', kind: 'own' },
      awayTeam: { id: 't2', name: 'Gast', shortName: 'GAS', color: '#EF4444', kind: 'opponent' },
      ownPlayers: [
        { id: 'p7', firstName: 'Spieler', lastName: 'A', number: 7, positions: ['W'] },
        { id: 'p9', firstName: 'Spieler', lastName: 'B', number: 9, positions: ['ST'] },
        {
          id: 'p10',
          firstName: 'Nuño',
          lastName: 'Müller-Lüdenscheidt',
          number: 10,
          positions: ['AM'],
        },
      ],
    },
    template: {
      id: 'tpl',
      version: 1,
      name: { de: 'Vorlage', en: 'Template' },
      categories: [
        {
          id: 'cross',
          name: { de: 'Flanke', en: 'Cross' },
          color: '#FF0000',
          hotkey: 'F',
          mode: 'fixed',
          leadMs: 5000,
          lagMs: 3000,
          defaultLabels: [],
          askPlayer: true,
          askRating: true,
        },
        {
          id: 'shot',
          name: { de: 'Torschuss', en: 'Shot' },
          color: '#3D8BFD',
          hotkey: 'S',
          mode: 'fixed',
          leadMs: 5000,
          lagMs: 3000,
          defaultLabels: [],
          askPlayer: true,
          askRating: false,
        },
        {
          id: 'press',
          name: { de: 'Pressing', en: 'Pressing' },
          color: '#22C55E',
          hotkey: 'P',
          mode: 'startstop',
          leadMs: 0,
          lagMs: 0,
          defaultLabels: [],
          askPlayer: false,
          askRating: false,
        },
      ],
      labelGroups: [
        {
          id: 'foot',
          name: { de: 'Fuß', en: 'Foot' },
          exclusive: true,
          labels: [
            { id: 'left', name: { de: 'links', en: 'left' } },
            { id: 'right', name: { de: 'rechts', en: 'right' } },
          ],
        },
        {
          id: 'outcome',
          name: { de: 'Ergebnis', en: 'Outcome' },
          exclusive: false,
          labels: [{ id: 'goal', name: { de: 'Tor', en: 'Goal' } }],
        },
      ],
    },
    tags,
    tagLinks: [],
    sources: [],
    ...overrides,
  };
}

export const basicTags = [
  tag({ id: '03', categoryId: 'press', startMs: 61_000, endMs: 75_500 }),
  tag({
    id: '01',
    categoryId: 'cross',
    startMs: 1234,
    endMs: 4234,
    playerIds: ['p7'],
    labelIds: ['right'],
    rating: 'good',
  }),
  tag({ id: '02', categoryId: 'shot', startMs: 5000, endMs: 5000, labelIds: ['goal'] }),
];

export const allGroupsTags = [
  tag({
    id: '01',
    categoryId: 'cross',
    startMs: 1234,
    endMs: 4234,
    playerIds: ['p7', 'p10'],
    labelIds: ['left'],
    rating: 'bad',
    pitchPos: { x: 0.9, y: 0.1 },
    note: 'Flanke zu hoch',
  }),
  tag({
    id: '02',
    categoryId: 'shot',
    startMs: 5000,
    endMs: 5600,
    playerIds: ['p9', 'unknown'],
    labelIds: ['right', 'goal'],
    rating: 'good',
    pitchPos: { x: 0.85, y: 0.5 },
  }),
  tag({ id: '03', categoryId: 'press', startMs: 61_000, endMs: 75_500, rating: 'neutral' }),
];
export const allGroupsLinks: OfaDocument['tagLinks'] = [
  { id: 'l1', fromTagId: '01', toTagId: '02', kind: 'leads_to', createdAt: 0 },
  { id: 'l2', fromTagId: '01', toTagId: '03', kind: 'part_of', createdAt: 0 },
];

const opts = (over: Partial<SportscodeExportOptions> = {}): SportscodeExportOptions => ({
  language: 'de',
  groups: { ...DEFAULT_SPORTSCODE_GROUPS },
  anonymise: false,
  ...over,
});
const noGroups = {
  players: false,
  rating: false,
  zone: false,
  leadsTo: false,
  note: false,
};

export const specialDoc = baseDoc(
  [
    tag({
      id: '01',
      categoryId: 'cross',
      startMs: 1000,
      endMs: 2000,
      playerIds: ['p10'],
      note: 'Zeile <1> & "zwei" \'drei\'\nÑandú 日本 😀',
    }),
    tag({ id: '02', categoryId: 'unbekannt', startMs: 3000, endMs: 3000 }),
  ],
  {},
);
const firstCategory = specialDoc.template.categories[0];
if (firstCategory) firstCategory.name = { de: 'Flanke <A&B>', en: 'Cross "A"' };
const firstGroup = specialDoc.template.labelGroups[0];
if (firstGroup) firstGroup.name = { de: 'Fuß & Bein', en: 'Foot' };

export const scenarios: { name: string; doc: OfaDocument; options: SportscodeExportOptions }[] = [
  { name: 'empty', doc: baseDoc([]), options: opts() },
  { name: 'basic', doc: baseDoc(basicTags), options: opts({ groups: noGroups }) },
  {
    name: 'all-groups',
    doc: baseDoc(allGroupsTags, { tagLinks: allGroupsLinks }),
    options: opts(),
  },
  {
    name: 'anonymised',
    doc: baseDoc(allGroupsTags, { tagLinks: allGroupsLinks }),
    options: opts({ anonymise: true }),
  },
  { name: 'special-chars', doc: specialDoc, options: opts() },
  {
    name: 'filtered',
    doc: baseDoc(allGroupsTags, { tagLinks: allGroupsLinks }),
    options: opts({ tagIds: ['03', '01', 'does-not-exist'] }),
  },
  {
    name: 'english',
    doc: baseDoc(allGroupsTags, { tagLinks: allGroupsLinks }),
    options: opts({ language: 'en' }),
  },
];
