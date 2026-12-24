// SPDX-License-Identifier: GPL-3.0-only
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  closeAppDatabase,
  openAppDatabase,
  openAppDatabaseWithRecovery,
  type AppDatabase,
} from './open-database';
import { createSqliteKeymapStore } from './sqlite-keymap-store';
import { createSqliteSettingsStore } from './sqlite-settings-store';

const MIGRATIONS = join(__dirname, 'migrations');

let dir: string;
let db: AppDatabase | undefined;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ofa-db-'));
});

afterEach(() => {
  if (db) closeAppDatabase(db);
  db = undefined;
  rmSync(dir, { recursive: true, force: true });
});

describe('openAppDatabase', () => {
  it('uses WAL and runs migrations', () => {
    db = openAppDatabase(join(dir, 'ofa.sqlite'), MIGRATIONS);
    expect(db.$client.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(db.$client.pragma('synchronous', { simple: true })).toBe(1); // NORMAL
    const tables = db.$client
      .prepare("select name from sqlite_master where type = 'table' and name = 'app_settings'")
      .all();
    expect(tables).toHaveLength(1);
  });

  it('is idempotent when reopened', () => {
    db = openAppDatabase(join(dir, 'ofa.sqlite'), MIGRATIONS);
    closeAppDatabase(db);
    db = openAppDatabase(join(dir, 'ofa.sqlite'), MIGRATIONS);
    // Each migration is applied exactly once, however often the database is opened.
    const journal = JSON.parse(readFileSync(join(MIGRATIONS, 'meta', '_journal.json'), 'utf8')) as {
      entries: unknown[];
    };
    expect(db.$client.prepare('select count(*) as n from __drizzle_migrations').get()).toEqual({
      n: journal.entries.length,
    });
  });
});

describe('sqlite settings store', () => {
  it('starts with defaults and persists updates across reopen', () => {
    const file = join(dir, 'ofa.sqlite');
    db = openAppDatabase(file, MIGRATIONS);
    expect(createSqliteSettingsStore(db).get()).toEqual({
      language: null,
      projectsFolder: null,
      layout: null,
      quickAssignMs: 2500,
      sportscodeExport: null,
      tagsCsvExport: null,
      crashReports: false,
      autoUpdate: true,
    });

    expect(createSqliteSettingsStore(db).update({ language: 'de', projectsFolder: null })).toEqual({
      language: 'de',
      projectsFolder: null,
      layout: null,
      quickAssignMs: 2500,
      sportscodeExport: null,
      tagsCsvExport: null,
      crashReports: false,
      autoUpdate: true,
    });
    closeAppDatabase(db);

    db = openAppDatabase(file, MIGRATIONS);
    expect(createSqliteSettingsStore(db).get()).toEqual({
      language: 'de',
      projectsFolder: null,
      layout: null,
      quickAssignMs: 2500,
      sportscodeExport: null,
      tagsCsvExport: null,
      crashReports: false,
      autoUpdate: true,
    });
  });

  it('falls back to defaults for corrupt stored values', () => {
    db = openAppDatabase(join(dir, 'ofa.sqlite'), MIGRATIONS);
    db.$client
      .prepare("insert into app_settings (key, value, updated_at) values ('language', '{oops', 0)")
      .run();
    expect(createSqliteSettingsStore(db).get()).toEqual({
      language: null,
      projectsFolder: null,
      layout: null,
      quickAssignMs: 2500,
      sportscodeExport: null,
      tagsCsvExport: null,
      crashReports: false,
      autoUpdate: true,
    });
  });
});

describe('sqlite keymap store', () => {
  it('persists overrides across reopen and ignores unknown actions', () => {
    const file = join(dir, 'ofa.sqlite');
    db = openAppDatabase(file, MIGRATIONS);
    expect(createSqliteKeymapStore(db).get()).toEqual({});
    expect(createSqliteKeymapStore(db).set({ 'player.playPause': ['P'], ghost: ['X'] })).toEqual({
      'player.playPause': ['P'],
    });
    closeAppDatabase(db);

    db = openAppDatabase(file, MIGRATIONS);
    expect(createSqliteKeymapStore(db).get()).toEqual({ 'player.playPause': ['P'] });
    // Language settings stay independent of the keymap row.
    expect(createSqliteSettingsStore(db).get()).toEqual({
      language: null,
      projectsFolder: null,
      layout: null,
      quickAssignMs: 2500,
      sportscodeExport: null,
      tagsCsvExport: null,
      crashReports: false,
      autoUpdate: true,
    });
  });

  it('treats corrupt keymap JSON as empty overrides', () => {
    db = openAppDatabase(join(dir, 'ofa.sqlite'), MIGRATIONS);
    db.$client
      .prepare("insert into app_settings (key, value, updated_at) values ('keymap', '{oops', 0)")
      .run();
    expect(createSqliteKeymapStore(db).get()).toEqual({});
  });
});

describe('openAppDatabaseWithRecovery', () => {
  it('quarantines an unreadable file and starts fresh', () => {
    const file = join(dir, 'ofa.sqlite');
    writeFileSync(file, 'this is not a sqlite database, just garbage bytes '.repeat(200));

    const result = openAppDatabaseWithRecovery(file, MIGRATIONS, () => 42);
    db = result.db;

    expect(result.quarantinedTo).toBe(`${file}.corrupt-42`);
    expect(existsSync(`${file}.corrupt-42`)).toBe(true);
    expect(createSqliteSettingsStore(db).get()).toEqual({
      language: null,
      projectsFolder: null,
      layout: null,
      quickAssignMs: 2500,
      sportscodeExport: null,
      tagsCsvExport: null,
      crashReports: false,
      autoUpdate: true,
    });
  });

  it('rethrows errors that are not corruption (e.g. missing migrations)', () => {
    expect(() =>
      openAppDatabaseWithRecovery(join(dir, 'ofa.sqlite'), join(dir, 'no-migrations')),
    ).toThrow();
  });
});
