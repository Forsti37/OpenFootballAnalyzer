// SPDX-License-Identifier: GPL-3.0-only
// Synthetic scenarios for the tags-CSV golden files and the golden writer script.
import type { OfaDocument, OfaTag } from '../ofa-json/schema';
import { allGroupsLinks, allGroupsTags, baseDoc } from '../sportscode-xml/test-scenarios';
import type { TagsCsvOptions } from './build';

// Adds a formula-looking note, a note with quotes/newline, and a label containing ";".
const extraTag = (partial: Partial<OfaTag> & Pick<OfaTag, 'id' | 'categoryId'>): OfaTag => ({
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
});

function csvDoc(): OfaDocument {
  const doc = baseDoc(
    [
      ...allGroupsTags,
      extraTag({
        id: '04',
        categoryId: 'shot',
        startMs: 3_725_450,
        endMs: 3_730_000,
        labelIds: ['goal'],
        note: '=HYPERLINK("http://x")',
      }),
      extraTag({
        id: '05',
        categoryId: 'cross',
        startMs: 5000,
        endMs: 5050,
        note: 'Zeile "eins"\nZeile zwei',
      }),
    ],
    { tagLinks: allGroupsLinks },
  );
  const goal = doc.template.labelGroups[1]?.labels[0];
  if (goal) goal.name = { de: 'Tor; Kopfball', en: 'Goal; header' };
  return doc;
}

export const tagsCsvDoc = csvDoc();

/** Halves of 5 minutes; the first tag starts just before the kick-off it belongs to. */
const mark = { team: null, playerIds: [], createdAt: 0, updatedAt: 0 };
const tagsCsvMatchDoc: OfaDocument = {
  ...tagsCsvDoc,
  periodMinutes: 5,
  milestones: [
    { ...mark, id: 'm1', type: 'kickoff_1h', tMs: 2000 },
    { ...mark, id: 'm2', type: 'end_1h', tMs: 600_000 },
    { ...mark, id: 'm3', type: 'kickoff_2h', tMs: 3_300_000 },
  ],
  recordingGaps: [{ atMs: 30_000, lostMs: 60_000 }],
};

const base = (over: Partial<TagsCsvOptions> = {}): TagsCsvOptions => ({ language: 'de', ...over });

export const tagsCsvScenarios: { name: string; doc: OfaDocument; options: TagsCsvOptions }[] = [
  { name: 'de-basic', doc: tagsCsvDoc, options: base() },
  { name: 'en', doc: tagsCsvDoc, options: base({ language: 'en' }) },
  { name: 'filtered', doc: tagsCsvDoc, options: base({ tagIds: ['04', '01', 'nope'] }) },
  { name: 'match-time', doc: tagsCsvMatchDoc, options: base() },
  { name: 'offset', doc: tagsCsvDoc, options: base({ timeOffsetMs: 60_000 }) },
];
