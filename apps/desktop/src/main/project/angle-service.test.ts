// SPDX-License-Identifier: GPL-3.0-only
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PROJECT_DB_FILE } from '@ofa/core';
import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeAppDatabase, openAppDatabase, type AppDatabase } from '../db/open-database';
import { createHistoryService, type HistoryService } from '../edit/history-service';
import { JobRunner } from '../jobs/job-runner';
import { createTagService } from '../tag/tag-service';
import { createAngleService, type AngleService } from './angle-service';
import { createMilestoneService } from './milestone-service';
import { createProjectService, type ProjectService } from './project-service';
import { createRecentProjects } from './recent-projects';
import { createSourceService, type SourceService } from './source-service';

const APP_MIGRATIONS = join(__dirname, '..', 'db', 'migrations');
const PROJECT_MIGRATIONS = join(__dirname, 'migrations');

describe('angle service (SYNC-1/2)', () => {
  let root: string;
  let appDb: AppDatabase;
  let projects: ProjectService;
  let history: HistoryService;
  let sources: SourceService;
  let angles: AngleService;
  let clock: number;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'ofa-angles-'));
    appDb = openAppDatabase(join(root, 'app.sqlite'), APP_MIGRATIONS);
    projects = createProjectService({
      migrationsFolder: PROJECT_MIGRATIONS,
      recent: createRecentProjects(appDb),
      instance: { instanceId: 't', host: 'h', user: 'u', pid: process.pid, appVersion: '0' },
      isProcessAlive: () => false,
    });
    projects.create(root, 'Angles');
    history = createHistoryService();
    clock = 1000;
    sources = createSourceService({
      projects,
      jobs: new JobRunner(),
      resolveFfprobePath: () => 'ffprobe',
      now: () => clock++,
    });
    angles = createAngleService({ projects, history, sources });
  });
  afterEach(() => {
    projects.close();
    closeAppDatabase(appDb);
    rmSync(root, { recursive: true, force: true });
  });

  const add = (videoId: string): string => {
    const result = sources.addYoutube(videoId.padEnd(11, 'x'));
    if (!result.ok) throw new Error(result.error);
    return result.source.id;
  };
  const view = () => sources.list().map((s) => [s.id, s.offsetMs, s.isPrimary, s.synced] as const);

  it('treats the oldest video as main video without any mark', () => {
    const [a, b] = [add('a'), add('b')];
    expect(view()).toEqual([
      [a, 0, true, true],
      [b, 0, false, false],
    ]);
  });

  it('sets label and offset as one undoable step and refuses to move the main video', () => {
    const [a, b] = [add('a'), add('b')];
    expect(angles.update({ sourceId: b, label: 'Totale', offsetMs: -1500 }).ok).toBe(true);
    expect(sources.list()[1]).toMatchObject({ label: 'Totale', offsetMs: -1500, synced: true });
    history.undo();
    expect(sources.list()[1]).toMatchObject({ offsetMs: 0, synced: false });
    expect(sources.list()[1]?.label).not.toBe('Totale');
    history.redo();
    expect(sources.list()[1]).toMatchObject({ label: 'Totale', offsetMs: -1500 });

    expect(angles.update({ sourceId: a, offsetMs: 5 })).toEqual({ ok: false, error: 'is_primary' });
    expect(angles.update({ sourceId: a, label: 'Ball' }).ok).toBe(true);
    expect(angles.update({ sourceId: 'nope', label: 'x' })).toEqual({
      ok: false,
      error: 'not_found',
    });
  });

  it('does not add an undo step when nothing changes', () => {
    add('a');
    const b = add('b');
    angles.update({ sourceId: b, offsetMs: 10 });
    angles.update({ sourceId: b, offsetMs: 10 });
    history.undo();
    expect(history.state().canUndo).toBe(false);
  });

  it('moves time 0 with the main video and keeps the angles aligned', () => {
    const [a, b, c] = [add('a'), add('b'), add('c')];
    angles.update({ sourceId: b, offsetMs: 4000 });
    angles.update({ sourceId: c, offsetMs: -1000 });
    expect(angles.setPrimary(b).ok).toBe(true);
    expect(view()).toEqual([
      [b, 0, true, true],
      [a, -4000, false, true],
      [c, -5000, false, true],
    ]);
    history.undo();
    expect(view()).toEqual([
      [a, 0, true, true],
      [b, 4000, false, true],
      [c, -1000, false, true],
    ]);
  });

  it('does not claim alignment to a main video that was never aligned', () => {
    const [a, b, c] = [add('a'), add('b'), add('c')];
    angles.update({ sourceId: c, offsetMs: 700 });
    angles.setPrimary(b);
    expect(view()).toEqual([
      [b, 0, true, true],
      [a, 0, false, false],
      [c, 700, false, false],
    ]);
  });

  it('refuses another main video once milestones exist', () => {
    add('a');
    const b = add('b');
    const marked = createMilestoneService({ projects, history }).create({
      type: 'kickoff_1h',
      tMs: 0,
      team: null,
      playerIds: [],
    });
    expect(marked.ok).toBe(true);
    expect(angles.setPrimary(b)).toEqual({ ok: false, error: 'has_tags' });
  });

  it('refuses another main video once tags exist', () => {
    add('a');
    const b = add('b');
    const tagged = createTagService({ projects, history }).create({
      categoryId: 'x',
      startMs: 0,
      endMs: 1000,
    });
    expect(tagged.ok).toBe(true);
    expect(angles.setPrimary(b)).toEqual({ ok: false, error: 'has_tags' });
  });

  it('opens a project from before M6: oldest video is the main one, all offsets 0', () => {
    projects.close();
    // The migrations as they were before 0010_angles.
    const oldMigrations = join(root, 'old-migrations');
    cpSync(PROJECT_MIGRATIONS, oldMigrations, { recursive: true });
    const journalPath = join(oldMigrations, 'meta', '_journal.json');
    const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: { idx: number }[] };
    journal.entries = journal.entries.filter((entry) => entry.idx < 10);
    writeFileSync(journalPath, JSON.stringify(journal));
    // A folder as today, but with a database file of that time.
    projects.create(root, 'Old');
    const path = projects.current()?.path ?? '';
    projects.close();
    const file = join(path, PROJECT_DB_FILE);
    rmSync(file);
    const db = openAppDatabase(file, oldMigrations);
    db.run(
      sql`INSERT INTO project_info (id, name, created_at, created_with) VALUES ('old', 'Old', 1, '0')`,
    );
    for (const [id, createdAt] of [
      ['newer', 2],
      ['older', 1],
    ] as const) {
      db.run(
        sql`INSERT INTO video_sources (id, label, path, copied, duration_ms, fps_num, fps_den, width, height, video_codec, created_at, youtube_video_id) VALUES (${id}, ${id}, '', 0, 0, 25, 1, 1280, 720, 'h264', ${createdAt}, 'dQw4w9WgXcQ')`,
      );
    }
    closeAppDatabase(db);

    projects.open(path);
    expect(view()).toEqual([
      ['older', 0, true, true],
      ['newer', 0, false, false],
    ]);
    const { periodMinutes } = createMilestoneService({ projects, history }).state();
    expect(periodMinutes).toBe(45);
  });

  it('answers no_project without an open project', () => {
    projects.close();
    expect(angles.setPrimary('x')).toEqual({ ok: false, error: 'no_project' });
  });
});
