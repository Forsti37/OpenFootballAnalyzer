// SPDX-License-Identifier: GPL-3.0-only
// PRJ-2: a `.lock` file in the project folder keeps two machines from writing at once.
// The folder is usually synced by Google Drive Desktop, which takes tens of seconds to carry a
// change to the other PC. So the heartbeat is slow (less sync churn) and "stale" is generous.

export const LOCK_HEARTBEAT_MS = 30_000;
export const LOCK_STALE_MS = 120_000;

export interface ProjectLock {
  /** Random per app instance, so a restarted app never mistakes an old lock for its own. */
  instanceId: string;
  host: string;
  user: string;
  pid: number;
  /** Epoch ms of the last heartbeat. */
  heartbeatAt: number;
}

export type LockState =
  /** No lock file: take it. */
  | 'free'
  /** Written by this very instance. */
  | 'own'
  /** Left behind by a crash or an old session: safe to take over silently. */
  | 'stale'
  /** Another live instance (this or another PC) is writing: open read-only. */
  | 'held';

export interface LockContext {
  instanceId: string;
  host: string;
  now: number;
  /** Only asked for locks from this host: is that process still running? */
  isProcessAlive: (pid: number) => boolean;
}

export function evaluateLock(lock: ProjectLock | null, context: LockContext): LockState {
  if (lock === null) return 'free';
  if (lock.instanceId === context.instanceId) return 'own';
  // Same PC and the writer process is gone: a crash. No need to wait for the heartbeat.
  if (lock.host === context.host && !context.isProcessAlive(lock.pid)) return 'stale';
  // A heartbeat from the future (clock skew between PCs) counts as fresh.
  return context.now - lock.heartbeatAt > LOCK_STALE_MS ? 'stale' : 'held';
}
