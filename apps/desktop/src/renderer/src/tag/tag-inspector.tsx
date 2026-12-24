// SPDX-License-Identifier: GPL-3.0-only
// TAG-3/4/5/6 inspector: players, labels, rating, pitch position, links and note of the
// selected (or last) tag.
import {
  applyLabel,
  formatTimecode,
  lastTagByCreatedAt,
  pickLocalizedName,
  togglePlayerId,
} from '@ofa/core';
import type { TagRatingDto } from '@ofa/ipc';
import { Button, Input, Panel } from '@ofa/ui';
import { useTranslation } from 'react-i18next';
import { RatingMark } from '../rating-mark';
import { MiniPitch } from './mini-pitch';
import { TagLinksSection } from './tag-links-section';
import { useTaggingSession } from './tagging-context';

const RATINGS: TagRatingDto[] = ['good', 'neutral', 'bad'];

export function TagInspector(): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const { template, selected, tags, squad, readOnly, selectTag, updateTag } = useTaggingSession();
  const tag = selected ?? lastTagByCreatedAt(tags);
  const category = template?.categories.find((item) => item.id === tag?.categoryId);

  if (!tag || !category || !template) {
    return (
      <Panel
        title={t('layout.inspector')}
        className="h-full rounded-none border-0 border-l border-t"
      >
        <div className="p-3 text-sm text-fg-muted">{t('layout.inspectorHint')}</div>
      </Panel>
    );
  }

  const language = i18n.language;
  const categoryName = pickLocalizedName(category.name, language);

  return (
    <Panel title={t('layout.inspector')} className="h-full rounded-none border-0 border-l border-t">
      <div
        className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto p-3 text-sm"
        data-testid="tag-inspector"
      >
        <div>
          <p className="font-mono text-fg-muted">
            {formatTimecode(tag.startMs)} – {formatTimecode(tag.endMs)}
            {tag.open ? ` · ${t('tag.open')}` : ''}
          </p>
          <p
            className="mt-1 border-l-(length:--bar-width) pl-2"
            style={{ borderLeftColor: category.color }}
          >
            {categoryName}
          </p>
        </div>

        <div className="flex flex-col gap-1">
          <span className="text-2xs text-fg-muted">{t('tag.inspector.rating')}</span>
          <div className="flex gap-1">
            {RATINGS.map((rating) => (
              <Button
                key={rating}
                type="button"
                size="icon"
                variant={tag.rating === rating ? 'primary' : 'secondary'}
                disabled={readOnly}
                aria-label={t(`rating.${rating}`)}
                aria-pressed={tag.rating === rating}
                onClick={() => {
                  void updateTag({
                    id: tag.id,
                    rating: tag.rating === rating ? null : rating,
                  });
                  selectTag(tag.id);
                }}
              >
                <RatingMark rating={rating} />
              </Button>
            ))}
          </div>
        </div>

        {squad.length > 0 ? (
          <div className="flex flex-col gap-1">
            <span className="text-2xs text-fg-muted">{t('tag.inspector.players')}</span>
            <div className="flex flex-wrap gap-1">
              {squad.map((player) => {
                const active = tag.playerIds.includes(player.id);
                return (
                  <Button
                    key={player.id}
                    type="button"
                    size="md"
                    variant={active ? 'primary' : 'secondary'}
                    disabled={readOnly}
                    aria-pressed={active}
                    className="h-8 px-2 font-mono"
                    onClick={() => {
                      void updateTag({
                        id: tag.id,
                        playerIds: togglePlayerId(tag.playerIds, player.id),
                      });
                      selectTag(tag.id);
                    }}
                  >
                    #{player.number}
                  </Button>
                );
              })}
            </div>
          </div>
        ) : null}

        {template.labelGroups.length > 0 ? (
          <div className="flex flex-col gap-2">
            <span className="text-2xs text-fg-muted">{t('tag.inspector.labels')}</span>
            {template.labelGroups.map((group) => (
              <div key={group.id} className="flex flex-col gap-1">
                <span className="text-2xs text-fg-faint">
                  {pickLocalizedName(group.name, language)}
                </span>
                <div className="flex flex-wrap gap-1">
                  {group.labels.map((label) => {
                    const active = tag.labelIds.includes(label.id);
                    return (
                      <Button
                        key={label.id}
                        type="button"
                        size="md"
                        variant={active ? 'primary' : 'secondary'}
                        disabled={readOnly}
                        aria-pressed={active}
                        className="h-8 px-2"
                        onClick={() => {
                          void updateTag({
                            id: tag.id,
                            labelIds: applyLabel(template, tag.labelIds, label.id),
                          });
                          selectTag(tag.id);
                        }}
                      >
                        {pickLocalizedName(label.name, language)}
                      </Button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        ) : null}

        <MiniPitch
          value={tag.pitchPos}
          readOnly={readOnly}
          onChange={(pitchPos) => {
            void updateTag({ id: tag.id, pitchPos });
          }}
        />

        <TagLinksSection tag={tag} template={template} />

        <div className="flex flex-col gap-1">
          <label htmlFor="tag-note" className="text-2xs text-fg-muted">
            {t('tag.inspector.note')}
          </label>
          <Input
            id="tag-note"
            key={tag.id}
            defaultValue={tag.note}
            disabled={readOnly}
            onBlur={(event) => {
              const next = event.target.value;
              if (next !== tag.note) void updateTag({ id: tag.id, note: next });
            }}
          />
        </div>
      </div>
    </Panel>
  );
}
