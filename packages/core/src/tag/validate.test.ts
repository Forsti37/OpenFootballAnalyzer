// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { STARTER_TEMPLATES } from './starters';
import {
  categoryHotkeyPool,
  freeCategoryHotkey,
  reservedCategoryHotkeys,
  validateTemplate,
} from './validate';
import type { TagTemplate } from './schema';

function cloneStarter(index = 0): TagTemplate {
  const starter = STARTER_TEMPLATES[index];
  if (!starter) throw new Error('missing starter');
  return JSON.parse(JSON.stringify(starter)) as TagTemplate;
}

describe('STARTER_TEMPLATES', () => {
  it('ships exactly three approved starters with stable ids', () => {
    expect(STARTER_TEMPLATES.map((t) => t.id)).toEqual([
      'starter-spielanalyse',
      'starter-standards',
      'starter-torwart',
    ]);
  });

  it('validates every starter without issues', () => {
    for (const starter of STARTER_TEMPLATES) {
      const result = validateTemplate(starter);
      expect(result.ok, JSON.stringify(result.issues)).toBe(true);
      expect(result.template?.name.de).toBeTruthy();
      expect(result.template?.name.en).toBeTruthy();
    }
  });

  it('uses letter category hotkeys that avoid reserved keymap defaults', () => {
    const reserved = reservedCategoryHotkeys();
    for (const starter of STARTER_TEMPLATES) {
      for (const category of starter.categories) {
        expect(category.hotkey).toMatch(/^[A-Z]$/);
        expect(reserved.has(category.hotkey ?? '')).toBe(false);
      }
    }
  });
});

describe('validateTemplate', () => {
  it('rejects duplicate category hotkeys', () => {
    const template = cloneStarter();
    const second = template.categories[1];
    const first = template.categories[0];
    if (!first || !second) throw new Error('expected categories');
    second.hotkey = first.hotkey;
    const result = validateTemplate(template);
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.code === 'duplicate_category_hotkey')).toBe(true);
  });

  it('accepts categories without a hotkey and skips hotkey checks for them', () => {
    const template = cloneStarter();
    const [first, second] = template.categories;
    if (!first || !second) throw new Error('expected categories');
    first.hotkey = null;
    second.hotkey = null;
    const result = validateTemplate(template);
    expect(result.ok).toBe(true);
    expect(result.template?.categories[0]?.hotkey).toBeNull();
  });

  it('rejects category hotkeys that conflict with keymap defaults', () => {
    const template = cloneStarter();
    const first = template.categories[0];
    if (!first) throw new Error('expected category');
    first.hotkey = 'K';
    const result = validateTemplate(template);
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.code === 'hotkey_conflicts_keymap')).toBe(true);
  });

  it('rejects unknown defaultLabels', () => {
    const template = cloneStarter();
    const first = template.categories[0];
    if (!first) throw new Error('expected category');
    first.defaultLabels = ['does-not-exist'];
    const result = validateTemplate(template);
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.code === 'unknown_default_label')).toBe(true);
  });

  it('rejects startstop with non-zero lead/lag', () => {
    const template = cloneStarter();
    const pressing = template.categories.find((c) => c.mode === 'startstop');
    if (!pressing) throw new Error('expected startstop category');
    pressing.leadMs = 1000;
    const result = validateTemplate(template);
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.code === 'startstop_nonzero_lead_lag')).toBe(true);
  });

  it('normalises lowercase category hotkeys', () => {
    const template = cloneStarter();
    const first = template.categories[0];
    if (!first) throw new Error('expected category');
    first.hotkey = 'q';
    const result = validateTemplate(template);
    expect(result.ok).toBe(true);
    expect(result.template?.categories[0]?.hotkey).toBe('Q');
  });
});

describe('freeCategoryHotkey', () => {
  it('prefers the wished letter, else the first free pool letter, else null', () => {
    const pool = categoryHotkeyPool();
    const [a, b] = pool;
    expect(freeCategoryHotkey([], b)).toBe(b);
    expect(freeCategoryHotkey([{ hotkey: a ?? null }])).toBe(b);
    expect(freeCategoryHotkey([{ hotkey: null }])).toBe(a);
    expect(freeCategoryHotkey(pool.map((hotkey) => ({ hotkey })))).toBeNull();
  });

  it('keeps letters of the align view free for categories', () => {
    expect(reservedCategoryHotkeys().has('G')).toBe(false);
    expect(categoryHotkeyPool()).toContain('G');
    expect(reservedCategoryHotkeys().has('K')).toBe(true);
  });

  it('never offers a keymap-reserved letter', () => {
    const reserved = reservedCategoryHotkeys();
    for (const letter of categoryHotkeyPool()) expect(reserved.has(letter)).toBe(false);
  });
});
