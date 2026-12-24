// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { evaluateLock, LOCK_STALE_MS, type LockContext, type ProjectLock } from './project-lock';

const now = 1_800_000_000_000;
const self: LockContext = { instanceId: 'me', host: 'LAPTOP', now, isProcessAlive: () => true };
const lock = (overrides: Partial<ProjectLock> = {}): ProjectLock => ({
  instanceId: 'other',
  host: 'GPU-PC',
  user: 'analyst',
  pid: 4242,
  heartbeatAt: now - 5_000,
  ...overrides,
});

describe('evaluateLock', () => {
  it('is free without a lock file', () => {
    expect(evaluateLock(null, self)).toBe('free');
  });

  it('recognises its own lock', () => {
    expect(evaluateLock(lock({ instanceId: 'me' }), self)).toBe('own');
  });

  it('treats a fresh lock from another PC as held', () => {
    expect(evaluateLock(lock(), self)).toBe('held');
  });

  it('treats an old heartbeat as stale', () => {
    expect(evaluateLock(lock({ heartbeatAt: now - LOCK_STALE_MS - 1 }), self)).toBe('stale');
  });

  it('treats a heartbeat from the future (clock skew) as held', () => {
    expect(evaluateLock(lock({ heartbeatAt: now + 60_000 }), self)).toBe('held');
  });

  it('detects a crash on the same PC immediately', () => {
    const crashed = lock({ host: 'LAPTOP' });
    expect(evaluateLock(crashed, { ...self, isProcessAlive: () => false })).toBe('stale');
  });

  it('keeps a live second instance on the same PC as held', () => {
    expect(evaluateLock(lock({ host: 'LAPTOP' }), self)).toBe('held');
  });

  it('never asks about processes of another PC', () => {
    const context = {
      ...self,
      isProcessAlive: () => {
        throw new Error('must not be called');
      },
    };
    expect(evaluateLock(lock(), context)).toBe('held');
  });
});
