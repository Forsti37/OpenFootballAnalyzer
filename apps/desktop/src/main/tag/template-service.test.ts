// SPDX-License-Identifier: GPL-3.0-only
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { STARTER_TEMPLATES, validateTemplate } from '@ofa/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeAppDatabase, openAppDatabase, type AppDatabase } from '../db/open-database';
import { createHistoryService } from '../edit/history-service';
import { createProjectService, type ProjectService } from '../project/project-service';
import { createRecentProjects } from '../project/recent-projects';
import { createTemplateSnapshotService } from '../template/template-snapshot-service';
import { createTemplateService } from './template-service';

const appMigrations = join(__dirname, '../db/migrations');
const projectMigrations = join(__dirname, '../project/migrations');

describe('TemplateService', () => {
  let root: string;
  let db: AppDatabase;
  let projects: ProjectService;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'ofa-tpl-'));
    db = openAppDatabase(join(root, 'ofa.sqlite'), appMigrations);
    const recent = createRecentProjects(db);
    projects = createProjectService({
      migrationsFolder: projectMigrations,
      recent,
      instance: {
        instanceId: 'test-instance',
        host: 'test-host',
        user: 'tester',
        pid: process.pid,
        appVersion: '0.0.0-test',
      },
      isProcessAlive: () => false,
    });
  });

  afterEach(() => {
    projects.close();
    closeAppDatabase(db);
    rmSync(root, { recursive: true, force: true });
  });

  it('seeds three starters on list', () => {
    const templates = createTemplateService({ db });
    const list = templates.list();
    expect(list.map((t) => t.id)).toEqual([
      'starter-spielanalyse',
      'starter-standards',
      'starter-torwart',
    ]);
    expect(list.every((t) => t.builtin)).toBe(true);
  });

  it('imports JSON and activates via the project snapshot (undoable)', () => {
    const library = createTemplateService({ db });
    const starter = STARTER_TEMPLATES[0];
    if (!starter) throw new Error('missing starter');
    const created = projects.create(root, 'Match A');
    expect(created.ok).toBe(true);

    const imported = library.importJson(JSON.stringify(starter));
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    expect(imported.template.id).not.toBe(starter.id);

    const history = createHistoryService();
    const snapshots = createTemplateSnapshotService({ projects, history });
    const document = JSON.parse(JSON.stringify(imported.template)) as Record<string, unknown>;
    const active = snapshots.setActive({
      templateId: imported.template.id,
      document,
    });
    expect(active.ok).toBe(true);
    const snap = snapshots.getActive();
    expect(snap?.templateId).toBe(imported.template.id);
    expect(validateTemplate(snap?.document).ok).toBe(true);
  });

  it('refuses to delete builtins', () => {
    const templates = createTemplateService({ db });
    templates.seedBuiltins();
    expect(templates.delete('starter-spielanalyse')).toEqual({
      ok: false,
      error: 'builtin_delete',
    });
  });
});
