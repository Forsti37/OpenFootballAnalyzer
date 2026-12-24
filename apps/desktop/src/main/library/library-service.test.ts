// SPDX-License-Identifier: GPL-3.0-only
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeAppDatabase, openAppDatabase, type AppDatabase } from '../db/open-database';
import { matchSnapshot, projectInfo } from '../project/project-schema';
import { createProjectService, type ProjectService } from '../project/project-service';
import { createRecentProjects } from '../project/recent-projects';
import { createLibraryService, type LibraryService } from './library-service';

const APP_MIGRATIONS = join(__dirname, '..', 'db', 'migrations');
const PROJECT_MIGRATIONS = join(__dirname, '..', 'project', 'migrations');

let dir: string;
let appDb: AppDatabase;
let projects: ProjectService;
let library: LibraryService;
let clock: number;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ofa-library-'));
  appDb = openAppDatabase(join(dir, 'ofa.sqlite'), APP_MIGRATIONS);
  clock = 1_800_000_000_000;
  projects = createProjectService({
    migrationsFolder: PROJECT_MIGRATIONS,
    recent: createRecentProjects(appDb, () => clock),
    instance: {
      instanceId: 'lib-test',
      host: 'LAPTOP',
      user: 'analyst',
      pid: 42,
      appVersion: '0.0.0-test',
    },
    isProcessAlive: () => true,
    now: () => clock,
  });
  library = createLibraryService({
    db: appDb,
    projects,
    projectsFolder: () => dir,
    now: () => clock,
  });
});

afterEach(() => {
  projects.close();
  closeAppDatabase(appDb);
  rmSync(dir, { recursive: true, force: true });
});

describe('library service', () => {
  it('runs the library migration tables', () => {
    const names = appDb.$client
      .prepare(
        "select name from sqlite_master where type = 'table' and name in ('teams','seasons','players','matches') order by name",
      )
      .all() as { name: string }[];
    expect(names.map((row) => row.name)).toEqual(['matches', 'players', 'seasons', 'teams']);
  });

  it('CRUD for own teams, seasons and squads; opponents have no seasons', () => {
    const own = library.createTeam({
      name: 'SV Österbach U14',
      shortName: 'ÖST',
      color: '#3d8bfd',
      kind: 'own',
    });
    expect(own.ok).toBe(true);
    if (!own.ok) return;

    const opponent = library.createTeam({
      name: 'FC Beispiel',
      shortName: 'DOR',
      color: '#ef4444',
      kind: 'opponent',
    });
    expect(opponent.ok).toBe(true);
    if (!opponent.ok) return;

    expect(library.createSeason({ teamId: opponent.team.id, label: '2026/27' })).toEqual({
      ok: false,
      error: 'not_own_team',
    });

    const season = library.createSeason({ teamId: own.team.id, label: '2026/27' });
    expect(season.ok).toBe(true);
    if (!season.ok) return;

    const player = library.createPlayer({
      seasonId: season.season.id,
      firstName: 'Max',
      lastName: 'Muster',
      number: 10,
      positions: ['AM', 'ST'],
    });
    expect(player.ok).toBe(true);
    if (!player.ok) return;
    expect(library.listPlayers(season.season.id)).toHaveLength(1);

    const replaced = library.replaceSquad({
      seasonId: season.season.id,
      players: [
        { firstName: 'Anna', lastName: 'Tor', number: 1, positions: ['GK'] },
        { firstName: 'Ben', lastName: 'Sturm', number: 9, positions: ['ST'] },
      ],
    });
    expect(replaced.ok).toBe(true);
    if (!replaced.ok) return;
    expect(replaced.players.map((row) => row.number)).toEqual([1, 9]);
    expect(library.listPlayers(season.season.id)).toHaveLength(2);

    expect(library.deleteTeam(own.team.id)).toEqual({ ok: false, error: 'has_dependencies' });
  });

  it('creates a match project with a team/player snapshot and supports search', () => {
    const own = library.createTeam({
      name: 'Kampfmannschaft',
      shortName: 'ÖST',
      color: '#3D8BFD',
      kind: 'own',
      periodMinutes: 40,
    });
    // The team changes its default later: new matches get the current one.
    if (own.ok) library.updateTeam({ id: own.team.id, periodMinutes: 35 });
    const opponent = library.createTeam({
      name: 'Rapid II',
      shortName: 'RAP',
      color: '#22C55E',
      kind: 'opponent',
    });
    if (!own.ok || !opponent.ok) throw new Error('team create failed');
    const season = library.createSeason({ teamId: own.team.id, label: '2026/27' });
    if (!season.ok) throw new Error('season create failed');
    library.replaceSquad({
      seasonId: season.season.id,
      players: [{ firstName: 'Max', lastName: 'Muster', number: 7, positions: ['W'] }],
    });

    const created = library.createMatch({
      seasonId: season.season.id,
      date: '2026-09-12',
      ownIsHome: true,
      opponentTeamId: opponent.team.id,
      competition: 'Gebietsliga',
      venue: 'Österbach',
      notes: '',
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.project.path.endsWith('.ofa')).toBe(true);
    expect(created.match.projectPath).toBe(created.project.path);

    const snapshot = projects.database()?.select().from(matchSnapshot).get();
    expect(snapshot?.matchId).toBe(created.match.id);
    expect(projects.database()?.select().from(projectInfo).get()?.periodMinutes).toBe(35);
    expect(JSON.parse(snapshot?.ownPlayers ?? '[]')).toEqual([
      expect.objectContaining({ number: 7, lastName: 'Muster', positions: ['W'] }),
    ]);

    const byOpponent = library.listMatches({ query: 'rapid' });
    expect(byOpponent).toHaveLength(1);
    expect(byOpponent[0]?.opponentName).toBe('Rapid II');

    const byCompetition = library.listMatches({
      seasonId: season.season.id,
      query: 'gebietsliga',
    });
    expect(byCompetition).toHaveLength(1);

    const byDate = library.listMatches({ query: '2026-09-12' });
    expect(byDate).toHaveLength(1);

    expect(library.listMatches({ query: 'nope' })).toHaveLength(0);
  });
});
