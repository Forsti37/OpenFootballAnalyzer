// SPDX-License-Identifier: GPL-3.0-only
// TAG-7 tag list: filter bar on top, a virtualised list below (smooth with 1000+ tags).
// Click a row = select + seek (same as the timeline); click the note (Enter/F2) to edit inline.
import { formatMatchTime, tagMatchTime, pickLocalizedName, type TagRating } from '@ofa/core';
import { TAG_LIST_COLUMNS, type TagDto, type TagListColumn } from '@ofa/ipc';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePlayerSeek } from '../player/use-player-controller';
import { TagFilterBar } from './tag-filter-bar';
import { useMatch } from '../match/match-context';
import { TagListRow, type TagRowView } from './tag-list-row';
import { useTaggingSession } from './tagging-context';

type SortKey = 'time' | 'category' | 'rating';

const RATING_ORDER: Record<TagRating | 'none', number> = { good: 0, neutral: 1, bad: 2, none: 3 };
const ROW_PX = 32;
const COLUMN_LABEL = {
  players: 'tagList.colPlayers',
  rating: 'tagList.colRating',
  labels: 'tagList.colLabels',
  note: 'tagList.colNote',
} as const satisfies Record<TagListColumn, string>;

const collators = new Map<string, Intl.Collator>();
/** One collator per UI language: sorts names the way the user's locale expects (ä, ö, ü …). */
function collatorFor(language: string): Intl.Collator {
  let collator = collators.get(language);
  if (!collator) {
    collator = new Intl.Collator(language);
    collators.set(language, collator);
  }
  return collator;
}

export interface TagListPanelProps {
  columns: readonly TagListColumn[];
  onColumnsChange: (columns: TagListColumn[]) => void;
}

export function TagListPanel({ columns, onColumnsChange }: TagListPanelProps): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const { tags, template, squad, matchingIds, selectedId, selectTag, updateTag, readOnly } =
    useTaggingSession();
  const { seekToMs, hasVideo } = usePlayerSeek();
  const { clock } = useMatch();
  const [sort, setSort] = useState<SortKey>('time');

  const rows = useMemo((): TagRowView[] => {
    const categories = new Map(template?.categories.map((c) => [c.id, c]) ?? []);
    const labels = new Map(
      template?.labelGroups.flatMap((group) => group.labels.map((label) => [label.id, label])) ??
        [],
    );
    const players = new Map(squad.map((player) => [player.id, player.number]));
    const visible = tags.filter((tag) => matchingIds === null || matchingIds.has(tag.id));
    const view = visible.map((tag): TagRowView => {
      const category = categories.get(tag.categoryId);
      const time = tagMatchTime(clock, tag);
      return {
        tag,
        matchTime: time && (formatMatchTime(time) ?? t(`match.period.${time.period}`)),
        categoryName: category
          ? pickLocalizedName(category.name, i18n.language)
          : t('timeline.other'),
        color: category?.color ?? 'var(--rating-neutral)',
        playerNumbers: tag.playerIds
          .map((id) => players.get(id))
          .filter((n): n is number => n !== undefined),
        labelNames: tag.labelIds.map((id) => {
          const label = labels.get(id);
          return label ? pickLocalizedName(label.name, i18n.language) : id;
        }),
      };
    });
    const collator = collatorFor(i18n.language);
    const byTime = (a: TagRowView, b: TagRowView): number =>
      a.tag.startMs - b.tag.startMs || a.tag.endMs - b.tag.endMs;
    return view.sort((a, b) => {
      if (sort === 'category')
        return collator.compare(a.categoryName, b.categoryName) || byTime(a, b);
      if (sort === 'rating') {
        return (
          RATING_ORDER[a.tag.rating ?? 'none'] - RATING_ORDER[b.tag.rating ?? 'none'] ||
          byTime(a, b)
        );
      }
      return byTime(a, b);
    });
  }, [clock, i18n.language, matchingIds, sort, squad, t, tags, template]);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack Virtual is the decided list virtualiser (AGENTS §4); its API is not memo-safe by design
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_PX,
    overscan: 12,
  });

  const onSelect = useCallback(
    (tag: TagDto): void => {
      selectTag(tag.id);
      if (hasVideo) seekToMs(tag.startMs);
    },
    [hasVideo, seekToMs, selectTag],
  );
  const onSaveNote = useCallback(
    (tag: TagDto, note: string): void => {
      if (note !== tag.note) void updateTag({ id: tag.id, note });
    },
    [updateTag],
  );
  const toggleColumn = (column: TagListColumn): void => {
    onColumnsChange(
      columns.includes(column)
        ? columns.filter((item) => item !== column)
        : TAG_LIST_COLUMNS.filter((item) => item === column || columns.includes(item)),
    );
  };

  return (
    <section className="flex h-full min-h-0 flex-col" aria-label={t('tagList.title')}>
      <TagFilterBar shown={rows.length} total={tags.length} />
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-border px-2 text-2xs">
        <label className="flex items-center gap-1 text-fg-muted">
          {t('tagList.sort')}
          <select
            className="h-8 rounded-sm border border-border bg-surface-2 px-1 text-xs text-fg"
            value={sort}
            onChange={(event) => {
              setSort(event.target.value as SortKey);
            }}
            data-testid="tag-list-sort"
          >
            <option value="time">{t('tagList.sortTime')}</option>
            <option value="category">{t('tagList.sortCategory')}</option>
            <option value="rating">{t('tagList.sortRating')}</option>
          </select>
        </label>
        <details className="relative ml-auto">
          <summary className="flex h-8 cursor-pointer items-center text-fg-muted hover:text-fg">
            {t('tagList.columns')}
          </summary>
          <div className="absolute right-0 z-10 mt-1 flex flex-col gap-1 rounded-md border border-border bg-surface-2 p-2 shadow-lg">
            {TAG_LIST_COLUMNS.map((column) => (
              <label key={column} className="flex h-8 items-center gap-2 text-xs text-fg">
                <input
                  type="checkbox"
                  checked={columns.includes(column)}
                  onChange={() => {
                    toggleColumn(column);
                  }}
                />
                {t(COLUMN_LABEL[column])}
              </label>
            ))}
          </div>
        </details>
      </div>
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto" data-testid="tag-list">
        {rows.length === 0 ? (
          <p className="px-3 py-2 text-xs text-fg-muted">
            {tags.length === 0 ? t('tagList.empty') : t('tagList.noMatch')}
          </p>
        ) : (
          <div role="list" className="relative" style={{ height: virtualizer.getTotalSize() }}>
            {virtualizer.getVirtualItems().map((item) => {
              const row = rows[item.index];
              if (!row) return null;
              return (
                <TagListRow
                  key={row.tag.id}
                  row={row}
                  columns={columns}
                  top={item.start}
                  selected={row.tag.id === selectedId}
                  readOnly={readOnly}
                  onSelect={onSelect}
                  onSaveNote={onSaveNote}
                />
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
