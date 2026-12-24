// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { getStarterTemplate } from './starters';
import {
  applyLabel,
  appendPlayerId,
  clampQuickAssignMs,
  digitKeyAssignsPlayer,
  findCategoryByHotkey,
  findLabelByHotkey,
  fixedTagBounds,
  lastTagByCreatedAt,
  parsePlayerNumberBuffer,
  ratingFromAction,
  resolvePlayerId,
  startStopOpenBounds,
  togglePlayerId,
} from './tagging';

const spielanalyse = getStarterTemplate('starter-spielanalyse');
if (!spielanalyse) throw new Error('missing Spielanalyse starter');

describe('fixedTagBounds', () => {
  it('builds lead/lag around the playhead and clamps at zero', () => {
    expect(fixedTagBounds(2000, 3000, 5000)).toEqual({ startMs: 0, endMs: 7000 });
    expect(fixedTagBounds(10_000, 3000, 5000)).toEqual({ startMs: 7000, endMs: 15_000 });
  });

  it('clamps the end to media duration', () => {
    expect(fixedTagBounds(4000, 3000, 5000, 5000)).toEqual({ startMs: 1000, endMs: 5000 });
  });
});

describe('startStopOpenBounds', () => {
  it('opens with equal start and end', () => {
    expect(startStopOpenBounds(1234.6)).toEqual({ startMs: 1235, endMs: 1235 });
  });
});

describe('template hotkeys', () => {
  it('finds categories and labels case-insensitively', () => {
    expect(findCategoryByHotkey(spielanalyse, 'q')?.id).toBe('regain');
    expect(findLabelByHotkey(spielanalyse, '1')?.id).toBe('own');
    expect(findLabelByHotkey(spielanalyse, 'I')).toBeUndefined();
  });

  it('never matches a category without hotkey', () => {
    const [first, ...rest] = spielanalyse.categories;
    if (!first) throw new Error('expected category');
    const template = { ...spielanalyse, categories: [{ ...first, hotkey: null }, ...rest] };
    expect(findCategoryByHotkey(template, 'null')).toBeUndefined();
    expect(findCategoryByHotkey(template, '')).toBeUndefined();
  });
});

describe('applyLabel', () => {
  it('toggles and respects exclusive groups', () => {
    expect(applyLabel(spielanalyse, ['own'], 'opp')).toEqual(['opp']);
    expect(applyLabel(spielanalyse, ['own'], 'own')).toEqual([]);
    expect(applyLabel(spielanalyse, ['own'], 'att')).toEqual(['own', 'att']);
  });
});

describe('players', () => {
  const squad = [
    { id: 'p7', number: 7, positions: ['W'] },
    { id: 'gk', number: 1, positions: ['GK'] },
    { id: 'p10', number: 10, positions: ['AM'] },
  ];

  it('resolves shirt numbers and unique ids', () => {
    expect(resolvePlayerId(squad, 7)).toBe('p7');
    expect(resolvePlayerId(squad, 9)).toBeNull();
    expect(appendPlayerId(['p7'], 'p7')).toEqual(['p7']);
    expect(togglePlayerId(['p7'], 'p10')).toEqual(['p7', 'p10']);
    expect(togglePlayerId(['p7', 'p10'], 'p7')).toEqual(['p10']);
  });

  it('parses 1–2 digit shirt numbers', () => {
    expect(parsePlayerNumberBuffer('7')).toBe(7);
    expect(parsePlayerNumberBuffer('10')).toBe(10);
    expect(parsePlayerNumberBuffer('')).toBeNull();
    expect(parsePlayerNumberBuffer('100')).toBeNull();
  });

  it('reserves digits for players when askPlayer is true', () => {
    const regain = spielanalyse.categories.find((category) => category.id === 'regain');
    const pressing = spielanalyse.categories.find((category) => category.id === 'pressing');
    if (!regain || !pressing) throw new Error('missing categories');
    expect(digitKeyAssignsPlayer(regain)).toBe(true);
    expect(digitKeyAssignsPlayer(pressing)).toBe(false);
  });
});

describe('misc helpers', () => {
  it('clamps the assign window and maps rating actions', () => {
    expect(clampQuickAssignMs(100)).toBe(500);
    expect(clampQuickAssignMs(2500)).toBe(2500);
    expect(ratingFromAction('tagging.rateGood')).toBe('good');
    expect(ratingFromAction('tagging.rateBad')).toBe('bad');
  });

  it('picks the last created tag', () => {
    expect(
      lastTagByCreatedAt([
        { id: 'a', createdAt: 1 },
        { id: 'c', createdAt: 3 },
        { id: 'b', createdAt: 2 },
      ])?.id,
    ).toBe('c');
    expect(lastTagByCreatedAt([])).toBeNull();
  });
});
