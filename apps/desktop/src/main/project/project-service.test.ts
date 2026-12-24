// SPDX-License-Identifier: GPL-3.0-only
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LOCK_STALE_MS, PROJECT_SUBFOLDERS, type ProjectLock } from '@ofa/core';
import type { ProjectResult, ProjectState } from '@ofa/ipc';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeAppDatabase, openAppDatabase, type AppDatabase } from '../db/open-database';
import { readLock, writeLock } from './lock-file';
import { createProjectService, type ProjectService } from './project-service';
import { createRecentProjects, MAX_RECENT_PROJECTS } from './recent-projects';

const APP_MIGRATIONS = join(__dirname, '..', 'db', 'migrations');
const PROJECT_MIGRATIONS = join(__dirname, 'migrations');

let dir: string;
let appDb: AppDatabase;
let clock: number;
const services: ProjectService[] = [];

function service(instanceId = 'me', host = 'LAPTOP', alive = true): ProjectService {
  const created = createProjectService({
    migrationsFolder: PROJECT_MIGRATIONS,
    recent: createRecentProjects(appDb, () => clock),
    instance: { instanceId, host, user: 'analyst', pid: 1000, appVersion: '0.0.0-test' },
    isProcessAlive: () => alive,
    now: () => clock,
  });
  services.push(created);
  return created;
}

function project(result: ProjectResult): ProjectState {
  if (!result.ok) throw new Error(`expected a project, got ${result.error}`);
  return result.project;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ofa-project-'));
  appDb = openAppDatabase(join(dir, 'ofa.sqlite'), APP_MIGRATIONS);
  clock = 1_800_000_000_000;
});

afterEach(() => {
  for (const s of services.splice(0)) s.close();
  closeAppDatabase(appDb);
  rmSync(dir, { recursive: true, force: true });
});

describe('project service', () => {
  it('creates the folder layout, database and lock, and lists it as recent', () => {
    const s = service();
    const created = project(s.create(dir, 'U14 – SV Österbach'));

    expect(created.path).toBe(join(dir, 'U14 – SV Österbach.ofa'));
    expect(created.readOnly).toBe(false);
    for (const folder of PROJECT_SUBFOLDERS)
      expect(existsSync(join(created.path, folder))).toBe(true);
    expect(readLock(created.path)?.instanceId).toBe('me');
    expect(createRecentProjects(appDb).list()).toMatchObject([
      { path: created.path, name: 'U14 – SV Österbach', available: true },
    ]);
  });

  it('rejects unusable and duplicate names', () => {
    const s = service();
    expect(s.create(dir, '???')).toEqual({ ok: false, error: 'invalid_name' });
    project(s.create(dir, 'Testspiel'));
    expect(s.create(dir, 'Testspiel')).toEqual({ ok: false, error: 'exists' });
  });

  it('reopens with the same id and removes its lock on close', () => {
    const s = service();
    const created = project(s.create(dir, 'Testspiel'));
    s.close();
    expect(readLock(created.path)).toBeNull();

    const reopened = project(s.open(created.path));
    expect(reopened.id).toBe(created.id);
  });

  it('opens read-only while another live instance holds the lock, and can take over', () => {
    const owner = service('owner', 'GPU-PC');
    const created = project(owner.create(dir, 'Testspiel'));

    const viewer = service('viewer', 'LAPTOP');
    const viewed = project(viewer.open(created.path));
    expect(viewed.readOnly).toBe(true);
    expect(viewed.lockHolder).toMatchObject({ host: 'GPU-PC', user: 'analyst' });

    const takenOver = project(viewer.takeOver());
    expect(takenOver.readOnly).toBe(false);
    expect(readLock(created.path)?.instanceId).toBe('viewer');

    // The former owner must not delete the lock it no longer holds.
    owner.close();
    expect(readLock(created.path)?.instanceId).toBe('viewer');
  });

  it('drops to read-only on the next heartbeat after another PC took over', () => {
    vi.useFakeTimers();
    try {
      const lost: (ProjectState | null)[] = [];
      const owner = createProjectService({
        migrationsFolder: PROJECT_MIGRATIONS,
        recent: createRecentProjects(appDb, () => clock),
        instance: {
          instanceId: 'owner',
          host: 'GPU-PC',
          user: 'analyst',
          pid: 1000,
          appVersion: '0',
        },
        isProcessAlive: () => true,
        now: () => clock,
        heartbeatMs: 1000,
        onLockLost: (state) => lost.push(state),
      });
      services.push(owner);
      const created = project(owner.create(dir, 'Übernahme'));

      const other = service('other', 'LAPTOP');
      project(other.open(created.path, { takeOver: true }));
      vi.advanceTimersByTime(1000);

      expect(readLock(created.path)?.instanceId).toBe('other');
      expect(owner.current()).toMatchObject({ readOnly: true, lockHolder: { host: 'LAPTOP' } });
      expect(lost).toHaveLength(1);
      expect(lost[0]?.readOnly).toBe(true);

      // No further heartbeats from the demoted instance, and closing keeps the foreign lock.
      vi.advanceTimersByTime(5000);
      owner.close();
      expect(readLock(created.path)?.instanceId).toBe('other');
    } finally {
      vi.useRealTimers();
    }
  });

  it('takes over silently when the lock is stale or its process crashed', () => {
    const created = project(service('first').create(dir, 'Testspiel'));
    services[0]?.close();
    const oldLock: ProjectLock = {
      instanceId: 'crashed',
      host: 'GPU-PC',
      user: 'analyst',
      pid: 1,
      heartbeatAt: clock - LOCK_STALE_MS - 1,
    };
    writeLock(created.path, oldLock);
    expect(project(service('next').open(created.path)).readOnly).toBe(false);

    services[1]?.close();
    writeLock(created.path, { ...oldLock, host: 'LAPTOP', heartbeatAt: clock });
    expect(project(service('again', 'LAPTOP', false).open(created.path)).readOnly).toBe(false);
  });

  it('reports missing folders and folders that are not projects', () => {
    const s = service();
    expect(s.open(join(dir, 'gone.ofa'))).toEqual({ ok: false, error: 'not_found' });
    const plain = join(dir, 'plain');
    mkdirSync(plain);
    expect(s.open(plain)).toEqual({ ok: false, error: 'not_a_project' });
    writeFileSync(join(plain, 'project.sqlite'), '');
    expect(s.open(plain).ok).toBe(false);
    expect(readLock(plain)).toBeNull();
  });

  it('keeps only the most recent projects', () => {
    const recent = createRecentProjects(appDb, () => clock);
    for (let i = 0; i < MAX_RECENT_PROJECTS + 3; i++) {
      clock += 1;
      recent.touch(join(dir, `p${String(i)}.ofa`), `p${String(i)}`);
    }
    const listed = recent.list();
    expect(listed).toHaveLength(MAX_RECENT_PROJECTS);
    expect(listed[0]?.name).toBe(`p${String(MAX_RECENT_PROJECTS + 2)}`);
    expect(listed[0]?.available).toBe(false);
  });
});
