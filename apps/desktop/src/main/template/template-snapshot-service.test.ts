// SPDX-License-Identifier: GPL-3.0-only
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeAppDatabase, openAppDatabase, type AppDatabase } from '../db/open-database';
import { createHistoryService } from '../edit/history-service';
import { createProjectService, type ProjectService } from '../project/project-service';
import { createRecentProjects } from '../project/recent-projects';
import { createTemplateSnapshotService } from './template-snapshot-service';

const APP_MIGRATIONS = join(__dirname, '..', 'db', 'migrations');
const PROJECT_MIGRATIONS = join(__dirname, '..', 'project', 'migrations');

let dir: string;
let appDb: AppDatabase;
let projects: ProjectService;
let clock: number;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ofa-tmpl-'));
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

describe('TemplateSnapshotService', () => {
  it('persists the active snapshot and undoes edits', () => {
    const opened = projects.create(dir, 'Template Match');
    if (!opened.ok) throw new Error(opened.error);
    const history = createHistoryService({ now: () => clock });
    const templates = createTemplateSnapshotService({ projects, history, now: () => clock });

    const first = templates.setActive({
      templateId: 'spielanalyse',
      document: { name: { de: 'Spielanalyse' }, categories: [] },
    });
    expect(first.ok).toBe(true);
    expect(templates.getActive()?.templateId).toBe('spielanalyse');

    clock += 1;
    expect(
      templates.setActive({
        templateId: 'standards',
        document: { name: { de: 'Standards' } },
      }).ok,
    ).toBe(true);

    expect(history.undo().didUndo).toBe(true);
    expect(templates.getActive()?.templateId).toBe('spielanalyse');
    expect(history.redo().didRedo).toBe(true);
    expect(templates.getActive()?.templateId).toBe('standards');
  });
});
