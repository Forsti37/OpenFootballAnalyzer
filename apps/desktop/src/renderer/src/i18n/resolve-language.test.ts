// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { resolveLanguage } from './resolve-language';

describe('resolveLanguage', () => {
  it('uses the explicit setting', () => {
    expect(resolveLanguage('en', 'de-AT')).toBe('en');
    expect(resolveLanguage('de', 'en-US')).toBe('de');
  });

  it('follows the OS language when no setting is stored', () => {
    expect(resolveLanguage(null, 'de-AT')).toBe('de');
    expect(resolveLanguage(null, 'de')).toBe('de');
    expect(resolveLanguage(null, 'en-GB')).toBe('en');
  });

  it('falls back to English for unsupported OS languages', () => {
    expect(resolveLanguage(null, 'fr-FR')).toBe('en');
    expect(resolveLanguage(null, '')).toBe('en');
  });
});
