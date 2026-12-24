// SPDX-License-Identifier: GPL-3.0-only
// PRJ-1/2: create, open and close match projects, guarded by the .lock file.
// Exactly one project is open at a time; opening another closes the current one first.
import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  evaluateLock,
  LOCK_HEARTBEAT_MS,
  PROJECT_DB_FILE,
  PROJECT_SUBFOLDERS,
  projectFolderName,
  sanitizeProjectName,
  type ProjectLock,
} from '@ofa/core';
import {
  playerSnapshotSchema,
  type PlayerSnapshot,
  type ProjectError,
  type ProjectResult,
  type ProjectState,
} from '@ofa/ipc';
import { ulid } from 'ulid';
import { readLock, removeLock, writeLock } from './lock-file';
import {
  closeProjectDatabase,
  openProjectDatabase,
  type ProjectDatabase,
} from './project-database';
import { matchSnapshot, projectInfo } from './project-schema';
import type { RecentProjects } from './recent-projects';

export interface ProjectInstance {
  instanceId: string;
  host: string;
  user: string;
  pid: number;
  appVersion: string;
}

export interface ProjectServiceOptions {
  migrationsFolder: string;
  recent: RecentProjects;
  instance: ProjectInstance;
  isProcessAlive: (pid: number) => boolean;
  now?: () => number;
  heartbeatMs?: number;
  /** Media of the open project is served via ofa-media://<id>/… (see media-protocol.ts). */
  onOpened?: (id: string, root: string) => void;
  onClosed?: (id: string) => void;
  /**
   * Another instance took the lock over while this one had the project open for writing. The
   * project stays open read-only (`state`), or is closed (`null`) if reopening it failed.
   */
  onLockLost?: (state: ProjectState | null) => void;
}

export interface ProjectService {
  current(): ProjectState | null;
  /** The open project's database, if any; used by later features (tags, sources). */
  database(): ProjectDatabase | null;
  /** Own-team squad from the match snapshot (TAG-3); empty when blank/corrupt. */
  ownSquad(): PlayerSnapshot[];
  create(parentDir: string, name: string): ProjectResult;
  open(root: string, options?: { takeOver?: boolean }): ProjectResult;
  takeOver(): ProjectResult;
  close(): void;
}

function parseOwnSquad(raw: string | undefined): PlayerSnapshot[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const squad: PlayerSnapshot[] = [];
    for (const item of parsed) {
      const result = playerSnapshotSchema.safeParse(item);
      if (result.success) squad.push(result.data);
    }
    return squad;
  } catch {
    return [];
  }
}

interface OpenProject {
  state: ProjectState;
  db: ProjectDatabase;
  heartbeat: ReturnType<typeof setInterval> | null;
}

const fail = (error: ProjectError): ProjectResult => ({ ok: false, error });

export function createProjectService(options: ProjectServiceOptions): ProjectService {
  const now = options.now ?? Date.now;
  const { instance } = options;
  let open: OpenProject | null = null;

  const ownLock = (): ProjectLock => ({
    instanceId: instance.instanceId,
    host: instance.host,
    user: instance.user,
    pid: instance.pid,
    heartbeatAt: now(),
  });

  /** Keep the project visible but stop writing: the lock now belongs to `holder`. */
  const demoteToReadOnly = (holder: ProjectLock): void => {
    if (!open) return;
    const { state, db, heartbeat } = open;
    if (heartbeat) clearInterval(heartbeat);
    closeProjectDatabase(db);
    let readOnlyDb: ProjectDatabase;
    try {
      readOnlyDb = openProjectDatabase(join(state.path, PROJECT_DB_FILE), {
        migrationsFolder: options.migrationsFolder,
        readOnly: true,
      });
    } catch (error) {
      console.error('Reopening project read-only after lock loss failed', error);
      open = null;
      options.onClosed?.(state.id);
      options.onLockLost?.(null);
      return;
    }
    const next: ProjectState = {
      ...state,
      readOnly: true,
      lockHolder: { host: holder.host, user: holder.user, heartbeatAt: holder.heartbeatAt },
    };
    open = { state: next, db: readOnlyDb, heartbeat: null };
    options.onLockLost?.(next);
  };

  const startHeartbeat = (root: string): ReturnType<typeof setInterval> => {
    const timer = setInterval(() => {
      try {
        // Never write over a lock another instance took over ("take over" on a second PC):
        // two writers on a Drive-synced project folder would fork the database.
        const current = readLock(root);
        if (current && current.instanceId !== instance.instanceId) {
          demoteToReadOnly(current);
          return;
        }
        writeLock(root, ownLock());
      } catch (error) {
        // A sync client briefly holding the file must not crash the app; retry next beat.
        console.warn('Project lock heartbeat failed', error);
      }
    }, options.heartbeatMs ?? LOCK_HEARTBEAT_MS);
    timer.unref();
    return timer;
  };

  const close = (): void => {
    if (!open) return;
    const { state, db, heartbeat } = open;
    open = null;
    if (heartbeat) clearInterval(heartbeat);
    closeProjectDatabase(db);
    // Only remove a lock that is still ours (someone may have taken over meanwhile).
    if (!state.readOnly && readLock(state.path)?.instanceId === instance.instanceId) {
      removeLock(state.path);
    }
    options.onClosed?.(state.id);
  };

  const openAt = (root: string, takeOver: boolean): ProjectResult => {
    if (!existsSync(root)) return fail('not_found');
    if (!existsSync(join(root, PROJECT_DB_FILE))) return fail('not_a_project');
    close();

    const lock = readLock(root);
    const lockState = evaluateLock(lock, {
      instanceId: instance.instanceId,
      host: instance.host,
      now: now(),
      isProcessAlive: options.isProcessAlive,
    });
    const readOnly = lockState === 'held' && !takeOver;
    if (!readOnly) writeLock(root, ownLock());

    let db: ProjectDatabase;
    try {
      db = openProjectDatabase(join(root, PROJECT_DB_FILE), {
        migrationsFolder: options.migrationsFolder,
        readOnly,
      });
    } catch (error) {
      console.error('Opening project database failed', error);
      if (!readOnly) removeLock(root);
      return fail('failed');
    }
    const info = db.select().from(projectInfo).get();
    if (!info) {
      closeProjectDatabase(db);
      if (!readOnly) removeLock(root);
      return fail('not_a_project');
    }

    const state: ProjectState = {
      id: info.id,
      name: info.name,
      path: root,
      readOnly,
      lockHolder:
        readOnly && lock
          ? { host: lock.host, user: lock.user, heartbeatAt: lock.heartbeatAt }
          : null,
    };
    open = { state, db, heartbeat: readOnly ? null : startHeartbeat(root) };
    options.recent.touch(root, info.name);
    options.onOpened?.(info.id, root);
    return { ok: true, project: state };
  };

  return {
    current: () => open?.state ?? null,
    database: () => open?.db ?? null,
    ownSquad: () => {
      const db = open?.db;
      if (!db) return [];
      const snapshot = db.select().from(matchSnapshot).get();
      return parseOwnSquad(snapshot?.ownPlayers);
    },
    close,
    open: (root, openOptions) => openAt(resolve(root), openOptions?.takeOver === true),
    takeOver: () => (open ? openAt(open.state.path, true) : fail('not_found')),
    create: (parentDir, name) => {
      const safeName = sanitizeProjectName(name);
      if (safeName === null) return fail('invalid_name');
      const root = resolve(parentDir, projectFolderName(safeName));
      if (existsSync(root)) return fail('exists');
      close();
      try {
        mkdirSync(root, { recursive: true });
        for (const folder of PROJECT_SUBFOLDERS) mkdirSync(join(root, folder));
        const db = openProjectDatabase(join(root, PROJECT_DB_FILE), {
          migrationsFolder: options.migrationsFolder,
          readOnly: false,
          create: true,
        });
        db.insert(projectInfo)
          .values({
            id: ulid(),
            name: name.trim(),
            createdAt: now(),
            createdWith: instance.appVersion,
          })
          .run();
        closeProjectDatabase(db);
      } catch (error) {
        console.error('Creating project failed', error);
        return fail('failed');
      }
      return openAt(root, false);
    },
  };
}
