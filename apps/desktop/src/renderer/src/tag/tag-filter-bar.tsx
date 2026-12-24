// SPDX-License-Identifier: GPL-3.0-only
// TAG-8 filter bar: text search always visible; chip groups (OR within a group, AND across
// groups), time range, pitch zones (TAG-5), links (TAG-6) and saved filters in a collapsible
// section. Periods show up once a kick-off is set.
import {
  EMPTY_TAG_FILTER,
  findFilterByName,
  FILTER_RATINGS,
  formatRulerTime,
  isFilterEmpty,
  MATCH_PERIODS,
  parseClockInput,
  pickLocalizedName,
  PITCH_ZONE_IDS,
  type PitchChannel,
  type PitchThird,
  type FilterRating,
  type TagFilter,
} from '@ofa/core';
import type { SavedFilterDto } from '@ofa/ipc';
import { Button, cn, Input } from '@ofa/ui';
import { Save, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RatingMark } from '../rating-mark';
import { useMatch } from '../match/match-context';
import { FilterChip as Chip } from './filter-chip';
import { useTaggingSession } from './tagging-context';
import { CHANNEL_LABEL, THIRD_LABEL } from './zone-label';

type IdGroup = 'categoryIds' | 'labelIds' | 'playerIds';

function toggled<T>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

/** Number of active criteria, for the collapsed button badge. */
function activeCount(filter: TagFilter): number {
  return (
    filter.categoryIds.length +
    filter.labelIds.length +
    filter.playerIds.length +
    filter.ratings.length +
    (filter.fromMs === null ? 0 : 1) +
    (filter.toMs === null ? 0 : 1) +
    filter.periods.length +
    filter.pitchZones.length +
    (filter.linked === null ? 0 : 1) +
    filter.leadsToCategoryIds.length
  );
}

export function TagFilterBar({
  shown,
  total,
}: {
  shown: number;
  total: number;
}): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const { filter, setFilter, template, squad } = useTaggingSession();
  const { clock } = useMatch();
  // A saved filter may ask for a period this match does not have: keep it visible.
  const periods = MATCH_PERIODS.filter(
    (period) => clock.periods.includes(period) || filter.periods.includes(period),
  );
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<SavedFilterDto[]>([]);
  const [savedId, setSavedId] = useState('');
  const [saveName, setSaveName] = useState<string | null>(null);
  const [fromText, setFromText] = useState('');
  const [toText, setToText] = useState('');

  useEffect(() => {
    void window.ofa.filters.list().then(setSaved);
  }, []);

  const patch = (next: Partial<TagFilter>): void => {
    setFilter({ ...filter, ...next });
  };
  const toggleId = (group: IdGroup, id: string): void => {
    patch({ [group]: toggled(filter[group], id) });
  };
  const toggleRating = (rating: FilterRating): void => {
    patch({ ratings: toggled(filter.ratings, rating) });
  };
  // Applied on Enter/blur only, so typing "45:00" never flickers through 4 min, 45 min, …
  // Invalid text reverts to the value actually in effect — the field never lies.
  const commitTime = (which: 'fromMs' | 'toMs', text: string): void => {
    const setText = which === 'fromMs' ? setFromText : setToText;
    const ms = text.trim() === '' ? null : parseClockInput(text);
    if (ms === null && text.trim() !== '') {
      const current = filter[which];
      setText(current === null ? '' : formatRulerTime(current, 1000));
      return;
    }
    if (ms !== filter[which]) patch({ [which]: ms });
  };
  const clear = (): void => {
    setFilter(EMPTY_TAG_FILTER);
    setSavedId('');
    setFromText('');
    setToText('');
  };
  const applySaved = (id: string): void => {
    setSavedId(id);
    const entry = saved.find((item) => item.id === id);
    if (!entry) return;
    setFilter(entry.filter);
    setFromText(entry.filter.fromMs === null ? '' : formatRulerTime(entry.filter.fromMs, 1000));
    setToText(entry.filter.toMs === null ? '' : formatRulerTime(entry.filter.toMs, 1000));
  };
  const save = async (): Promise<void> => {
    const name = saveName?.trim() ?? '';
    if (name === '') return;
    // Same name (ignoring case) overwrites that filter — the form shows this before saving.
    const existing = findFilterByName(saved, name);
    const result = await window.ofa.filters.save({
      ...(existing ? { id: existing.id } : {}),
      name,
      // A matrix-cell selection is transient and never saved.
      filter: { ...filter, tagIds: [] },
    });
    setSaveName(null);
    if (!result) return;
    setSaved(await window.ofa.filters.list());
    setSavedId(result.id);
  };
  const removeSaved = async (): Promise<void> => {
    if (!savedId) return;
    setSaved(await window.ofa.filters.delete(savedId));
    setSavedId('');
  };

  const overwriteTarget = saveName === null ? undefined : findFilterByName(saved, saveName);
  const timeInvalid = (text: string): boolean =>
    text.trim() !== '' && parseClockInput(text) === null;
  const count = activeCount(filter);
  const labelGroups = template?.labelGroups ?? [];

  return (
    <div className="shrink-0 border-b border-border" data-testid="tag-filter-bar">
      <div className="flex items-center gap-1 p-2">
        <Input
          type="search"
          className="h-8 min-w-0 flex-1"
          placeholder={t('filter.search')}
          aria-label={t('filter.search')}
          value={filter.text}
          onChange={(event) => {
            patch({ text: event.target.value });
          }}
          data-testid="filter-text"
        />
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('filter.toggle')}
          aria-expanded={open}
          className={cn('relative', count > 0 && 'text-accent')}
          onClick={() => {
            setOpen(!open);
          }}
          data-testid="filter-toggle"
        >
          <SlidersHorizontal />
          {count > 0 ? (
            <span className="absolute -top-0.5 -right-0.5 rounded-sm bg-accent px-1 font-mono text-2xs text-accent-contrast">
              {count}
            </span>
          ) : null}
        </Button>
        {!isFilterEmpty(filter) ? (
          <Button variant="ghost" size="icon" aria-label={t('filter.clear')} onClick={clear}>
            <X />
          </Button>
        ) : null}
      </div>
      {filter.tagIds.length > 0 ? (
        <div className="px-2 pb-1">
          <button
            type="button"
            className="inline-flex h-8 items-center gap-1 rounded-sm border border-accent bg-surface-3 px-2 text-xs text-fg focus-visible:outline-2 focus-visible:outline-accent"
            aria-label={t('filter.selectionRemove', { count: filter.tagIds.length })}
            onClick={() => {
              patch({ tagIds: [] });
            }}
            data-testid="filter-selection"
          >
            {t('filter.selection', { count: filter.tagIds.length })}
            <X className="size-3" />
          </button>
        </div>
      ) : null}
      <p className="px-2 pb-1 font-mono text-2xs text-fg-faint tabular-nums" aria-live="polite">
        {t('tagList.count', { shown, total })}
      </p>

      {open ? (
        <div className="flex max-h-80 flex-col gap-3 overflow-y-auto px-2 pb-2">
          <div className="flex items-center gap-1">
            <select
              className="h-8 min-w-0 flex-1 rounded-sm border border-border bg-surface-2 px-1 text-xs text-fg"
              aria-label={t('filter.saved')}
              value={savedId}
              onChange={(event) => {
                applySaved(event.target.value);
              }}
              data-testid="filter-saved"
            >
              <option value="">{t('filter.savedNone')}</option>
              {saved.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('filter.saveAs')}
              onClick={() => {
                setSaveName(saved.find((item) => item.id === savedId)?.name ?? '');
              }}
              data-testid="filter-save-as"
            >
              <Save />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('filter.delete')}
              disabled={!savedId}
              onClick={() => void removeSaved()}
            >
              <Trash2 />
            </Button>
          </div>
          {saveName !== null ? (
            <form
              className="flex items-center gap-1"
              onSubmit={(event) => {
                event.preventDefault();
                void save();
              }}
            >
              <Input
                className="h-8 min-w-0 flex-1"
                placeholder={t('filter.saveName')}
                aria-label={t('filter.saveName')}
                value={saveName}
                maxLength={80}
                autoFocus
                onChange={(event) => {
                  setSaveName(event.target.value);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') setSaveName(null);
                }}
                aria-describedby={overwriteTarget ? 'filter-overwrite-hint' : undefined}
                data-testid="filter-save-name"
              />
              <Button
                type="submit"
                variant="primary"
                disabled={saveName.trim() === ''}
                data-testid="filter-save-submit"
              >
                {overwriteTarget ? t('filter.overwrite') : t('filter.save')}
              </Button>
            </form>
          ) : null}
          {overwriteTarget ? (
            <p
              id="filter-overwrite-hint"
              role="status"
              className="text-2xs text-fg-muted"
              data-testid="filter-overwrite-hint"
            >
              {t('filter.overwriteHint', { name: overwriteTarget.name })}
            </p>
          ) : null}

          {periods.length > 0 ? (
            <fieldset className="flex flex-col gap-1">
              <legend className="mb-1 text-2xs text-fg-muted">{t('filter.periods')}</legend>
              <div className="flex flex-wrap gap-1">
                {periods.map((period) => (
                  <Chip
                    key={period}
                    pressed={filter.periods.includes(period)}
                    onToggle={() => {
                      patch({ periods: toggled(filter.periods, period) });
                    }}
                    testId={`filter-period-${period}`}
                  >
                    {t(`match.periodLong.${period}`)}
                  </Chip>
                ))}
              </div>
            </fieldset>
          ) : null}

          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 text-2xs text-fg-muted">{t('filter.categories')}</legend>
            <div className="flex flex-wrap gap-1">
              {(template?.categories ?? []).map((category) => (
                <Chip
                  key={category.id}
                  color={category.color}
                  pressed={filter.categoryIds.includes(category.id)}
                  onToggle={() => {
                    toggleId('categoryIds', category.id);
                  }}
                  testId={`filter-category-${category.id}`}
                >
                  {pickLocalizedName(category.name, i18n.language)}
                </Chip>
              ))}
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 text-2xs text-fg-muted">{t('filter.ratings')}</legend>
            <div className="flex flex-wrap gap-1">
              {FILTER_RATINGS.map((rating) => (
                <Chip
                  key={rating}
                  pressed={filter.ratings.includes(rating)}
                  onToggle={() => {
                    toggleRating(rating);
                  }}
                  testId={`filter-rating-${rating}`}
                >
                  {rating === 'none' ? t('filter.unrated') : <RatingMark rating={rating} />}
                </Chip>
              ))}
            </div>
          </fieldset>

          {squad.length > 0 ? (
            <fieldset className="flex flex-col gap-1">
              <legend className="mb-1 text-2xs text-fg-muted">{t('filter.players')}</legend>
              <div className="flex flex-wrap gap-1">
                {[...squad]
                  .sort((a, b) => a.number - b.number)
                  .map((player) => (
                    <Chip
                      key={player.id}
                      pressed={filter.playerIds.includes(player.id)}
                      onToggle={() => {
                        toggleId('playerIds', player.id);
                      }}
                    >
                      <span className="font-mono">#{player.number}</span>
                      <span className="max-w-24 truncate">{player.lastName}</span>
                    </Chip>
                  ))}
              </div>
            </fieldset>
          ) : null}

          {labelGroups.map((group) => (
            <fieldset key={group.id} className="flex flex-col gap-1">
              <legend className="mb-1 text-2xs text-fg-muted">
                {t('filter.labels')} · {pickLocalizedName(group.name, i18n.language)}
              </legend>
              <div className="flex flex-wrap gap-1">
                {group.labels.map((label) => (
                  <Chip
                    key={label.id}
                    pressed={filter.labelIds.includes(label.id)}
                    onToggle={() => {
                      toggleId('labelIds', label.id);
                    }}
                  >
                    {pickLocalizedName(label.name, i18n.language)}
                  </Chip>
                ))}
              </div>
            </fieldset>
          ))}

          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 text-2xs text-fg-muted">{t('filter.zones')}</legend>
            {/* Same orientation as the mini pitch: own goal left, columns = thirds. */}
            <div
              className="grid grid-flow-col grid-cols-3 grid-rows-5 gap-px rounded-sm bg-border p-px"
              data-testid="filter-zones"
            >
              {PITCH_ZONE_IDS.map((zone) => {
                const [third, channel] = zone.split('-') as [PitchThird, PitchChannel];
                const pressed = filter.pitchZones.includes(zone);
                return (
                  <button
                    key={zone}
                    type="button"
                    aria-pressed={pressed}
                    aria-label={`${t(THIRD_LABEL[third])} · ${t(CHANNEL_LABEL[channel])}`}
                    title={`${t(THIRD_LABEL[third])} · ${t(CHANNEL_LABEL[channel])}`}
                    className={cn(
                      'h-8 transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-accent',
                      pressed ? 'bg-accent' : 'bg-surface-2 hover:bg-surface-3',
                    )}
                    onClick={() => {
                      patch({ pitchZones: toggled(filter.pitchZones, zone) });
                    }}
                    data-testid={`filter-zone-${zone}`}
                  />
                );
              })}
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 text-2xs text-fg-muted">{t('filter.links')}</legend>
            <div className="flex flex-wrap gap-1">
              {([null, true, false] as const).map((value) => (
                <Chip
                  key={String(value)}
                  pressed={filter.linked === value}
                  onToggle={() => {
                    patch({ linked: value });
                  }}
                  testId={`filter-linked-${String(value)}`}
                >
                  {t(
                    value === null
                      ? 'filter.linkedAll'
                      : value
                        ? 'filter.linkedOnly'
                        : 'filter.unlinkedOnly',
                  )}
                </Chip>
              ))}
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 text-2xs text-fg-muted">{t('filter.leadsTo')}</legend>
            <div className="flex flex-wrap gap-1">
              {(template?.categories ?? []).map((category) => (
                <Chip
                  key={category.id}
                  color={category.color}
                  pressed={filter.leadsToCategoryIds.includes(category.id)}
                  onToggle={() => {
                    patch({ leadsToCategoryIds: toggled(filter.leadsToCategoryIds, category.id) });
                  }}
                  testId={`filter-leads-to-${category.id}`}
                >
                  {pickLocalizedName(category.name, i18n.language)}
                </Chip>
              ))}
            </div>
          </fieldset>

          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['fromMs', fromText, setFromText, 'filter.from'],
                ['toMs', toText, setToText, 'filter.to'],
              ] as const
            ).map(([which, text, setText, labelKey]) => (
              <label key={which} className="flex flex-col gap-1 text-2xs text-fg-muted">
                {t(labelKey)}
                <Input
                  className="h-8 font-mono"
                  inputMode="numeric"
                  placeholder="45:00"
                  value={text}
                  aria-invalid={timeInvalid(text)}
                  title={timeInvalid(text) ? t('filter.invalidTime') : undefined}
                  onChange={(event) => {
                    setText(event.target.value);
                  }}
                  onBlur={(event) => {
                    commitTime(which, event.target.value);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') commitTime(which, event.currentTarget.value);
                  }}
                  data-testid={`filter-${which}`}
                />
              </label>
            ))}
          </div>
          {filter.fromMs !== null && filter.toMs !== null && filter.fromMs > filter.toMs ? (
            <p role="alert" className="text-2xs text-rating-bad">
              {t('filter.rangeInverted')}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
