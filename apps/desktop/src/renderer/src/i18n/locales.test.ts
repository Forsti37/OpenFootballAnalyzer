// SPDX-License-Identifier: GPL-3.0-only
// DoD (CONTRIBUTING.md): every user-facing string exists in de and en.
import { describe, expect, it } from 'vitest';
import { LIBRARY_ERROR_KEYS } from '../library/library-errors';
import { PROJECT_ERROR_KEYS } from '../project/project-errors';
import { TEMPLATE_ERROR_KEYS } from '../tag/template-errors';
import de from './locales/de/common.json';
import en from './locales/en/common.json';

function keyPaths(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null) return [prefix];
  return Object.entries(value).flatMap(([key, child]) =>
    keyPaths(child, prefix ? `${prefix}.${key}` : key),
  );
}

describe('locales', () => {
  it('de and en have exactly the same keys', () => {
    expect(keyPaths(de).sort()).toEqual(keyPaths(en).sort());
  });

  it('have no empty strings', () => {
    for (const locale of [de, en]) {
      const empty = keyPaths(locale).filter(
        (path) =>
          path
            .split('.')
            .reduce<unknown>((node, key) => (node as Record<string, unknown>)[key], locale) === '',
      );
      expect(empty).toEqual([]);
    }
  });

  it('covers every project error code', () => {
    const keys = keyPaths(de);
    for (const key of Object.values(PROJECT_ERROR_KEYS)) {
      expect(keys).toContain(key);
    }
  });

  it('covers every library error code', () => {
    const keys = keyPaths(de);
    for (const key of Object.values(LIBRARY_ERROR_KEYS)) {
      expect(keys).toContain(key);
    }
  });

  it('covers every template error code', () => {
    const keys = keyPaths(de);
    for (const key of Object.values(TEMPLATE_ERROR_KEYS)) {
      expect(keys).toContain(key);
    }
  });
});
