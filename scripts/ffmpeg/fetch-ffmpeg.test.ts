// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { formatFetchError } from './fetch-ffmpeg.ts';

describe('formatFetchError', () => {
  it('includes nested cause messages (Node fetch failed)', () => {
    const cause = new TypeError('fetch failed');
    const err = new Error('Network error fetching https://example.test', { cause });
    expect(formatFetchError(err)).toBe(
      'Network error fetching https://example.test (fetch failed)',
    );
  });

  it('falls back to String for non-Errors', () => {
    expect(formatFetchError('boom')).toBe('boom');
  });
});
