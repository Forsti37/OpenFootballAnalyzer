// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { buildMatrix, cellKey, MATRIX_NONE, tagIdsOf, type MatrixTag } from './matrix';

const order = { categories: ['cross', 'shot'], labels: ['left', 'right'], players: ['p7', 'p9'] };
const tag = (id: string, over: Partial<MatrixTag> = {}): MatrixTag => ({
  id,
  categoryId: 'cross',
  playerIds: [],
  labelIds: [],
  rating: null,
  ...over,
});

describe('buildMatrix', () => {
  const tags = [
    tag('a', { playerIds: ['p7'] }),
    tag('b', { playerIds: ['p7', 'p9'], categoryId: 'shot', rating: 'good' }),
    tag('c', { labelIds: ['left', 'right'], rating: 'bad' }),
    tag('d', { categoryId: 'mystery' }),
  ];

  it('counts players × categories with a "no player" row and multi-player tags in each row', () => {
    const m = buildMatrix(tags, { rows: 'players', columns: 'categories' }, order);
    expect(m.rowKeys).toEqual(['p7', 'p9', MATRIX_NONE]);
    expect(m.columnKeys).toEqual(['cross', 'shot', 'mystery']);
    expect(m.cells.get(cellKey('p7', 'cross'))).toEqual(['a']);
    expect(m.cells.get(cellKey('p9', 'shot'))).toEqual(['b']);
    expect(m.cells.get(cellKey(MATRIX_NONE, 'cross'))).toEqual(['c']);
    expect(m.rowTotals.get('p7')).toBe(2);
    expect(m.total).toBe(4);
    expect(m.max).toBe(1);
  });

  it('counts labels per label with a "no label" column, and ratings in fixed order', () => {
    const byLabel = buildMatrix(tags, { rows: 'categories', columns: 'labels' }, order);
    expect(byLabel.columnKeys).toEqual(['left', 'right', MATRIX_NONE]);
    expect(byLabel.columnTotals.get('left')).toBe(1);
    expect(byLabel.cells.get(cellKey('cross', MATRIX_NONE))).toEqual(['a']);

    const byRating = buildMatrix(tags, { rows: 'categories', columns: 'rating' }, order);
    expect(byRating.columnKeys).toEqual(['good', 'bad', MATRIX_NONE]);
    expect(byRating.cells.get(cellKey('cross', MATRIX_NONE))).toEqual(['a']);
  });

  it('returns deduplicated tag ids of a row or column', () => {
    const m = buildMatrix(tags, { rows: 'players', columns: 'categories' }, order);
    expect(tagIdsOf(m, { column: 'shot' })).toEqual(['b']);
    expect(tagIdsOf(m, { row: 'p7' }).sort()).toEqual(['a', 'b']);
    expect(tagIdsOf(m, {}).sort()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('handles no tags', () => {
    const m = buildMatrix([], { rows: 'players', columns: 'categories' }, order);
    expect(m.rowKeys).toEqual([]);
    expect(m.total).toBe(0);
    expect(m.max).toBe(0);
  });
});
