// SPDX-License-Identifier: GPL-3.0-only
// TAG-9 matrix table: sticky header row + first column, counts in mono, zero cells faint,
// heat as accent opacity steps (tokens only). Cells are buttons (click = list those tags);
// a ▶ inside each non-empty cell plays its clips.
import { cellKey, MATRIX_NONE, type StatsMatrix } from '@ofa/core';
import { cn } from '@ofa/ui';
import { Play } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { RatingMark } from '../rating-mark';
import type { AxisLabels } from './axis-labels';

const HEAT = ['', 'bg-accent/10', 'bg-accent/20', 'bg-accent/35', 'bg-accent/50'] as const;

function heat(count: number, max: number): string {
  if (count === 0 || max === 0) return '';
  return HEAT[Math.min(HEAT.length - 1, Math.ceil((count / max) * (HEAT.length - 1)))] ?? '';
}

export interface StatsMatrixTableProps {
  matrix: StatsMatrix;
  labels: AxisLabels;
  onSelect: (tagIds: readonly string[]) => void;
  onPlay: (tagIds: readonly string[]) => void;
}

export function StatsMatrixTable({
  matrix,
  labels,
  onSelect,
  onPlay,
}: StatsMatrixTableProps): React.JSX.Element {
  const { t } = useTranslation();

  const head = (axis: StatsMatrix['columns'], key: string): React.ReactNode =>
    axis === 'rating' && key !== MATRIX_NONE ? (
      <RatingMark rating={key as 'good' | 'neutral' | 'bad'} />
    ) : (
      labels.key(axis, key)
    );

  return (
    <div className="min-h-0 flex-1 overflow-auto" data-testid="stats-matrix">
      <table aria-label={t('stats.title')} className="border-separate border-spacing-0 text-xs">
        <thead>
          <tr>
            <th
              scope="col"
              className="sticky top-0 left-0 z-20 h-8 border-b border-border bg-surface-1 px-2 text-left text-2xs font-medium text-fg-muted"
            >
              {labels.axis(matrix.rows)} \ {labels.axis(matrix.columns)}
            </th>
            {matrix.columnKeys.map((column) => {
              const color = labels.color(matrix.columns, column);
              return (
                <th
                  key={column}
                  scope="col"
                  className="sticky top-0 z-10 h-8 max-w-24 truncate border-b border-border bg-surface-1 px-2 text-2xs font-medium text-fg"
                  style={color ? { boxShadow: `inset 0 3px 0 ${color}` } : undefined}
                  title={labels.key(matrix.columns, column)}
                >
                  {head(matrix.columns, column)}
                </th>
              );
            })}
            <th
              scope="col"
              className="sticky top-0 z-10 h-8 border-b border-border bg-surface-1 px-2 text-2xs font-medium text-fg-muted"
            >
              {t('stats.total')}
            </th>
          </tr>
        </thead>
        <tbody>
          {matrix.rowKeys.map((row) => {
            const color = labels.color(matrix.rows, row);
            return (
              <tr key={row}>
                <th
                  scope="row"
                  className="sticky left-0 z-10 h-8 max-w-36 truncate border-b border-l-(length:--bar-width) border-b-border bg-surface-1 px-2 text-left font-normal text-fg"
                  style={{ borderLeftColor: color ?? 'transparent' }}
                  title={labels.key(matrix.rows, row)}
                >
                  {labels.key(matrix.rows, row)}
                </th>
                {matrix.columnKeys.map((column) => {
                  const ids = matrix.cells.get(cellKey(row, column)) ?? [];
                  const label = t('stats.cell', {
                    row: labels.key(matrix.rows, row),
                    column: labels.key(matrix.columns, column),
                    count: ids.length,
                  });
                  return (
                    <td
                      key={column}
                      className={cn(
                        'group h-8 border-b border-border p-0',
                        heat(ids.length, matrix.max),
                      )}
                    >
                      {ids.length === 0 ? (
                        <span className="block px-2 text-center font-mono text-fg-faint">·</span>
                      ) : (
                        <div className="flex h-8">
                          <button
                            type="button"
                            className="h-8 min-w-16 flex-1 pr-2 pl-10 text-center font-mono text-fg tabular-nums hover:bg-surface-3/60 focus-visible:outline-2 focus-visible:outline-accent"
                            aria-label={label}
                            onClick={() => {
                              onSelect(ids);
                            }}
                            data-testid={`stats-cell-${row}-${column}`}
                          >
                            {ids.length}
                          </button>
                          <button
                            type="button"
                            className="flex h-8 w-8 shrink-0 items-center justify-center text-fg-faint group-hover:text-fg-muted hover:text-fg focus-visible:text-fg focus-visible:outline-2 focus-visible:outline-accent"
                            aria-label={t('stats.playCell', { label })}
                            onClick={() => {
                              onPlay(ids);
                            }}
                          >
                            <Play className="size-3" />
                          </button>
                        </div>
                      )}
                    </td>
                  );
                })}
                <td className="h-8 border-b border-border px-2 text-center font-mono text-fg-muted tabular-nums">
                  {matrix.rowTotals.get(row) ?? 0}
                </td>
              </tr>
            );
          })}
          <tr>
            <th
              scope="row"
              className="sticky left-0 z-10 h-8 bg-surface-1 px-2 text-left font-medium text-fg-muted"
            >
              {t('stats.total')}
            </th>
            {matrix.columnKeys.map((column) => (
              <td
                key={column}
                className="h-8 px-2 text-center font-mono text-fg-muted tabular-nums"
              >
                {matrix.columnTotals.get(column) ?? 0}
              </td>
            ))}
            <td className="h-8 px-2 text-center font-mono text-fg tabular-nums">{matrix.total}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
