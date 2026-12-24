// SPDX-License-Identifier: GPL-3.0-only
import type { TagTemplate } from './schema';

export interface HotkeyOverlap {
  /** Upper-case letter shared by a category and a label. */
  key: string;
  categoryId: string;
  labelId: string;
}

/**
 * Letters used as category hotkey and as label hotkey. Inside the quick-assign window the
 * label wins, so the category cannot be re-triggered by that letter right after tagging.
 */
export function findHotkeyOverlaps(template: TagTemplate): HotkeyOverlap[] {
  const overlaps: HotkeyOverlap[] = [];
  for (const category of template.categories) {
    if (category.hotkey == null) continue;
    const key = category.hotkey.toUpperCase();
    for (const group of template.labelGroups) {
      for (const label of group.labels) {
        if (label.hotkey?.toUpperCase() === key) {
          overlaps.push({ key, categoryId: category.id, labelId: label.id });
        }
      }
    }
  }
  return overlaps;
}
