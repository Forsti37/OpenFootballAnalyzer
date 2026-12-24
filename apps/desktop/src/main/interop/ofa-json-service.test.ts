// SPDX-License-Identifier: GPL-3.0-only
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { STARTER_TEMPLATES, type TagTemplate } from '@ofa/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeAppDatabase, openAppDatabase, type AppDatabase } from '../db/open-database';
import {
  activeTemplateSnapshot,
  liveRecordings,
  matchSnapshot,
  milestones,
  projectInfo,
  recordingGaps,
  tagLinks,
  tags,
  videoSources,
} from '../project/project-schema';
import { createProjectService, type ProjectService } from '../project/project-service';
import { createRecentProjects } from '../project/recent-projects';
import { createTemplateService, type TemplateService } from '../tag/template-service';
import { buildSportscodeExport } from './sportscode-export';
import { buildTagsCsvExport } from './tags-csv-export';
import { createOfaJsonService, isUncOrDevicePath, type OfaJsonService } from './ofa-json-service';

const APP_MIGRATIONS = join(__dirname, '..', 'db', 'migrations');
const PROJECT_MIGRATIONS = join(__dirname, '..', 'project', 'migrations');

let dir: string;
let appDb: AppDatabase;
let projects: ProjectService;
let library: TemplateService;
let afterInsert: (() => void) | undefined;
let service: OfaJsonService;

const starter = STARTER_TEMPLATES.find((t) => t.categories.length > 0);
if (!starter) throw new Error('no starter template');
const template: TagTemplate = {
  ...starter,
  id: 'custom-template-1',
  name: { de: 'Eigene', en: 'Custom' },
};

const team = (id: string, kind: 'own' | 'opponent') => ({
  id,
  name: id,
  shortName: id.slice(0, 3).toUpperCase(),
  color: '#336699',
  kind,
});

function seedProject(): string {
  const created = projects.create(dir, 'Spiel A');
  if (!created.ok) throw new Error(created.error);
  const db = projects.database();
  if (!db) throw new Error('no db');
  const category = template.categories[0]?.id ?? 'c';
  db.insert(matchSnapshot)
    .values({
      matchId: 'match-1',
      date: '2026-05-01',
      competition: 'Liga',
      venue: 'Platz',
      notes: '',
      homeTeam: JSON.stringify(team('home', 'own')),
      awayTeam: JSON.stringify(team('away', 'opponent')),
      ownPlayers: JSON.stringify([
        { id: 'p1', firstName: 'A', lastName: 'B', number: 7, positions: ['ST'] },
      ]),
    })
    .run();
  db.insert(activeTemplateSnapshot)
    .values({
      id: 'active',
      templateId: template.id,
      document: JSON.stringify(template),
      updatedAt: 1,
    })
    .run();
  const base = {
    matchId: 'match-1',
    categoryId: category,
    playerIds: '["p1"]',
    labelIds: '[]',
    rating: 'good',
    pitchPos: '{"x":0.5,"y":0.25}',
    note: 'n',
    createdAt: 1,
    updatedAt: 2,
    authorId: 'me',
  };
  db.insert(tags)
    .values([
      { ...base, id: 'tag-1', startMs: 1000, endMs: 2000, open: false },
      {
        ...base,
        id: 'tag-2',
        startMs: 5000,
        endMs: 5000,
        open: true,
        rating: null,
        pitchPos: null,
      },
    ])
    .run();
  db.insert(tagLinks)
    .values({ id: 'link-1', fromTagId: 'tag-1', toTagId: 'tag-2', kind: 'leads_to', createdAt: 3 })
    .run();
  db.insert(videoSources)
    .values({
      id: 'src-1',
      label: 'Haupt',
      path: 'C:\\secret\\folder\\match.mp4',
      copied: false,
      durationMs: 60_000,
      fpsNum: 25,
      fpsDen: 1,
      width: 1280,
      height: 720,
      videoCodec: 'h264',
      audioCodec: null,
      createdAt: 1,
    })
    .run();
  return created.project.path;
}

function exportText(): string {
  const result = service.buildExport();
  if (!result.ok) throw new Error(result.error);
  return result.text;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ofa-io4-'));
  appDb = openAppDatabase(join(dir, 'ofa.sqlite'), APP_MIGRATIONS);
  const recent = createRecentProjects(appDb);
  projects = createProjectService({
    migrationsFolder: PROJECT_MIGRATIONS,
    recent,
    instance: { instanceId: 'io4', host: 'H', user: 'u', pid: 1, appVersion: '0.0.0-test' },
    isProcessAlive: () => true,
  });
  library = createTemplateService({ db: appDb });
  library.seedBuiltins();
  afterInsert = undefined;
  service = createOfaJsonService({
    projects,
    templates: library,
    recent,
    appInfo: () => ({ name: 'OFA', version: '0.0.0-test' }),
    projectsFolder: () => dir,
    afterInsert: () => afterInsert?.(),
  });
});

afterEach(() => {
  projects.close();
  closeAppDatabase(appDb);
  rmSync(dir, { recursive: true, force: true });
});

describe('ofa json service', () => {
  it('reports no_project and no_template', () => {
    expect(service.buildExport()).toEqual({ ok: false, error: 'no_project' });
    const created = projects.create(dir, 'Leer');
    expect(created.ok).toBe(true);
    expect(service.buildExport()).toEqual({ ok: false, error: 'no_template' });
  });

  it('round-trips tags, link, template and match into a new project', () => {
    seedProject();
    const goal = {
      id: 'm-1',
      type: 'goal',
      tMs: 4000,
      team: 'home',
      playerIds: '["p1"]',
      createdAt: 1,
      updatedAt: 2,
    };
    projects.database()?.insert(milestones).values(goal).run();
    projects.database()?.update(projectInfo).set({ periodMinutes: 35 }).run();
    const text = exportText();
    expect(text).not.toContain('secret');
    expect(text).toContain('match.mp4');

    const imported = service.importText(text);
    if (!imported.ok) throw new Error(imported.error);
    expect(imported.project.name).toBe('Spiel A (2)');
    expect(imported.report).toMatchObject({ tags: 2, links: 1, templateAdded: true });

    const db = projects.database();
    const rows = db?.select().from(tags).all() ?? [];
    expect(rows.map((r) => [r.id, r.open])).toEqual([
      ['tag-1', false],
      ['tag-2', false],
    ]);
    expect(db?.select().from(tagLinks).all()).toHaveLength(1);
    expect(db?.select().from(milestones).all()).toEqual([goal]);
    expect(db?.select().from(projectInfo).get()?.periodMinutes).toBe(35);
    expect(db?.select().from(matchSnapshot).get()?.matchId).toBe('match-1');
    expect(db?.select().from(activeTemplateSnapshot).get()?.templateId).toBe(template.id);
    expect(library.get(template.id)).not.toBeNull();

    // Second import: template known now, third name.
    const again = service.importText(text);
    if (!again.ok) throw new Error(again.error);
    expect(again.report.templateAdded).toBe(false);
    expect(again.project.name).toBe('Spiel A (3)');
    // Re-export of the import is stable apart from the timestamp.
    const reexport = JSON.parse(exportText()) as { tags: unknown[]; tagLinks: unknown[] };
    expect(reexport.tags).toHaveLength(2);
  });

  it('exports angles with the main video first and offset 0', () => {
    seedProject();
    projects
      .database()
      ?.insert(videoSources)
      .values({
        id: 'src-2',
        label: 'Hintertor',
        path: 'media/goal.mp4',
        copied: true,
        durationMs: 30_000,
        fpsNum: 25,
        fpsDen: 1,
        width: 1280,
        height: 720,
        videoCodec: 'h264',
        audioCodec: null,
        createdAt: 2,
        offsetMs: 1500,
        isPrimary: true,
      })
      .run();
    const doc = JSON.parse(exportText()) as { sources: Record<string, unknown>[] };
    expect(doc.sources).toMatchObject([
      { id: 'src-2', offsetMs: 0, isPrimary: true, synced: true },
      { id: 'src-1', offsetMs: 0, isPrimary: false, synced: false },
    ]);
  });

  it('exports a quick project (no library match) with match null and imports without a match_snapshot', () => {
    projects.create(dir, 'Quick');
    projects
      .database()
      ?.insert(activeTemplateSnapshot)
      .values({
        id: 'active',
        templateId: template.id,
        document: JSON.stringify(template),
        updatedAt: 1,
      })
      .run();
    const text = exportText();
    expect((JSON.parse(text) as { match: unknown }).match).toBeNull();
    const imported = service.importText(text);
    expect(imported.ok).toBe(true);
    expect(projects.database()?.select().from(matchSnapshot).all()).toHaveLength(0);
  });

  it('creates no folder for corrupted input', () => {
    const before = readdirSync(dir);
    const result = service.importText('{ nope');
    expect(result).toMatchObject({ ok: false, error: 'invalid_json' });
    expect(readdirSync(dir)).toEqual(before);
  });

  it('removes the half-created project when the transaction fails', () => {
    seedProject();
    const text = exportText();
    projects.close();
    afterInsert = () => {
      throw new Error('boom');
    };
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const before = readdirSync(dir).sort();
    const result = service.importText(text);
    spy.mockRestore();
    expect(result).toEqual({ ok: false, error: 'create_failed' });
    expect(readdirSync(dir).sort()).toEqual(before);
    expect(existsSync(join(dir, 'Spiel A (2).ofa'))).toBe(false);
    expect(projects.current()).toBeNull();
  });

  it('builds Sportscode XML for the open project and respects tagIds', () => {
    const options = {
      language: 'en' as const,
      groups: { players: true, rating: true, zone: true, leadsTo: true, note: true },
      anonymise: false,
    };
    expect(buildSportscodeExport(service, options)).toEqual({ ok: false, error: 'no_project' });
    seedProject();
    const name = template.categories[0]?.name.en ?? '';
    const all = buildSportscodeExport(service, options);
    if (!all.ok) throw new Error(all.error);
    expect(all.suggestedName).toBe('Spiel A.xml');
    expect(all.text).toContain(`<code>${name}</code>`);
    expect(all.text.match(/<instance>/g)).toHaveLength(2);
    expect(all.text).not.toContain('secret');
    const one = buildSportscodeExport(service, { ...options, tagIds: ['tag-2'] });
    if (!one.ok) throw new Error(one.error);
    expect(one.text.match(/<instance>/g)).toHaveLength(1);
  });

  it('counts from the kick-off when asked, and from the video while there is none', () => {
    seedProject();
    const secondStart = (): string => {
      const csv = buildTagsCsvExport(service, { language: 'en', timeBase: 'kickoff' });
      if (!csv.ok) throw new Error(csv.error);
      return csv.text.split(/\r?\n/)[2]?.split(';')[0] ?? '';
    };
    expect(secondStart()).toBe('0:05.0');
    projects
      .database()
      ?.insert(milestones)
      .values({
        id: 'k',
        type: 'kickoff_1h',
        tMs: 3000,
        team: null,
        playerIds: '[]',
        createdAt: 1,
        updatedAt: 1,
      })
      .run();
    expect(secondStart()).toBe('0:02.0');
    const xml = buildSportscodeExport(service, {
      language: 'en',
      groups: { players: true, rating: true, zone: true, leadsTo: true, note: true },
      anonymise: false,
      timeBase: 'kickoff',
    });
    if (!xml.ok) throw new Error(xml.error);
    expect(xml.text).toMatch(/<start>2(\.0+)?<\/start>/);
  });

  it('exports the closed gaps of the main recording', () => {
    seedProject();
    const db = projects.database();
    db?.insert(liveRecordings)
      .values({
        id: 'rec',
        sourceId: 'src-1',
        kind: 'hls',
        displayUrl: 'x',
        state: 'done',
        startedAt: 1,
        dir: 'recordings/rec',
      })
      .run();
    db?.insert(recordingGaps)
      .values([
        { id: 'g1', recordingId: 'rec', atMs: 1000, lostFrom: 5000, lostUntil: 9000 },
        { id: 'g2', recordingId: 'rec', atMs: 2000, lostFrom: 9500, lostUntil: null },
      ])
      .run();
    const exported = JSON.parse(exportText()) as { recordingGaps: unknown };
    expect(exported.recordingGaps).toEqual([{ atMs: 1000, lostMs: 4000 }]);
  });

  it('builds a tag CSV for the open project and respects tagIds', () => {
    expect(buildTagsCsvExport(service, { language: 'en' })).toEqual({
      ok: false,
      error: 'no_project',
    });
    seedProject();
    const all = buildTagsCsvExport(service, { language: 'en' });
    if (!all.ok) throw new Error(all.error);
    expect(all.suggestedName).toBe('Spiel A.csv');
    expect(all.text).toContain('Start');
    expect(all.text).toContain('Category');
    const dataRows = (text: string): string[] =>
      text
        .replace(/^\uFEFF/, '')
        .split(/\r?\n/)
        .filter((line) => line !== '' && !line.startsWith('Start;'));
    expect(dataRows(all.text).length).toBeGreaterThanOrEqual(2);
    const one = buildTagsCsvExport(service, { language: 'en', tagIds: ['tag-2'] });
    if (!one.ok) throw new Error(one.error);
    expect(dataRows(one.text)).toHaveLength(1);
  });

  it('imports Sportscode XML as a new project with tags', () => {
    const xml = `<?xml version="1.0"?><file><ALL_INSTANCES>
      <instance><ID>1</ID><start>1.00</start><end>2.00</end><code>Flanke</code></instance>
      <instance><ID>2</ID><start>3.00</start><end>4.00</end><code>Torschuss</code></instance>
    </ALL_INSTANCES></file>`;
    const imported = service.importSportscodeXml(xml, 'Derby.xml');
    if (!imported.ok) throw new Error(`${imported.error} ${imported.issues?.join(',') ?? ''}`);
    expect(imported.project.name).toBe('Derby');
    expect(imported.report).toMatchObject({
      instances: 2,
      categories: 2,
      templateAdded: true,
    });
    expect(projects.database()?.select().from(tags).all()).toHaveLength(2);
    const snapshot = projects.database()?.select().from(activeTemplateSnapshot).get();
    expect(snapshot?.document).toContain('Importiert');
  });

  it('creates no folder for invalid Sportscode XML', () => {
    const before = readdirSync(dir);
    const result = service.importSportscodeXml('<not-xml', 'bad.xml');
    expect(result.ok).toBe(false);
    expect(readdirSync(dir)).toEqual(before);
  });

  it('detects UNC and device paths', () => {
    for (const p of ['\\\\srv\\share\\a', '//srv/share', '\\\\?\\C:\\a', '\\\\.\\pipe\\x']) {
      expect(isUncOrDevicePath(p)).toBe(true);
    }
    expect(isUncOrDevicePath('C:\\a\\b.json')).toBe(false);
  });
});
