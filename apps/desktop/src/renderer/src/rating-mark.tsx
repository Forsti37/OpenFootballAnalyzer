// SPDX-License-Identifier: GPL-3.0-only
// Ratings are always color + shape for color-blind users (DESIGN.md §2): good ▲, neutral ●, bad ▼.
// Used by TAG-4 toast/inspector; stay color + shape (DESIGN.md §2).
import { useTranslation } from 'react-i18next';

export type Rating = 'good' | 'neutral' | 'bad';

const RATING_STYLE: Record<Rating, { shape: string; className: string }> = {
  good: { shape: '▲', className: 'text-rating-good' },
  neutral: { shape: '●', className: 'text-rating-neutral' },
  bad: { shape: '▼', className: 'text-rating-bad' },
};

export function RatingMark({ rating }: { rating: Rating }): React.JSX.Element {
  const { t } = useTranslation();
  const style = RATING_STYLE[rating];
  return (
    <span className={style.className} role="img" aria-label={t(`rating.${rating}`)}>
      {style.shape}
    </span>
  );
}
