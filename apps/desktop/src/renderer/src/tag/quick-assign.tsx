// SPDX-License-Identifier: GPL-3.0-only
// TAG-3 quick-assign chrome (does not pause video). Esc closes; Space commits digits.
import { pickLocalizedName } from '@ofa/core';
import { Kbd } from '@ofa/ui';
import { useTranslation } from 'react-i18next';
import { RatingMark } from '../rating-mark';
import { useTaggingSession } from './tagging-context';

export function QuickAssignBar(): React.JSX.Element | null {
  const { t, i18n } = useTranslation();
  const { assign, digitBuffer, tags, squad } = useTaggingSession();
  if (!assign) return null;

  const tag = tags.find((item) => item.id === assign.tagId);
  const categoryName = pickLocalizedName(assign.category.name, i18n.language);
  const players =
    tag?.playerIds
      .map((id) => squad.find((player) => player.id === id))
      .filter((player): player is NonNullable<typeof player> => player !== undefined) ?? [];

  return (
    <div
      className="absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-3 rounded-sm border border-border bg-surface-2 px-3 py-2 text-sm shadow-overlay"
      role="status"
      data-testid="quick-assign"
      aria-live="polite"
    >
      <span className="font-medium">{categoryName}</span>
      {assign.category.askPlayer ? (
        <span className="font-mono text-fg-muted">
          {digitBuffer !== '' ? digitBuffer : t('tag.assign.digits')}
        </span>
      ) : null}
      {players.length > 0 ? (
        <span className="font-mono">
          {players.map((player) => `#${String(player.number)}`).join(' ')}
        </span>
      ) : null}
      {tag?.rating ? <RatingMark rating={tag.rating} /> : null}
      <span className="flex items-center gap-1 text-2xs text-fg-muted">
        <Kbd>Esc</Kbd>
        <span>{t('tag.assign.esc')}</span>
      </span>
    </div>
  );
}
