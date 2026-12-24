// SPDX-License-Identifier: GPL-3.0-only
// TAG-6 tag links ("Kombis"): leads_to (Ballgewinn → Torschuss) and part_of (Flanke ⊂ Angriff).
// Pure helpers shared by main (validation), renderer (Ctrl+L, filters) and interop later.

export const TAG_LINK_KINDS = ['leads_to', 'part_of'] as const;
export type TagLinkKind = (typeof TAG_LINK_KINDS)[number];

export interface TagLinkLike {
  fromTagId: string;
  toTagId: string;
  kind: TagLinkKind;
}

export interface LinkableTag {
  id: string;
  categoryId: string;
  createdAt: number;
}

/**
 * The tag Ctrl+L links *from*: the one created right before `current` (by creation time, not
 * by match time — during a live match "previous" means "what I tagged just before"). Ties on
 * createdAt fall back to id order (ULIDs sort by creation). null when there is none.
 */
export function previousTagForLink<T extends LinkableTag>(
  tags: readonly T[],
  current: T,
): T | null {
  let best: T | null = null;
  for (const tag of tags) {
    if (tag.id === current.id) continue;
    const before =
      tag.createdAt < current.createdAt ||
      (tag.createdAt === current.createdAt && tag.id < current.id);
    if (!before) continue;
    if (
      best === null ||
      tag.createdAt > best.createdAt ||
      (tag.createdAt === best.createdAt && tag.id > best.id)
    ) {
      best = tag;
    }
  }
  return best;
}

export interface LinkIndex {
  /** Tags that take part in any link (either end, any kind). */
  isLinked: (tagId: string) => boolean;
  /** Category ids of the tags this tag `leads_to` directly. */
  leadsToCategories: (tagId: string) => readonly string[];
}

/** Precomputes link lookups once per tags/links change, so filtering stays O(tags). */
export function buildLinkIndex(
  links: readonly TagLinkLike[],
  tags: readonly Pick<LinkableTag, 'id' | 'categoryId'>[],
): LinkIndex {
  const categoryOf = new Map(tags.map((tag) => [tag.id, tag.categoryId]));
  const linked = new Set<string>();
  const leadsTo = new Map<string, string[]>();
  for (const link of links) {
    linked.add(link.fromTagId);
    linked.add(link.toTagId);
    if (link.kind !== 'leads_to') continue;
    const category = categoryOf.get(link.toTagId);
    if (category === undefined) continue;
    const list = leadsTo.get(link.fromTagId) ?? [];
    if (!list.includes(category)) list.push(category);
    leadsTo.set(link.fromTagId, list);
  }
  return {
    isLinked: (tagId) => linked.has(tagId),
    leadsToCategories: (tagId) => leadsTo.get(tagId) ?? [],
  };
}
