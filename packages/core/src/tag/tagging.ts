// SPDX-License-Identifier: GPL-3.0-only
// Pure TAG-2/3/4 helpers: bounds, labels, player numbers, quick-assign input.
import type { Category, Label, LabelGroup, TagTemplate } from './schema';
import type { TagRating } from './tag';

/** SPEC TAG-3 default assign window. */
export const DEFAULT_QUICK_ASSIGN_MS = 2500;
export const MIN_QUICK_ASSIGN_MS = 500;
export const MAX_QUICK_ASSIGN_MS = 15_000;

/** Shirt numbers accepted by quick-assign (squad numbers are 0–99). */
export const MAX_PLAYER_NUMBER = 99;

export interface SquadPlayer {
  readonly id: string;
  readonly number: number;
  readonly positions: readonly string[];
}

/** Fixed-mode clip around the playhead, clamped to the media range. */
export function fixedTagBounds(
  playheadMs: number,
  leadMs: number,
  lagMs: number,
  durationMs?: number,
): { startMs: number; endMs: number } {
  const t = Math.max(0, Math.round(playheadMs));
  let startMs = Math.max(0, t - Math.max(0, leadMs));
  let endMs = t + Math.max(0, lagMs);
  if (durationMs !== undefined && Number.isFinite(durationMs) && durationMs >= 0) {
    const duration = Math.round(durationMs);
    endMs = Math.min(endMs, duration);
    startMs = Math.min(startMs, endMs);
  }
  return { startMs, endMs };
}

/** Start/stop open bounds: both ends sit on the press time until close. */
export function startStopOpenBounds(playheadMs: number): { startMs: number; endMs: number } {
  const t = Math.max(0, Math.round(playheadMs));
  return { startMs: t, endMs: t };
}

export function findCategoryByHotkey(template: TagTemplate, hotkey: string): Category | undefined {
  const key = hotkey.toUpperCase();
  return template.categories.find((category) => category.hotkey?.toUpperCase() === key);
}

export function findLabelByHotkey(template: TagTemplate, hotkey: string): Label | undefined {
  const key = hotkey.toUpperCase();
  for (const group of template.labelGroups) {
    for (const label of group.labels) {
      if (label.hotkey?.toUpperCase() === key) return label;
    }
  }
  return undefined;
}

export function labelGroupOf(template: TagTemplate, labelId: string): LabelGroup | undefined {
  return template.labelGroups.find((group) => group.labels.some((label) => label.id === labelId));
}

/**
 * Apply a label to a tag. Exclusive groups drop sibling labels first.
 * Pressing the same label again removes it (toggle).
 */
export function applyLabel(
  template: TagTemplate,
  currentIds: readonly string[],
  labelId: string,
): string[] {
  const group = labelGroupOf(template, labelId);
  if (!group) return [...currentIds];
  if (currentIds.includes(labelId)) {
    return currentIds.filter((id) => id !== labelId);
  }
  const withoutGroup = group.exclusive
    ? currentIds.filter((id) => !group.labels.some((label) => label.id === id))
    : [...currentIds];
  return [...withoutGroup, labelId];
}

export function findPlayersByNumber(squad: readonly SquadPlayer[], number: number): SquadPlayer[] {
  return squad.filter((player) => player.number === number);
}

/** First matching squad player for a shirt number, if any. */
export function resolvePlayerId(squad: readonly SquadPlayer[], number: number): string | null {
  return findPlayersByNumber(squad, number)[0]?.id ?? null;
}

export function appendPlayerId(currentIds: readonly string[], playerId: string): string[] {
  if (currentIds.includes(playerId)) return [...currentIds];
  return [...currentIds, playerId];
}

export function togglePlayerId(currentIds: readonly string[], playerId: string): string[] {
  if (currentIds.includes(playerId)) return currentIds.filter((id) => id !== playerId);
  return [...currentIds, playerId];
}

/** Parse a digit buffer (`7`, `10`) into a shirt number, or null if incomplete/invalid. */
export function parsePlayerNumberBuffer(buffer: string): number | null {
  if (!/^\d{1,2}$/.test(buffer)) return null;
  const value = Number.parseInt(buffer, 10);
  if (!Number.isInteger(value) || value < 0 || value > MAX_PLAYER_NUMBER) return null;
  return value;
}

/**
 * Digit label hotkeys fire only when the category does not ask for a player,
 * so TAG-3 player numbers keep the digits.
 */
export function digitKeyAssignsPlayer(category: Category): boolean {
  return category.askPlayer;
}

export function isDigitHotkey(hotkey: string): boolean {
  return /^[0-9]$/.test(hotkey);
}

export function clampQuickAssignMs(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_QUICK_ASSIGN_MS;
  return Math.min(MAX_QUICK_ASSIGN_MS, Math.max(MIN_QUICK_ASSIGN_MS, Math.round(value)));
}

export function ratingFromAction(
  actionId: 'tagging.rateGood' | 'tagging.rateNeutral' | 'tagging.rateBad',
): TagRating {
  if (actionId === 'tagging.rateGood') return 'good';
  if (actionId === 'tagging.rateNeutral') return 'neutral';
  return 'bad';
}

/** Last tag = newest createdAt, then id (ULID) as a stable tie-break. */
export function lastTagByCreatedAt<T extends { id: string; createdAt: number }>(
  tags: readonly T[],
): T | null {
  if (tags.length === 0) return null;
  return (
    [...tags].sort((a, b) => {
      if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    })[tags.length - 1] ?? null
  );
}
