// SPDX-License-Identifier: GPL-3.0-only
// TAG-9 stats tab: matrix of the tags matching the active filter (minus a previous cell
// selection), axis choice, CSV export and ▶ playback. A cell click narrows the tag list.
import {
  buildClipQueue,
  buildMatrix,
  isFilterEmpty,
  MATRIX_COLUMN_AXES,
  MATRIX_ROW_AXES,
  matchesFilter,
  tagIdsOf,
  type Clip,
  type MatrixColumnAxis,
  type MatrixRowAxis,
} from '@ofa/core';
import { tableToCsv } from '@ofa/interop';
import { Button } from '@ofa/ui';
import { Download, Play, Square } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMatch } from '../match/match-context';
import { buildFilterContext } from '../tag/filter-context';
import { useTaggingSession } from '../tag/tagging-context';
import { ClipQueueRunner } from './clip-queue-runner';
import { useAxisLabels } from './axis-labels';
import { StatsMatrixTable } from './stats-matrix';

export interface StatsPanelProps {
  rows: MatrixRowAxis;
  columns: MatrixColumnAxis;
  onAxesChange: (axes: { statsRows?: MatrixRowAxis; statsColumns?: MatrixColumnAxis }) => void;
  onShowTags: () => void;
}

const ROW_LABEL = {
  players: 'stats.rowsPlayers',
  categories: 'stats.rowsCategories',
} as const satisfies Record<MatrixRowAxis, string>;
const COLUMN_LABEL = {
  categories: 'stats.colsCategories',
  labels: 'stats.colsLabels',
  rating: 'stats.colsRating',
} as const satisfies Record<MatrixColumnAxis, string>;

export function StatsPanel({
  rows,
  columns,
  onAxesChange,
  onShowTags,
}: StatsPanelProps): React.JSX.Element {
  const { t } = useTranslation();
  const { tags, links, template, squad, filter, setFilter } = useTaggingSession();
  const { clock } = useMatch();
  const [queue, setQueue] = useState<Clip[] | null>(null);
  const labels = useAxisLabels();

  // The matrix ignores a previous cell selection (tagIds), or it would collapse to that cell.
  const baseFilter = useMemo(() => ({ ...filter, tagIds: [] }), [filter]);
  const counted = useMemo(() => {
    if (isFilterEmpty(baseFilter)) return tags;
    const context = buildFilterContext(template, squad, tags, links, clock);
    return tags.filter((tag) => matchesFilter(tag, baseFilter, context));
  }, [baseFilter, clock, links, squad, tags, template]);

  const matrix = useMemo(
    () =>
      buildMatrix(
        counted,
        { rows, columns },
        {
          categories: template?.categories.map((c) => c.id) ?? [],
          labels: template?.labelGroups.flatMap((g) => g.labels.map((l) => l.id)) ?? [],
          players: [...squad].sort((a, b) => a.number - b.number).map((p) => p.id),
        },
      ),
    [columns, counted, rows, squad, template],
  );

  const tagById = useMemo(() => new Map(tags.map((tag) => [tag.id, tag])), [tags]);
  const play = useCallback(
    (ids: readonly string[]): void => {
      const clips = ids
        .map((id) => tagById.get(id))
        .filter((tag) => tag !== undefined)
        .map((tag) => ({ startMs: tag.startMs, endMs: tag.endMs }));
      if (clips.length > 0) setQueue(buildClipQueue(clips));
    },
    [tagById],
  );
  const select = useCallback(
    (ids: readonly string[]): void => {
      setFilter({ ...filter, tagIds: [...ids] });
      onShowTags();
    },
    [filter, onShowTags, setFilter],
  );
  const stop = useCallback(() => {
    setQueue(null);
  }, []);

  const exportCsv = async (): Promise<void> => {
    const header = [
      `${labels.axis(rows)} \\ ${labels.axis(columns)}`,
      ...matrix.columnKeys.map((key) => labels.key(columns, key)),
      t('stats.total'),
    ];
    const body = matrix.rowKeys.map((row) => [
      labels.key(rows, row),
      ...matrix.columnKeys.map((column) => matrix.cells.get(`${row}|${column}`)?.length ?? 0),
      matrix.rowTotals.get(row) ?? 0,
    ]);
    const footer = [
      t('stats.total'),
      ...matrix.columnKeys.map((column) => matrix.columnTotals.get(column) ?? 0),
      matrix.total,
    ];
    await window.ofa.stats.exportCsv({
      csv: tableToCsv([header, ...body, footer]),
      suggestedName: t('stats.fileName'),
    });
  };

  const filtered = !isFilterEmpty(baseFilter);

  return (
    <section className="flex h-full min-h-0 flex-col" aria-label={t('stats.title')}>
      {queue ? <ClipQueueRunner queue={queue} onDone={stop} /> : null}
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border p-2 text-2xs">
        <label className="flex items-center gap-1 text-fg-muted">
          {t('stats.rows')}
          <select
            className="h-8 rounded-sm border border-border bg-surface-2 px-1 text-xs text-fg"
            value={rows}
            onChange={(event) => {
              onAxesChange({ statsRows: event.target.value as MatrixRowAxis });
            }}
            data-testid="stats-rows"
          >
            {MATRIX_ROW_AXES.map((axis) => (
              <option key={axis} value={axis}>
                {t(ROW_LABEL[axis])}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1 text-fg-muted">
          {t('stats.columns')}
          <select
            className="h-8 rounded-sm border border-border bg-surface-2 px-1 text-xs text-fg"
            value={columns}
            onChange={(event) => {
              onAxesChange({ statsColumns: event.target.value as MatrixColumnAxis });
            }}
            data-testid="stats-columns"
          >
            {MATRIX_COLUMN_AXES.map((axis) => (
              <option key={axis} value={axis}>
                {t(COLUMN_LABEL[axis])}
              </option>
            ))}
          </select>
        </label>
        <div className="ml-auto flex items-center gap-1">
          {queue ? (
            <Button variant="ghost" size="icon" aria-label={t('stats.stop')} onClick={stop}>
              <Square />
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('stats.playAll')}
              disabled={matrix.total === 0}
              onClick={() => {
                play(tagIdsOf(matrix, {}));
              }}
            >
              <Play />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('stats.exportCsv')}
            disabled={matrix.total === 0}
            onClick={() => void exportCsv()}
            data-testid="stats-export"
          >
            <Download />
          </Button>
        </div>
      </div>
      <p className="px-2 py-1 font-mono text-2xs text-fg-faint tabular-nums" aria-live="polite">
        {filtered
          ? t('stats.countFiltered', { count: matrix.total })
          : t('stats.count', { count: matrix.total })}
      </p>
      {matrix.total === 0 ? (
        <p className="px-3 py-2 text-xs text-fg-muted">
          {tags.length === 0 ? t('stats.empty') : t('tagList.noMatch')}
        </p>
      ) : (
        <StatsMatrixTable matrix={matrix} labels={labels} onSelect={select} onPlay={play} />
      )}
    </section>
  );
}
