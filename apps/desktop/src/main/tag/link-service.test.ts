// SPDX-License-Identifier: GPL-3.0-only
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeAppDatabase, openAppDatabase, type AppDatabase } from '../db/open-database';
import { createHistoryService } from '../edit/history-service';
import { createProjectService, type ProjectService } from '../project/project-service';
import { createRecentProjects } from '../project/recent-projects';
import { createTagLinkService } from './link-service';
import { createTagService } from './tag-service';

const APP_MIGRATIONS = join(__dirname, '..', 'db', 'migrations');
const PROJECT_MIGRATIONS = join(__dirname, '..', 'project', 'migrations');

let dir: string;
let appDb: AppDatabase;
let projects: ProjectService;
let clock: number;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ofa-links-'));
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

function setup() {
  const created = projects.create(dir, 'Link Match');
  if (!created.ok) throw new Error(created.error);
  const history = createHistoryService({ now: () => clock });
  let n = 0;
  const tags = createTagService({ projects, history, now: () => clock, newId: () => `t${++n}` });
  let l = 0;
  const links = createTagLinkService({
    projects,
    history,
    now: () => clock,
    newId: () => `l${++l}`,
  });
  for (const id of ['a', 'b', 'c']) {
    tags.create({ id, categoryId: 'x', startMs: 0, endMs: 1000 });
  }
  return { history, tags, links };
}

describe('TagLinkService', () => {
  it('creates, lists, undoes and redoes a link', () => {
    const { history, links } = setup();
    const made = links.create({ fromTagId: 'a', toTagId: 'b', kind: 'leads_to' });
    expect(made).toMatchObject({ ok: true, link: { id: 'l1', kind: 'leads_to' } });
    expect(links.list()).toHaveLength(1);
    history.undo();
    expect(links.list()).toHaveLength(0);
    history.redo();
    expect(links.list()).toHaveLength(1);
  });

  it('rejects self links, missing tags and duplicates (other kind is allowed)', () => {
    const { links } = setup();
    expect(links.create({ fromTagId: 'a', toTagId: 'a', kind: 'leads_to' })).toEqual({
      ok: false,
      error: 'self_link',
    });
    expect(links.create({ fromTagId: 'a', toTagId: 'zzz', kind: 'leads_to' })).toEqual({
      ok: false,
      error: 'not_found',
    });
    expect(links.create({ fromTagId: 'a', toTagId: 'b', kind: 'leads_to' }).ok).toBe(true);
    expect(links.create({ fromTagId: 'a', toTagId: 'b', kind: 'leads_to' })).toEqual({
      ok: false,
      error: 'duplicate',
    });
    expect(links.create({ fromTagId: 'a', toTagId: 'b', kind: 'part_of' }).ok).toBe(true);
  });

  it('deletes with undo', () => {
    const { history, links } = setup();
    links.create({ fromTagId: 'a', toTagId: 'b', kind: 'leads_to' });
    expect(links.delete('l1')).toEqual({ ok: true });
    expect(links.delete('l1')).toEqual({ ok: false });
    expect(links.list()).toHaveLength(0);
    history.undo();
    expect(links.list()).toHaveLength(1);
  });

  it('cascades on tag delete and restores links on undo', () => {
    const { history, tags, links } = setup();
    links.create({ fromTagId: 'a', toTagId: 'b', kind: 'leads_to' });
    links.create({ fromTagId: 'c', toTagId: 'a', kind: 'part_of' });
    links.create({ fromTagId: 'b', toTagId: 'c', kind: 'leads_to' });
    expect(tags.delete('a')).toEqual({ ok: true });
    expect(links.list().map((l) => l.id)).toEqual(['l3']);
    history.undo();
    expect(
      tags
        .list()
        .map((t) => t.id)
        .sort(),
    ).toEqual(['a', 'b', 'c']);
    expect(
      links
        .list()
        .map((l) => l.id)
        .sort(),
    ).toEqual(['l1', 'l2', 'l3']);
    history.redo();
    expect(links.list().map((l) => l.id)).toEqual(['l3']);
  });

  it('refuses writes without a project', () => {
    const history = createHistoryService({ now: () => clock });
    const links = createTagLinkService({ projects, history });
    expect(links.create({ fromTagId: 'a', toTagId: 'b', kind: 'leads_to' })).toEqual({
      ok: false,
      error: 'no_project',
    });
    expect(links.list()).toEqual([]);
    expect(links.delete('x')).toEqual({ ok: false });
  });
});
