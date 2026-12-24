// SPDX-License-Identifier: GPL-3.0-only
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeAppDatabase, openAppDatabase, type AppDatabase } from '../db/open-database';
import { createHistoryService } from '../edit/history-service';
import { createProjectService, type ProjectService } from '../project/project-service';
import { createRecentProjects } from '../project/recent-projects';
import { createTagService } from './tag-service';

const APP_MIGRATIONS = join(__dirname, '..', 'db', 'migrations');
const PROJECT_MIGRATIONS = join(__dirname, '..', 'project', 'migrations');

let dir: string;
let appDb: AppDatabase;
let projects: ProjectService;
let clock: number;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ofa-tags-'));
  appDb = openAppDatabase(join(dir, 'ofa.sqlite'), APP_MIGRATIONS);
  clock = 1_800_000_000_000;
  projects = createProjectService({
    migrationsFolder: PROJECT_MIGRATIONS,
    recent: createRecentProjects(appDb, () => clock),
    instance: { instanceId: 'me', host: 'LAPTOP', user: 'analyst', pid: 1, appVersion: '0.0.0' },
    isProcessAlive: () => true,
    now: () => clock,
  });
});

afterEach(() => {
  projects.close();
  closeAppDatabase(appDb);
  rmSync(dir, { recursive: true, force: true });
});

describe('TagService', () => {
  it('creates, updates, deletes with undo and commits immediately', () => {
    const created = projects.create(dir, 'Tag Match');
    if (!created.ok) throw new Error(created.error);
    const history = createHistoryService({ now: () => clock });
    const tags = createTagService({
      projects,
      history,
      now: () => clock,
      newId: () => 'tag_1',
    });

    const made = tags.create({
      categoryId: 'regain',
      startMs: 1000,
      endMs: 4000,
      note: 'first',
    });
    expect(made).toMatchObject({ ok: true, tag: { id: 'tag_1', note: 'first' } });
    expect(tags.list()).toHaveLength(1);

    // Re-open DB path: list from the same open project after a "crash-safe" write.
    expect(projects.database()?.$client.pragma('synchronous', { simple: true })).toBe(2); // FULL

    clock += 1;
    expect(tags.update({ id: 'tag_1', note: 'edited', rating: 'good' })).toMatchObject({
      ok: true,
      tag: { note: 'edited', rating: 'good' },
    });

    expect(history.undo().didUndo).toBe(true);
    expect(tags.list()[0]?.note).toBe('first');
    expect(history.redo().didRedo).toBe(true);
    expect(tags.list()[0]?.note).toBe('edited');

    expect(tags.delete('tag_1')).toEqual({ ok: true });
    expect(tags.list()).toHaveLength(0);
    expect(history.undo().didUndo).toBe(true);
    expect(tags.list()).toHaveLength(1);
  });

  it('rejects writes without an open project', () => {
    const history = createHistoryService();
    const tags = createTagService({ projects, history });
    expect(tags.create({ categoryId: 'x', startMs: 0, endMs: 1 })).toEqual({
      ok: false,
      error: 'no_project',
    });
  });
});
