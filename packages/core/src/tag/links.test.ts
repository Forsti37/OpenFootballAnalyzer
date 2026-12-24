// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { buildLinkIndex, previousTagForLink } from './links';

const tag = (id: string, createdAt: number, categoryId = 'c') => ({ id, createdAt, categoryId });

describe('previousTagForLink', () => {
  it('picks the tag created right before the current one', () => {
    const tags = [tag('a', 10), tag('b', 30), tag('c', 20), tag('d', 40)];
    expect(previousTagForLink(tags, tag('b', 30))?.id).toBe('c');
  });

  it('breaks createdAt ties by id and returns null for the first tag', () => {
    const tags = [tag('01A', 10), tag('01B', 10)];
    expect(previousTagForLink(tags, tag('01B', 10))?.id).toBe('01A');
    expect(previousTagForLink(tags, tag('01A', 10))).toBeNull();
  });
});

describe('buildLinkIndex', () => {
  const tags = [tag('win', 1, 'regain'), tag('shot', 2, 'shot'), tag('cross', 3, 'cross')];
  const index = buildLinkIndex(
    [
      { fromTagId: 'win', toTagId: 'shot', kind: 'leads_to' },
      { fromTagId: 'cross', toTagId: 'win', kind: 'part_of' },
      { fromTagId: 'win', toTagId: 'gone', kind: 'leads_to' },
    ],
    tags,
  );

  it('marks both ends of every link as linked', () => {
    expect(index.isLinked('win')).toBe(true);
    expect(index.isLinked('cross')).toBe(true);
    expect(index.isLinked('nope')).toBe(false);
  });

  it('collects leads_to target categories only, ignoring missing tags', () => {
    expect(index.leadsToCategories('win')).toEqual(['shot']);
    expect(index.leadsToCategories('cross')).toEqual([]);
  });
});
