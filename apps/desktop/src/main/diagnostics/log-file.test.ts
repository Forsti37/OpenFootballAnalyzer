// SPDX-License-Identifier: GPL-3.0-only
import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createLogFile } from './log-file';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ofa-log-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('log file', () => {
  it('keeps a fixed number of parts of limited size, newest lines last', () => {
    const log = createLogFile({ dir, maxBytes: 100, parts: 3 });
    for (let index = 0; index < 100; index += 1) log.append(`line ${String(index)}`);
    expect(readdirSync(dir).sort()).toEqual(['ofa.1.log', 'ofa.2.log', 'ofa.log']);
    for (const file of readdirSync(dir)) {
      expect(statSync(join(dir, file)).size).toBeLessThanOrEqual(100);
    }
    const lines = log.read().trim().split('\n');
    expect(lines.at(-1)).toBe('line 99');
    expect(lines).toEqual(lines.map((_, index) => `line ${String(100 - lines.length + index)}`));
  });

  it('continues the file of the last start', () => {
    createLogFile({ dir }).append('first');
    const log = createLogFile({ dir });
    log.append('second');
    expect(log.read()).toBe('first\nsecond\n');
  });

  it('never throws, even when the folder cannot be created', () => {
    const blocked = join(dir, 'file');
    writeFileSync(blocked, '');
    const log = createLogFile({ dir: join(blocked, 'logs') });
    expect(() => {
      log.append('x');
    }).not.toThrow();
    expect(log.read()).toBe('');
  });
});
