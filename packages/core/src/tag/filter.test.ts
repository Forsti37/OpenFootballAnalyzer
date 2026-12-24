// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import {
  findFilterByName,
  EMPTY_TAG_FILTER,
  isFilterEmpty,
  matchesFilter,
  parseStoredFilter,
  tagFilterSchema,
  type FilterableTag,
  type TagFilter,
} from './filter';

const tag = (overrides: Partial<FilterableTag> = {}): FilterableTag => ({
  id: 't1',
  categoryId: 'cross',
  startMs: 60_000,
  endMs: 65_000,
  labelIds: ['own', 'att'],
  playerIds: ['p7'],
  rating: 'bad',
  pitchPos: null,
  note: 'Zu früh geflankt',
  ...overrides,
});
const filter = (patch: Partial<TagFilter>): TagFilter => ({ ...EMPTY_TAG_FILTER, ...patch });

const context = {
  categoryName: (id: string) => ({ cross: 'Flanke', shot: 'Abschluss' })[id] ?? id,
  labelName: (id: string) => ({ own: 'Eigen', att: 'Angriffsdrittel' })[id] ?? id,
  playerName: (id: string) => ({ p7: '7 Max Muster', p9: '9 Jakob Öztürk' })[id] ?? id,
};

describe('matchesFilter', () => {
  it('matches everything with the empty filter', () => {
    expect(isFilterEmpty(EMPTY_TAG_FILTER)).toBe(true);
    expect(matchesFilter(tag(), EMPTY_TAG_FILTER)).toBe(true);
  });

  it('is OR within a group and AND across groups', () => {
    const crossOrShot = filter({ categoryIds: ['cross', 'shot'] });
    expect(matchesFilter(tag(), crossOrShot)).toBe(true);
    expect(matchesFilter(tag({ categoryId: 'shot' }), crossOrShot)).toBe(true);
    expect(matchesFilter(tag({ categoryId: 'duel' }), crossOrShot)).toBe(false);

    const crossBy9 = filter({ categoryIds: ['cross'], playerIds: ['p9'] });
    expect(matchesFilter(tag(), crossBy9)).toBe(false);
    expect(matchesFilter(tag({ playerIds: ['p7', 'p9'] }), crossBy9)).toBe(true);
    expect(matchesFilter(tag(), filter({ labelIds: ['opp', 'att'] }))).toBe(true);
  });

  it('filters ratings including unrated tags', () => {
    expect(matchesFilter(tag(), filter({ ratings: ['bad'] }))).toBe(true);
    expect(matchesFilter(tag(), filter({ ratings: ['good', 'neutral'] }))).toBe(false);
    expect(matchesFilter(tag({ rating: null }), filter({ ratings: ['none'] }))).toBe(true);
  });

  it('keeps tags that overlap the time range', () => {
    expect(matchesFilter(tag(), filter({ fromMs: 64_000 }))).toBe(true);
    expect(matchesFilter(tag(), filter({ fromMs: 65_001 }))).toBe(false);
    expect(matchesFilter(tag(), filter({ toMs: 60_000 }))).toBe(true);
    expect(matchesFilter(tag(), filter({ fromMs: 0, toMs: 59_999 }))).toBe(false);
  });

  it('searches note, names and numbers ignoring case and accents, every word', () => {
    expect(matchesFilter(tag(), filter({ text: 'FLANKE' }), context)).toBe(true);
    expect(matchesFilter(tag(), filter({ text: 'fruh' }), context)).toBe(true);
    expect(matchesFilter(tag(), filter({ text: 'flanke 7' }), context)).toBe(true);
    expect(matchesFilter(tag(), filter({ text: 'flanke 9' }), context)).toBe(false);
    expect(matchesFilter(tag({ playerIds: ['p9'] }), filter({ text: 'ozturk' }), context)).toBe(
      true,
    );
    expect(matchesFilter(tag(), filter({ text: 'angriff' }), context)).toBe(true);
  });

  it('evaluates period, zone and links through the context only', () => {
    const second = filter({ periods: ['2H'] });
    expect(matchesFilter(tag(), second)).toBe(false); // no milestones yet → nothing matches
    expect(matchesFilter(tag(), second, { periodOf: () => '2H' })).toBe(true);
    expect(matchesFilter(tag(), second, { periodOf: () => '1H' })).toBe(false);

    const box = filter({ pitchZones: ['box'] });
    expect(matchesFilter(tag(), box, { zoneOf: () => 'box' })).toBe(false); // no position
    expect(matchesFilter(tag({ pitchPos: { x: 0.9, y: 0.5 } }), box, { zoneOf: () => 'box' })).toBe(
      true,
    );

    expect(matchesFilter(tag(), filter({ linked: false }))).toBe(true);
    expect(matchesFilter(tag(), filter({ linked: true }), { isLinked: () => true })).toBe(true);
  });
});

describe('stored filters', () => {
  it('round-trips and fills defaults', () => {
    const saved = filter({ categoryIds: ['cross'], ratings: ['bad'], text: 'früh' });
    expect(parseStoredFilter(JSON.stringify(saved))).toEqual(saved);
    expect(parseStoredFilter('{"categoryIds":["shot"]}')).toEqual(
      filter({ categoryIds: ['shot'] }),
    );
  });

  it('never throws on broken or foreign JSON', () => {
    expect(parseStoredFilter('not json')).toEqual(EMPTY_TAG_FILTER);
    expect(parseStoredFilter('{"ratings":["awful"]}')).toEqual(EMPTY_TAG_FILTER);
    expect(tagFilterSchema.safeParse({ hack: true }).success).toBe(false);
  });
});

describe('findFilterByName', () => {
  const saved = [
    { id: 'a', name: 'Nur Abschlüsse' },
    { id: 'b', name: 'Pressing' },
  ];

  it('matches ignoring case and surrounding spaces', () => {
    expect(findFilterByName(saved, '  nur abschlüsse ')?.id).toBe('a');
    expect(findFilterByName(saved, 'PRESSING')?.id).toBe('b');
  });

  it('keeps diacritics distinct and ignores empty names', () => {
    expect(findFilterByName(saved, 'Nur Abschlusse')).toBeUndefined();
    expect(findFilterByName(saved, '   ')).toBeUndefined();
  });
});

describe('leads-to filter (TAG-6)', () => {
  it('keeps tags that lead to one of the chosen categories', () => {
    const filter = tagFilterSchema.parse({ leadsToCategoryIds: ['shot', 'goal'] });
    const context = {
      leadsToCategories: (id: string) => (id === 'win' ? ['shot'] : []),
    };
    const base = {
      categoryId: 'regain',
      startMs: 0,
      endMs: 1000,
      labelIds: [],
      playerIds: [],
      rating: null,
      pitchPos: null,
      note: '',
    };
    expect(matchesFilter({ ...base, id: 'win' }, filter, context)).toBe(true);
    expect(matchesFilter({ ...base, id: 'other' }, filter, context)).toBe(false);
    expect(isFilterEmpty(filter)).toBe(false);
  });

  it('still parses stored v1 filters without the new field', () => {
    expect(parseStoredFilter('{"version":1,"categoryIds":["x"]}').leadsToCategoryIds).toEqual([]);
  });
});

describe('tagIds selection (TAG-9)', () => {
  it('restricts to the selected ids and counts as non-empty', () => {
    const filter = tagFilterSchema.parse({ tagIds: ['x'] });
    const base = {
      categoryId: 'c',
      startMs: 0,
      endMs: 1,
      labelIds: [],
      playerIds: [],
      rating: null,
      pitchPos: null,
      note: '',
    };
    expect(matchesFilter({ ...base, id: 'x' }, filter)).toBe(true);
    expect(matchesFilter({ ...base, id: 'y' }, filter)).toBe(false);
    expect(isFilterEmpty(filter)).toBe(false);
  });
});
