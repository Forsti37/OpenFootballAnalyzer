// SPDX-License-Identifier: GPL-3.0-only
// Lookups for TAG-8 filters (names for text search, TAG-5 zones, TAG-6 links, SYNC-6 periods). Category and
// label names match in German and English, so "Flanke" and "Cross" both work regardless of the UI language.
import {
  buildLinkIndex,
  zoneOf,
  type FilterContext,
  type MatchClock,
  type TagTemplate,
} from '@ofa/core';
import type { PlayerSnapshot, TagDto, TagLinkDto } from '@ofa/ipc';

export function buildFilterContext(
  template: TagTemplate | null,
  squad: readonly PlayerSnapshot[],
  tags: readonly TagDto[] = [],
  links: readonly TagLinkDto[] = [],
  clock?: Pick<MatchClock, 'periodAt' | 'momentOf'>,
): FilterContext {
  const linkIndex = buildLinkIndex(links, tags);
  const categories = new Map(
    (template?.categories ?? []).map((category) => [
      category.id,
      `${category.name.de} ${category.name.en}`,
    ]),
  );
  const labels = new Map(
    (template?.labelGroups ?? []).flatMap((group) =>
      group.labels.map((label) => [label.id, `${label.name.de} ${label.name.en}`] as const),
    ),
  );
  const players = new Map(
    squad.map((player) => [player.id, `${player.number} ${player.firstName} ${player.lastName}`]),
  );
  return {
    categoryName: (id) => categories.get(id) ?? '',
    labelName: (id) => labels.get(id) ?? '',
    playerName: (id) => players.get(id) ?? '',
    zoneOf,
    ...(clock ? { periodOf: (tag) => clock.periodAt(clock.momentOf(tag)) } : {}),
    isLinked: linkIndex.isLinked,
    leadsToCategories: linkIndex.leadsToCategories,
  };
}
