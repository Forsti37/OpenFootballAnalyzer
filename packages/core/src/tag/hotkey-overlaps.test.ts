// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { findHotkeyOverlaps } from './hotkey-overlaps';
import type { TagTemplate } from './schema';

const name = (n: string) => ({ de: n, en: n });
const template: TagTemplate = {
  id: 't',
  version: 1,
  name: name('T'),
  categories: [
    {
      id: 'c1',
      name: name('Flanke'),
      color: '#112233',
      hotkey: 'F',
      mode: 'fixed',
      leadMs: 0,
      lagMs: 0,
      defaultLabels: [],
      askPlayer: false,
      askRating: false,
    },
  ],
  labelGroups: [
    {
      id: 'g',
      name: name('G'),
      exclusive: false,
      labels: [
        { id: 'l1', name: name('Fern'), hotkey: 'f' },
        { id: 'l2', name: name('Nah'), hotkey: 'N' },
        { id: 'l3', name: name('Ohne') },
      ],
    },
  ],
};

describe('findHotkeyOverlaps', () => {
  it('reports labels sharing a letter with a category (case-insensitive)', () => {
    expect(findHotkeyOverlaps(template)).toEqual([{ key: 'F', categoryId: 'c1', labelId: 'l1' }]);
  });
  it('ignores categories without a hotkey', () => {
    const [first] = template.categories;
    if (!first) throw new Error('expected category');
    expect(findHotkeyOverlaps({ ...template, categories: [{ ...first, hotkey: null }] })).toEqual(
      [],
    );
  });
  it('returns nothing without overlap', () => {
    const clean = { ...template, labelGroups: [] };
    expect(findHotkeyOverlaps(clean)).toEqual([]);
  });
});
