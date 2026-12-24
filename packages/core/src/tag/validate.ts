// SPDX-License-Identifier: GPL-3.0-only
// Pure TagTemplate validation: shape (zod), referential integrity, hotkey conflicts.
import { KEYMAP_ACTIONS, type KeymapScope } from '../keymap/actions';
import { normalizeBinding } from '../keymap/binding';
import { categoryHotkeySchema, tagTemplateSchema, type Category, type TagTemplate } from './schema';

export type TemplateIssueCode =
  | 'invalid_shape'
  | 'duplicate_category_id'
  | 'duplicate_label_id'
  | 'duplicate_label_group_id'
  | 'duplicate_category_hotkey'
  | 'duplicate_label_hotkey'
  | 'unknown_default_label'
  | 'hotkey_conflicts_keymap'
  | 'digit_category_hotkey'
  | 'startstop_nonzero_lead_lag';

export interface TemplateIssue {
  readonly code: TemplateIssueCode;
  readonly path: string;
  readonly message: string;
}

export interface TemplateValidationResult {
  readonly ok: boolean;
  readonly template: TagTemplate | null;
  readonly issues: readonly TemplateIssue[];
}

/**
 * Single-key defaults from KEY-3 that must not be used as category hotkeys
 * (C/S/M/K/J/L and other bare transport keys).
 * The align view is a dialog: category keys are off there, so its letters stay free. Reserving
 * one would make templates that already use it invalid.
 */
export function reservedCategoryHotkeys(
  actions: readonly { scope: KeymapScope; defaults: readonly string[] }[] = KEYMAP_ACTIONS,
): ReadonlySet<string> {
  const reserved = new Set<string>();
  for (const action of actions) {
    if (action.scope === 'align') continue;
    for (const raw of action.defaults) {
      const canonical = normalizeBinding(raw);
      if (canonical === null) continue;
      // Only bare letter/named keys without modifiers conflict with category presses.
      const parts = canonical.split('+');
      if (parts.length !== 1) continue;
      const key = parts[0];
      if (key === undefined) continue;
      if (/^[A-Za-z]$/.test(key)) reserved.add(key.toUpperCase());
    }
  }
  return reserved;
}

/** Letters a category may use, A–Z without keymap defaults, in alphabetical order. */
export function categoryHotkeyPool(): string[] {
  const reserved = reservedCategoryHotkeys();
  return Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i)).filter(
    (letter) => !reserved.has(letter),
  );
}

/**
 * First pool letter no category uses yet, preferring `preferred` (e.g. the name's initial);
 * null when all letters are taken, so the category simply gets no hotkey.
 */
export function freeCategoryHotkey(
  categories: readonly { hotkey: string | null }[],
  preferred?: string,
): string | null {
  const used = new Set(categories.map((c) => c.hotkey?.toUpperCase()));
  const pool = categoryHotkeyPool().filter((letter) => !used.has(letter));
  const wish = preferred?.charAt(0).toUpperCase();
  if (wish !== undefined && pool.includes(wish)) return wish;
  return pool[0] ?? null;
}

function issue(code: TemplateIssueCode, path: string, message: string): TemplateIssue {
  return { code, path, message };
}

function collectLabelIds(template: TagTemplate): Map<string, string> {
  const ids = new Map<string, string>();
  for (const group of template.labelGroups) {
    for (const label of group.labels) {
      ids.set(label.id, group.id);
    }
  }
  return ids;
}

function normaliseCategory(category: Category): Category {
  return {
    ...category,
    hotkey: category.hotkey == null ? null : category.hotkey.toUpperCase(),
    defaultLabels: [...category.defaultLabels],
  };
}

/** Uppercase category (and label) hotkeys; keep ids and bilingual names intact. */
export function normaliseTemplate(template: TagTemplate): TagTemplate {
  return {
    ...template,
    categories: template.categories.map(normaliseCategory),
    labelGroups: template.labelGroups.map((group) => ({
      ...group,
      labels: group.labels.map((label) => ({
        ...label,
        hotkey: label.hotkey == null ? null : label.hotkey.toUpperCase(),
      })),
    })),
  };
}

/**
 * Parse unknown JSON into a TagTemplate and check business rules.
 * Returns a normalised template when ok.
 */
export function validateTemplate(input: unknown): TemplateValidationResult {
  const parsed = tagTemplateSchema.safeParse(input);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return {
      ok: false,
      template: null,
      issues: [
        issue(
          'invalid_shape',
          first?.path.join('.') ?? '',
          first?.message ?? 'invalid tag template',
        ),
      ],
    };
  }

  const template = normaliseTemplate(parsed.data);
  const issues: TemplateIssue[] = [];
  const reserved = reservedCategoryHotkeys();
  const categoryIds = new Set<string>();
  const categoryHotkeys = new Map<string, string>();
  const labelGroupIds = new Set<string>();
  const labelIds = new Set<string>();
  const labelHotkeys = new Map<string, string>();
  const knownLabels = collectLabelIds(template);

  for (const [index, group] of template.labelGroups.entries()) {
    if (labelGroupIds.has(group.id)) {
      issues.push(
        issue(
          'duplicate_label_group_id',
          `labelGroups[${String(index)}]`,
          `duplicate id ${group.id}`,
        ),
      );
    }
    labelGroupIds.add(group.id);

    for (const [labelIndex, label] of group.labels.entries()) {
      if (labelIds.has(label.id)) {
        issues.push(
          issue(
            'duplicate_label_id',
            `labelGroups[${String(index)}].labels[${String(labelIndex)}]`,
            `duplicate id ${label.id}`,
          ),
        );
      }
      labelIds.add(label.id);

      if (label.hotkey) {
        const key = label.hotkey.toUpperCase();
        const previous = labelHotkeys.get(key);
        if (previous !== undefined) {
          issues.push(
            issue(
              'duplicate_label_hotkey',
              `labelGroups[${String(index)}].labels[${String(labelIndex)}].hotkey`,
              `hotkey ${key} already used by ${previous}`,
            ),
          );
        } else {
          labelHotkeys.set(key, label.id);
        }
      }
    }
  }

  for (const [index, category] of template.categories.entries()) {
    const path = `categories[${String(index)}]`;
    if (categoryIds.has(category.id)) {
      issues.push(issue('duplicate_category_id', path, `duplicate id ${category.id}`));
    }
    categoryIds.add(category.id);

    if (category.hotkey != null) {
      const hotkeyParse = categoryHotkeySchema.safeParse(category.hotkey);
      if (!hotkeyParse.success) {
        issues.push(
          issue('digit_category_hotkey', `${path}.hotkey`, 'category hotkey must be a letter'),
        );
      }

      const hotkey = category.hotkey.toUpperCase();
      if (/^[0-9]$/.test(hotkey)) {
        issues.push(
          issue(
            'digit_category_hotkey',
            `${path}.hotkey`,
            'digits are reserved for player quick-assign',
          ),
        );
      }

      const previousCategory = categoryHotkeys.get(hotkey);
      if (previousCategory !== undefined) {
        issues.push(
          issue(
            'duplicate_category_hotkey',
            `${path}.hotkey`,
            `hotkey ${hotkey} already used by ${previousCategory}`,
          ),
        );
      } else {
        categoryHotkeys.set(hotkey, category.id);
      }

      if (reserved.has(hotkey)) {
        issues.push(
          issue(
            'hotkey_conflicts_keymap',
            `${path}.hotkey`,
            `hotkey ${hotkey} conflicts with a default keymap binding`,
          ),
        );
      }
    }

    if (category.mode === 'startstop' && (category.leadMs !== 0 || category.lagMs !== 0)) {
      issues.push(
        issue(
          'startstop_nonzero_lead_lag',
          path,
          'startstop categories must use leadMs=0 and lagMs=0',
        ),
      );
    }

    for (const [labelIndex, labelId] of category.defaultLabels.entries()) {
      if (!knownLabels.has(labelId)) {
        issues.push(
          issue(
            'unknown_default_label',
            `${path}.defaultLabels[${String(labelIndex)}]`,
            `unknown label id ${labelId}`,
          ),
        );
      }
    }
  }

  return {
    ok: issues.length === 0,
    template: issues.length === 0 ? template : null,
    issues,
  };
}

/** True when a binding is a bare letter that would collide with a category hotkey press. */
export function bindingConflictsWithCategoryHotkey(
  binding: string,
  categoryHotkey: string,
): boolean {
  const canonical = normalizeBinding(binding);
  if (canonical === null) return false;
  const parts = canonical.split('+');
  if (parts.length !== 1) return false;
  const key = parts[0];
  if (key === undefined || !/^[A-Za-z]$/.test(key)) return false;
  return key.toUpperCase() === categoryHotkey.toUpperCase();
}
