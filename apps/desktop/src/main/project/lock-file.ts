// SPDX-License-Identifier: GPL-3.0-only
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PROJECT_LOCK_FILE, type ProjectLock } from '@ofa/core';
import { ulid } from 'ulid';
import { z } from 'zod';

const projectLockSchema = z.object({
  instanceId: z.string(),
  host: z.string(),
  user: z.string(),
  pid: z.number().int(),
  heartbeatAt: z.number(),
});

export function lockPath(projectRoot: string): string {
  return join(projectRoot, PROJECT_LOCK_FILE);
}

/** null if there is no lock; an unreadable lock (half-synced, corrupt) also counts as none. */
export function readLock(projectRoot: string): ProjectLock | null {
  let raw: string;
  try {
    raw = readFileSync(lockPath(projectRoot), 'utf8');
  } catch {
    return null;
  }
  try {
    const parsed = projectLockSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Write-then-rename so a sync client never uploads a half-written lock. The name cannot be guessed:
 * a link planted there in a synced project would be followed.
 */
export function writeLock(projectRoot: string, lock: ProjectLock): void {
  const target = lockPath(projectRoot);
  const temp = `${target}.${ulid()}.tmp`;
  try {
    writeFileSync(temp, JSON.stringify(lock), { flag: 'wx' });
    renameSync(temp, target);
  } catch (error) {
    // A sync client may hold the lock for a moment: every heartbeat would leave another file.
    rmSync(temp, { force: true });
    throw error;
  }
}

export function removeLock(projectRoot: string): void {
  rmSync(lockPath(projectRoot), { force: true });
}
