// SPDX-License-Identifier: GPL-3.0-only
// Human labels for TAG-9 matrix keys (categories, labels, players, ratings, "none").
import {
  MATRIX_NONE,
  pickLocalizedName,
  type MatrixColumnAxis,
  type MatrixRowAxis,
} from '@ofa/core';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useTaggingSession } from '../tag/tagging-context';

type Axis = MatrixRowAxis | MatrixColumnAxis;

export interface AxisLabels {
  axis: (axis: Axis) => string;
  key: (axis: Axis, key: string) => string;
  /** Category colour for the 3 px bar, when the key is a category. */
  color: (axis: Axis, key: string) => string | undefined;
}

const AXIS_LABEL = {
  players: 'stats.axisPlayers',
  categories: 'stats.axisCategories',
  labels: 'stats.axisLabels',
  rating: 'stats.axisRating',
} as const satisfies Record<Axis, string>;

const NONE_LABEL = {
  players: 'stats.nonePlayer',
  categories: 'stats.noneCategory',
  labels: 'stats.noneLabel',
  rating: 'stats.noneRating',
} as const satisfies Record<Axis, string>;

const RATING_LABEL: Record<string, 'rating.good' | 'rating.neutral' | 'rating.bad'> = {
  good: 'rating.good',
  neutral: 'rating.neutral',
  bad: 'rating.bad',
};

export function useAxisLabels(): AxisLabels {
  const { t, i18n } = useTranslation();
  const { template, squad } = useTaggingSession();
  return useMemo(() => {
    const categories = new Map(template?.categories.map((c) => [c.id, c]) ?? []);
    const labels = new Map(
      template?.labelGroups.flatMap((g) => g.labels.map((l) => [l.id, l] as const)) ?? [],
    );
    const players = new Map(squad.map((p) => [p.id, p]));
    return {
      axis: (axis) => t(AXIS_LABEL[axis]),
      key: (axis, key) => {
        if (key === MATRIX_NONE) return t(NONE_LABEL[axis]);
        if (axis === 'categories') {
          const category = categories.get(key);
          return category ? pickLocalizedName(category.name, i18n.language) : key;
        }
        if (axis === 'labels') {
          const label = labels.get(key);
          return label ? pickLocalizedName(label.name, i18n.language) : key;
        }
        if (axis === 'players') {
          const player = players.get(key);
          return player ? `#${String(player.number)} ${player.lastName}` : key;
        }
        const rating = RATING_LABEL[key];
        return rating ? t(rating) : key;
      },
      color: (axis, key) => (axis === 'categories' ? categories.get(key)?.color : undefined),
    };
  }, [i18n.language, squad, t, template]);
}
