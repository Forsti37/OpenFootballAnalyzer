// SPDX-License-Identifier: GPL-3.0-only
// TAG-7 tag row per DESIGN.md §4: time (mono) · category (3 px bar) · #players · rating shape ·
// labels · note. Click the note (or Enter/F2 on it) to edit inline (Enter saves, Esc cancels).
import { formatRulerTime } from '@ofa/core';
import type { TagDto, TagListColumn } from '@ofa/ipc';
import { cn } from '@ofa/ui';
import { memo, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RatingMark } from '../rating-mark';

export interface TagRowView {
  tag: TagDto;
  categoryName: string;
  color: string;
  playerNumbers: number[];
  labelNames: string[];
  /** `23'`; null outside the match, then the video time shows. */
  matchTime: string | null;
}

export interface TagListRowProps {
  row: TagRowView;
  columns: readonly TagListColumn[];
  top: number;
  selected: boolean;
  readOnly: boolean;
  onSelect: (tag: TagDto) => void;
  onSaveNote: (tag: TagDto, note: string) => void;
}

export const TagListRow = memo(function TagListRow({
  row,
  columns,
  top,
  selected,
  readOnly,
  onSelect,
  onSaveNote,
}: TagListRowProps): React.JSX.Element {
  const { t } = useTranslation();
  const { tag } = row;
  const [editing, setEditing] = useState<string | null>(null);
  // Esc must not save: the input unmounts afterwards and may still report a blur.
  const cancelled = useRef(false);
  // A virtualised row unmounts when scrolled away (or filtered out) mid-edit; React fires no
  // blur then, so keep the draft and save it on unmount — a typed note is never lost.
  const draft = useRef<string | null>(null);
  const latest = useRef({ tag, onSaveNote });
  useEffect(() => {
    draft.current = editing;
    latest.current = { tag, onSaveNote };
  });
  useEffect(
    () => () => {
      const pending = draft.current;
      if (pending !== null && !cancelled.current) {
        latest.current.onSaveNote(latest.current.tag, pending);
      }
    },
    [],
  );
  const videoTime = formatRulerTime(tag.startMs, 1000);
  const time = row.matchTime ?? videoTime;

  return (
    <div
      role="listitem"
      className={cn(
        'absolute inset-x-0 flex h-8 items-center gap-2 border-b border-l-(length:--bar-width) border-b-border pr-2 pl-2 text-xs',
        selected ? 'bg-surface-3' : 'hover:bg-surface-2',
      )}
      style={{ top, borderLeftColor: row.color }}
      data-testid="tag-row"
      data-tag-id={tag.id}
    >
      <button
        type="button"
        className="flex min-w-0 flex-1 items-center gap-2 self-stretch text-left focus-visible:outline-2 focus-visible:outline-accent"
        aria-label={t('tagList.row', { category: row.categoryName, time })}
        aria-current={selected}
        title={t('tagList.videoTime', { time: videoTime })}
        onClick={() => {
          onSelect(tag);
        }}
      >
        <span className="w-12 shrink-0 font-mono text-fg-muted tabular-nums" data-testid="tag-time">
          {time}
        </span>
        <span className="min-w-0 truncate text-fg">{row.categoryName}</span>
        {columns.includes('players') && row.playerNumbers.length > 0 ? (
          <span className="flex shrink-0 gap-1 font-mono">
            {row.playerNumbers.map((number) => (
              <span key={number} className="rounded-sm bg-surface-3 px-1 text-2xs text-fg">
                #{number}
              </span>
            ))}
          </span>
        ) : null}
        {columns.includes('rating') && tag.rating ? <RatingMark rating={tag.rating} /> : null}
        {columns.includes('labels') && row.labelNames.length > 0 ? (
          <span className="min-w-0 shrink-99 truncate text-2xs text-fg-muted">
            {row.labelNames.join(', ')}
          </span>
        ) : null}
      </button>
      {columns.includes('note') ? (
        editing !== null ? (
          <input
            className="h-6 w-32 shrink-0 rounded-sm border border-accent bg-surface-2 px-1 text-xs text-fg"
            value={editing}
            placeholder={t('tagList.notePlaceholder')}
            aria-label={t('tagList.colNote')}
            maxLength={2000}
            autoFocus
            onChange={(event) => {
              setEditing(event.target.value);
            }}
            onBlur={() => {
              if (!cancelled.current) onSaveNote(tag, editing);
              cancelled.current = false;
              draft.current = null;
              setEditing(null);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
              if (event.key === 'Escape') {
                cancelled.current = true;
                event.currentTarget.blur();
              }
            }}
          />
        ) : (
          <button
            type="button"
            className={cn(
              'h-6 shrink-0 truncate rounded-sm px-1 text-left text-2xs text-fg-muted hover:bg-surface-3 focus-visible:outline-2 focus-visible:outline-accent disabled:hover:bg-transparent',
              // Without a note the room belongs to the category name.
              tag.note === '' ? 'w-8' : 'w-24',
            )}
            title={readOnly ? tag.note : t('tagList.editNote')}
            aria-label={t('tagList.editNote')}
            disabled={readOnly}
            onClick={() => {
              cancelled.current = false;
              setEditing(tag.note);
            }}
            // Enter (closeOpenTag) and F2 (angle 2) are global hotkeys on window. Only while the
            // analyst deliberately focused this cell do they mean "edit": stopPropagation keeps
            // them from reaching the window-level dispatcher.
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== 'F2') return;
              event.preventDefault();
              event.stopPropagation();
              cancelled.current = false;
              setEditing(tag.note);
            }}
            data-testid="tag-note"
          >
            {tag.note}
          </button>
        )
      ) : null}
    </div>
  );
});
