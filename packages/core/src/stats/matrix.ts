// SPDX-License-Identifier: GPL-3.0-only
// TAG-9 stats matrix: counts tags per row × column (decided 2026-12-19).
// Multi-valued axes (players, labels) count a tag once per value, so row/column totals can
// exceed the number of tags — the UI labels them as "beteiligt", not as a sum.
import { TAG_RATINGS, type TagRating } from '../tag/tag';

export const MATRIX_ROW_AXES = ['players', 'categories'] as const;
export type MatrixRowAxis = (typeof MATRIX_ROW_AXES)[number];
export const MATRIX_COLUMN_AXES = ['categories', 'labels', 'rating'] as const;
export type MatrixColumnAxis = (typeof MATRIX_COLUMN_AXES)[number];

/** Key for "no player" / "no label" / "no rating". */
export const MATRIX_NONE = '__none__';

export interface MatrixTag {
  id: string;
  categoryId: string;
  playerIds: readonly string[];
  labelIds: readonly string[];
  rating: TagRating | null;
}

export interface MatrixOrder {
  /** Category ids in template order. */
  categories: readonly string[];
  /** Label ids in template order. */
  labels: readonly string[];
  /** Player ids in display order (shirt number). */
  players: readonly string[];
}

export interface StatsMatrix {
  rows: MatrixRowAxis;
  columns: MatrixColumnAxis;
  rowKeys: string[];
  columnKeys: string[];
  /** Tag ids per `cellKey(row, column)`; missing = 0. */
  cells: ReadonlyMap<string, readonly string[]>;
  rowTotals: ReadonlyMap<string, number>;
  columnTotals: ReadonlyMap<string, number>;
  /** Number of distinct tags counted. */
  total: number;
  /** Highest cell count, for the heat scale. */
  max: number;
}

export const cellKey = (row: string, column: string): string => `${row}|${column}`;

function values(tag: MatrixTag, axis: MatrixRowAxis | MatrixColumnAxis): readonly string[] {
  switch (axis) {
    case 'categories':
      return [tag.categoryId];
    case 'players':
      return tag.playerIds.length > 0 ? tag.playerIds : [MATRIX_NONE];
    case 'labels':
      return tag.labelIds.length > 0 ? tag.labelIds : [MATRIX_NONE];
    case 'rating':
      return [tag.rating ?? MATRIX_NONE];
  }
}

/** Known keys in their order, then unknown ones that occur (sorted), then "none" last. */
function orderedKeys(known: readonly string[], present: ReadonlySet<string>): string[] {
  const extra = [...present].filter((key) => key !== MATRIX_NONE && !known.includes(key)).sort();
  const keys = [...known.filter((key) => present.has(key)), ...extra];
  if (present.has(MATRIX_NONE)) keys.push(MATRIX_NONE);
  return keys;
}

function knownFor(axis: MatrixRowAxis | MatrixColumnAxis, order: MatrixOrder): readonly string[] {
  if (axis === 'rating') return TAG_RATINGS;
  return order[axis];
}

export function buildMatrix(
  tags: readonly MatrixTag[],
  axes: { rows: MatrixRowAxis; columns: MatrixColumnAxis },
  order: MatrixOrder,
): StatsMatrix {
  const cells = new Map<string, string[]>();
  const rowTotals = new Map<string, number>();
  const columnTotals = new Map<string, number>();
  const rowsPresent = new Set<string>();
  const columnsPresent = new Set<string>();
  let max = 0;

  for (const tag of tags) {
    const rowValues = values(tag, axes.rows);
    const columnValues = values(tag, axes.columns);
    for (const row of rowValues) {
      rowsPresent.add(row);
      rowTotals.set(row, (rowTotals.get(row) ?? 0) + 1);
    }
    for (const column of columnValues) {
      columnsPresent.add(column);
      columnTotals.set(column, (columnTotals.get(column) ?? 0) + 1);
    }
    for (const row of rowValues) {
      for (const column of columnValues) {
        const key = cellKey(row, column);
        const list = cells.get(key) ?? [];
        list.push(tag.id);
        cells.set(key, list);
        max = Math.max(max, list.length);
      }
    }
  }

  return {
    rows: axes.rows,
    columns: axes.columns,
    rowKeys: orderedKeys(knownFor(axes.rows, order), rowsPresent),
    columnKeys: orderedKeys(knownFor(axes.columns, order), columnsPresent),
    cells,
    rowTotals,
    columnTotals,
    total: tags.length,
    max,
  };
}

/** Tag ids of a whole row or column (deduplicated), for "play row" / header clicks. */
export function tagIdsOf(matrix: StatsMatrix, keys: { row?: string; column?: string }): string[] {
  const ids = new Set<string>();
  for (const row of matrix.rowKeys) {
    if (keys.row !== undefined && row !== keys.row) continue;
    for (const column of matrix.columnKeys) {
      if (keys.column !== undefined && column !== keys.column) continue;
      for (const id of matrix.cells.get(cellKey(row, column)) ?? []) ids.add(id);
    }
  }
  return [...ids];
}
