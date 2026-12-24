// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { BoundedMap } from './bounded-map';

describe('BoundedMap', () => {
  it('drops the oldest entries beyond max', () => {
    const m = new BoundedMap<number, string>(3);
    for (let i = 0; i < 1000; i += 1) m.set(i, 'x');
    expect(m.size).toBe(3);
    expect(m.has(999)).toBe(true);
    expect(m.has(0)).toBe(false);
  });
  it('refreshes a re-set key', () => {
    const m = new BoundedMap<string, number>(2);
    m.set('a', 1);
    m.set('b', 1);
    m.set('a', 2);
    m.set('c', 1);
    expect(m.has('a')).toBe(true);
    expect(m.has('b')).toBe(false);
  });
});
