// SPDX-License-Identifier: GPL-3.0-only
// TAG-8 tag filters: OR within a group, AND across groups (decided
// 2026-12-19). Pure and framework-free; the renderer supplies name lookups.
import { z } from 'zod';
import { foldDiacritics } from '../player/position';
import { TAG_RATINGS, type TagRating } from './tag';

/** "No rating yet" is filterable too (find unrated tags after a live match). */
export const FILTER_RATINGS = [...TAG_RATINGS, 'none'] as const;
export type FilterRating = (typeof FILTER_RATINGS)[number];

export const TAG_FILTER_VERSION = 1 as const;

const idList = z.array(z.string().min(1)).max(500);

export const tagFilterSchema = z
  .object({
    version: z.literal(TAG_FILTER_VERSION).default(TAG_FILTER_VERSION),
    categoryIds: idList.default([]),
    labelIds: idList.default([]),
    playerIds: idList.default([]),
    ratings: z.array(z.enum(FILTER_RATINGS)).max(FILTER_RATINGS.length).default([]),
    /** Master-timeline ms, both ends inclusive; null = open end. */
    fromMs: z.number().int().nonnegative().nullable().default(null),
    toMs: z.number().int().nonnegative().nullable().default(null),
    /** MATCH_PERIODS ids (`1H`, `2H`, …), known once kick-offs are set (SYNC-6). */
    periods: idList.default([]),
    /** Pitch zone ids — evaluated once tags carry a pitch position (TAG-5). */
    pitchZones: idList.default([]),
    /** true = only tags with links, false = only without, null = either (TAG-6). */
    linked: z.boolean().nullable().default(null),
    /** Tags that lead (direct leads_to link) to a tag of one of these categories (TAG-6). */
    leadsToCategoryIds: idList.default([]),
    text: z.string().max(200).default(''),
    /**
     * Exact selection from a TAG-9 matrix cell (ANDed with the rest). Transient: shown as a
     * removable chip, cleared by "clear", stripped when saving a filter.
     */
    tagIds: z.array(z.string().min(1)).max(10_000).default([]),
  })
  .strict();
export type TagFilter = z.infer<typeof tagFilterSchema>;

export const EMPTY_TAG_FILTER: TagFilter = tagFilterSchema.parse({});

/** The fields of a tag the filter looks at (structural, so core stays free of IPC types). */
export interface FilterableTag {
  id: string;
  categoryId: string;
  startMs: number;
  endMs: number;
  labelIds: readonly string[];
  playerIds: readonly string[];
  rating: TagRating | null;
  pitchPos: { x: number; y: number } | null;
  note: string;
}

/** Lookups the caller provides; missing ones make that criterion match nothing. */
export interface FilterContext {
  categoryName?: (categoryId: string) => string;
  labelName?: (labelId: string) => string;
  /** Name and shirt number, e.g. "7 Max Muster". */
  playerName?: (playerId: string) => string;
  periodOf?: (tag: { startMs: number; endMs: number }) => string | null;
  zoneOf?: (pos: { x: number; y: number }) => string | null;
  isLinked?: (tagId: string) => boolean;
  leadsToCategories?: (tagId: string) => readonly string[];
}

export function isFilterEmpty(filter: TagFilter): boolean {
  return (
    filter.categoryIds.length === 0 &&
    filter.labelIds.length === 0 &&
    filter.playerIds.length === 0 &&
    filter.ratings.length === 0 &&
    filter.fromMs === null &&
    filter.toMs === null &&
    filter.periods.length === 0 &&
    filter.pitchZones.length === 0 &&
    filter.linked === null &&
    filter.leadsToCategoryIds.length === 0 &&
    filter.text.trim() === '' &&
    filter.tagIds.length === 0
  );
}

/** Case- and accent-insensitive form used by the text search ("Flanke" finds "flanke"). */
export function foldSearchText(value: string): string {
  return foldDiacritics(value).toLowerCase().trim();
}

const anyOf = (wanted: readonly string[], present: readonly string[]): boolean =>
  wanted.length === 0 || present.some((id) => wanted.includes(id));

export function matchesFilter(
  tag: FilterableTag,
  filter: TagFilter,
  context: FilterContext = {},
): boolean {
  if (filter.tagIds.length > 0 && !filter.tagIds.includes(tag.id)) return false;
  if (filter.categoryIds.length > 0 && !filter.categoryIds.includes(tag.categoryId)) return false;
  if (!anyOf(filter.labelIds, tag.labelIds)) return false;
  if (!anyOf(filter.playerIds, tag.playerIds)) return false;
  if (filter.ratings.length > 0 && !filter.ratings.includes(tag.rating ?? 'none')) return false;
  // Time range: the tag overlaps the range (a 10 s cross starting at 44:58 is "in" 45:00–).
  if (filter.fromMs !== null && tag.endMs < filter.fromMs) return false;
  if (filter.toMs !== null && tag.startMs > filter.toMs) return false;
  if (filter.periods.length > 0) {
    const period = context.periodOf?.(tag) ?? null;
    if (period === null || !filter.periods.includes(period)) return false;
  }
  if (filter.pitchZones.length > 0) {
    const zone = tag.pitchPos ? (context.zoneOf?.(tag.pitchPos) ?? null) : null;
    if (zone === null || !filter.pitchZones.includes(zone)) return false;
  }
  if (filter.linked !== null && (context.isLinked?.(tag.id) ?? false) !== filter.linked) {
    return false;
  }
  if (
    filter.leadsToCategoryIds.length > 0 &&
    !anyOf(filter.leadsToCategoryIds, context.leadsToCategories?.(tag.id) ?? [])
  ) {
    return false;
  }
  const query = foldSearchText(filter.text);
  if (query !== '') {
    const haystack = foldSearchText(
      [
        tag.note,
        context.categoryName?.(tag.categoryId) ?? '',
        ...tag.labelIds.map((id) => context.labelName?.(id) ?? ''),
        ...tag.playerIds.map((id) => context.playerName?.(id) ?? ''),
      ].join(' '),
    );
    // Every word must appear somewhere ("flanke 7" = crosses involving #7).
    if (!query.split(/\s+/).every((word) => haystack.includes(word))) return false;
  }
  return true;
}

/** Parses stored filter JSON; anything invalid becomes the empty filter (never throws). */
export function parseStoredFilter(raw: string): TagFilter {
  try {
    const parsed = tagFilterSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : EMPTY_TAG_FILTER;
  } catch {
    return EMPTY_TAG_FILTER;
  }
}

/**
 * The saved filter that "save as <name>" would overwrite: names match ignoring case and
 * surrounding spaces (but not diacritics — "Abschluss" and "Abschlüss" stay distinct), so
 * the list never holds two filters a user can't tell apart.
 */
export function findFilterByName<T extends { name: string }>(
  saved: readonly T[],
  name: string,
): T | undefined {
  const wanted = name.trim().toLocaleLowerCase();
  if (wanted === '') return undefined;
  return saved.find((item) => item.name.trim().toLocaleLowerCase() === wanted);
}
