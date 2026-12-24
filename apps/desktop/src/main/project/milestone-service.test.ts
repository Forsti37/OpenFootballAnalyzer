// SPDX-License-Identifier: GPL-3.0-only
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeAppDatabase, openAppDatabase, type AppDatabase } from '../db/open-database';
import { createHistoryService, type HistoryService } from '../edit/history-service';
import { createMilestoneService, type MilestoneService } from './milestone-service';
import { matchSnapshot } from './project-schema';
import { createProjectService, type ProjectService } from './project-service';
import { createRecentProjects } from './recent-projects';

describe('milestone service (SYNC-4)', () => {
  let root: string;
  let appDb: AppDatabase;
  let projects: ProjectService;
  let history: HistoryService;
  let service: MilestoneService;
  let clock: number;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'ofa-milestones-'));
    appDb = openAppDatabase(join(root, 'app.sqlite'), join(__dirname, '..', 'db', 'migrations'));
    projects = createProjectService({
      migrationsFolder: join(__dirname, 'migrations'),
      recent: createRecentProjects(appDb),
      instance: { instanceId: 't', host: 'h', user: 'u', pid: process.pid, appVersion: '0' },
      isProcessAlive: () => false,
    });
    projects.create(root, 'Match');
    history = createHistoryService();
    clock = 1000;
    service = createMilestoneService({ projects, history, now: () => clock++ });
  });
  afterEach(() => {
    projects.close();
    closeAppDatabase(appDb);
    rmSync(root, { recursive: true, force: true });
  });

  const marks = () =>
    service
      .state()
      .milestones.map(({ type, tMs, team, playerIds }) => [type, tMs, team, ...playerIds]);
  const kickoff = (tMs: number) =>
    service.create({ type: 'kickoff_1h', tMs, team: null, playerIds: [] });
  const goal = (tMs: number, playerIds: string[] = []) =>
    service.create({ type: 'goal', tMs, team: 'home', playerIds });

  it('saves, sorts by time, and undoes and redoes every change', () => {
    const scored = goal(60_000, ['p9']);
    kickoff(5_000);
    expect(marks()).toEqual([
      ['kickoff_1h', 5_000, null],
      ['goal', 60_000, 'home', 'p9'],
    ]);
    if (!scored.ok) throw new Error(scored.error);
    const { id } = scored.milestone;
    service.update({ id, tMs: 61_000, team: 'away', playerIds: [] });
    expect(marks()[1]).toEqual(['goal', 61_000, 'away']);
    history.undo();
    expect(marks()[1]).toEqual(['goal', 60_000, 'home', 'p9']);
    service.delete(id);
    expect(marks()).toHaveLength(1);
    history.undo();
    expect(marks()[1]).toEqual(['goal', 60_000, 'home', 'p9']);
    history.undo();
    history.undo();
    expect(marks()).toEqual([]);
    history.redo();
    expect(marks()).toEqual([['goal', 60_000, 'home', 'p9']]);
  });

  it('moves a period mark that is already set, as one undo step', () => {
    kickoff(5_000);
    kickoff(8_000);
    expect(marks()).toEqual([['kickoff_1h', 8_000, null]]);
    history.undo();
    expect(marks()).toEqual([['kickoff_1h', 5_000, null]]);
    goal(1);
    goal(1);
    expect(marks()).toHaveLength(3);
  });

  it('adds no undo step when nothing changes', () => {
    const mark = kickoff(0);
    if (!mark.ok) throw new Error(mark.error);
    expect(service.update({ id: mark.milestone.id, tMs: 0 }).ok).toBe(true);
    history.undo();
    expect(marks()).toEqual([]);
  });

  it('keeps the length of a half with the match, undoable', () => {
    expect(service.state().periodMinutes).toBe(45);
    expect(service.setPeriodMinutes(35)).toEqual({ ok: true });
    expect(service.setPeriodMinutes(35)).toEqual({ ok: true });
    expect(service.state().periodMinutes).toBe(35);
    history.undo();
    expect(service.state().periodMinutes).toBe(45);
    history.redo();
    expect(service.state().periodMinutes).toBe(35);
    projects.close();
    expect(service.setPeriodMinutes(40)).toEqual({ ok: false });
  });

  it('survives closing the project', () => {
    kickoff(5_000);
    const path = projects.current()?.path ?? '';
    projects.close();
    expect(service.state().milestones).toEqual([]);
    projects.open(path);
    expect(marks()).toEqual([['kickoff_1h', 5_000, null]]);
  });

  it('refuses what does not fit together', () => {
    const invalid = { ok: false, error: 'invalid' };
    expect(service.create({ type: 'goal', tMs: 1, team: null, playerIds: [] })).toEqual(invalid);
    expect(service.create({ type: 'end_1h', tMs: 1, team: 'home', playerIds: [] })).toEqual(
      invalid,
    );
    expect(goal(1, ['a', 'b'])).toEqual(invalid);
    expect(
      service.create({ type: 'substitution', tMs: 1, team: 'home', playerIds: ['a', 'a'] }),
    ).toEqual(invalid);
    const mark = kickoff(1);
    if (!mark.ok) throw new Error(mark.error);
    expect(service.update({ id: mark.milestone.id, team: 'home' })).toEqual(invalid);
    expect(service.update({ id: 'nope', tMs: 1 })).toEqual({ ok: false, error: 'not_found' });
    expect(service.delete('nope')).toEqual({ ok: false });
    projects.close();
    expect(goal(1)).toEqual({ ok: false, error: 'no_project' });
  });

  it('knows the teams and the own side from the match snapshot', () => {
    expect(service.state()).toMatchObject({ home: null, away: null, ownSide: null });
    const team = (name: string, kind: string) =>
      JSON.stringify({ id: name, name, shortName: name.slice(0, 3), color: '#112233', kind });
    projects
      .database()
      ?.insert(matchSnapshot)
      .values({
        matchId: 'm',
        date: '2026-01-01',
        competition: '',
        venue: '',
        notes: '',
        homeTeam: team('Rivals', 'opponent'),
        awayTeam: team('Own Club', 'own'),
        ownPlayers: '[]',
      })
      .run();
    expect(service.state()).toMatchObject({
      home: { name: 'Rivals', shortName: 'Riv' },
      away: { name: 'Own Club' },
      ownSide: 'away',
    });
  });
});
