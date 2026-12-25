// SPDX-License-Identifier: GPL-3.0-only
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { lockPath, readLock, writeLock } from './lock-file';

const lock = { instanceId: 'a', host: 'PC', user: 'max', pid: 1, heartbeatAt: 1 };
let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ofa-lock-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

it('replaces the lock and leaves no temporary file', () => {
  writeLock(root, lock);
  writeLock(root, { ...lock, heartbeatAt: 2 });
  expect(readLock(root)?.heartbeatAt).toBe(2);
  expect(readdirSync(root)).toEqual([basename(lockPath(root))]);
});

it('leaves no temporary file when the lock cannot be replaced', () => {
  mkdirSync(lockPath(root)); // stands in for a file another program holds
  expect(() => {
    writeLock(root, lock);
  }).toThrow();
  expect(readdirSync(root)).toEqual([basename(lockPath(root))]);
});
