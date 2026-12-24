// SPDX-License-Identifier: GPL-3.0-only
import { DrizzleQueryError } from 'drizzle-orm/errors';
import { describe, expect, it } from 'vitest';
import { describeValue } from './describe-error';

describe('describeValue', () => {
  it('shows name, code, message, stack and causes', () => {
    const cause = Object.assign(new Error('disk full'), { code: 'ENOSPC' });
    const text = describeValue(new TypeError('saving failed', { cause }));
    expect(text).toMatch(/^TypeError: saving failed\n\s+at /);
    expect(text).toContain('caused by Error [ENOSPC]: disk full');
  });

  it('never shows the values of a failed query', () => {
    const error = new DrizzleQueryError(
      'insert into "players" values (?, ?)',
      ['Max', 'at home\n    at Muster'],
      new Error('UNIQUE constraint failed'),
    );
    const text = describeValue(error);
    expect(text).toContain('insert into "players"');
    expect(text).toContain('UNIQUE constraint failed');
    expect(text).not.toMatch(/Max|Muster/);
  });

  it('cuts endless texts and survives circular causes', () => {
    expect(describeValue('a'.repeat(9000)).length).toBeLessThan(2100);
    expect(describeValue(`${'a '.repeat(995)}max.muster@club.example`)).not.toContain('max');
    const loop = new Error('loop');
    loop.cause = loop;
    expect(describeValue(loop)).toContain('loop');
  });
});
