// SPDX-License-Identifier: GPL-3.0-only
// PRJ-3/4/5: app-DB library — teams, seasons, squads, matches (+ project snapshot on create).
import { PERIOD_MINUTES } from '@ofa/core';
import { and, asc, desc, eq } from 'drizzle-orm';
import type {
  DeleteResult,
  LibraryError,
  MatchCreate,
  MatchCreateResult,
  MatchListItem,
  Player,
  PlayerCreate,
  PlayerInput,
  PlayerResult,
  PlayersResult,
  PlayerSnapshot,
  PlayerUpdate,
  PositionId,
  ProjectResult,
  Season,
  SeasonCreate,
  SeasonResult,
  SeasonUpdate,
  SquadReplace,
  Team,
  TeamCreate,
  TeamResult,
  TeamSnapshot,
  TeamUpdate,
} from '@ofa/ipc';
import { ulid } from 'ulid';
import type { AppDatabase } from '../db/open-database';
import { matches, players, seasons, teams } from '../db/schema';
import { matchSnapshot, projectInfo } from '../project/project-schema';
import type { ProjectService } from '../project/project-service';

export interface LibraryServiceOptions {
  db: AppDatabase;
  projects: ProjectService;
  /** Folder for new match projects (settings or default). */
  projectsFolder: () => string;
  now?: () => number;
}

export interface LibraryService {
  listTeams(): Team[];
  createTeam(input: TeamCreate): TeamResult;
  updateTeam(input: TeamUpdate): TeamResult;
  deleteTeam(id: string): DeleteResult;

  listSeasons(teamId: string): Season[];
  createSeason(input: SeasonCreate): SeasonResult;
  updateSeason(input: SeasonUpdate): SeasonResult;
  deleteSeason(id: string): DeleteResult;

  listPlayers(seasonId: string): Player[];
  createPlayer(input: PlayerCreate): PlayerResult;
  updatePlayer(input: PlayerUpdate): PlayerResult;
  deletePlayer(id: string): DeleteResult;
  replaceSquad(input: SquadReplace): PlayersResult;

  listMatches(filter: {
    seasonId?: string | undefined;
    query?: string | undefined;
  }): MatchListItem[];
  createMatch(input: MatchCreate): MatchCreateResult;
  openMatch(id: string): ProjectResult;
  deleteMatch(id: string): DeleteResult;
}

function fail(error: LibraryError): { ok: false; error: LibraryError } {
  return { ok: false, error };
}

function parsePositions(raw: string): PositionId[] {
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) return [];
  const positions: PositionId[] = [];
  for (const value of parsed) {
    if (typeof value === 'string') positions.push(value as PositionId);
  }
  return positions;
}

function encodePositions(positions: PositionId[]): string {
  return JSON.stringify(positions);
}

function mapTeam(row: typeof teams.$inferSelect): Team {
  return {
    id: row.id,
    name: row.name,
    shortName: row.shortName,
    color: row.color,
    kind: row.kind,
    periodMinutes: row.periodMinutes,
    createdAt: row.createdAt,
  };
}

function mapSeason(row: typeof seasons.$inferSelect): Season {
  return {
    id: row.id,
    teamId: row.teamId,
    label: row.label,
    createdAt: row.createdAt,
  };
}

function mapPlayer(row: typeof players.$inferSelect): Player {
  return {
    id: row.id,
    teamId: row.teamId,
    seasonId: row.seasonId,
    firstName: row.firstName,
    lastName: row.lastName,
    number: row.number,
    positions: parsePositions(row.positions),
    photo: row.photo ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function teamSnapshotOf(team: Team): TeamSnapshot {
  return {
    id: team.id,
    name: team.name,
    shortName: team.shortName,
    color: team.color,
    kind: team.kind,
  };
}

function playerSnapshotOf(player: Player): PlayerSnapshot {
  return {
    id: player.id,
    firstName: player.firstName,
    lastName: player.lastName,
    number: player.number,
    positions: player.positions,
  };
}

function defaultProjectName(own: Team, opponent: Team, date: string): string {
  return `${own.shortName} vs ${opponent.shortName} ${date}`;
}

export function createLibraryService(options: LibraryServiceOptions): LibraryService {
  const { db, projects } = options;
  const now = options.now ?? Date.now;

  const getTeam = (id: string): Team | null => {
    const row = db.select().from(teams).where(eq(teams.id, id)).get();
    return row ? mapTeam(row) : null;
  };

  const getSeason = (id: string): Season | null => {
    const row = db.select().from(seasons).where(eq(seasons.id, id)).get();
    return row ? mapSeason(row) : null;
  };

  const insertPlayerRows = (season: Season, inputs: PlayerInput[], timestamp: number): Player[] => {
    const created: Player[] = [];
    for (const input of inputs) {
      const id = ulid();
      db.insert(players)
        .values({
          id,
          teamId: season.teamId,
          seasonId: season.id,
          firstName: input.firstName.trim(),
          lastName: input.lastName.trim(),
          number: input.number,
          positions: encodePositions(input.positions),
          photo: input.photo ?? null,
          createdAt: timestamp,
          updatedAt: timestamp,
        })
        .run();
      created.push({
        id,
        teamId: season.teamId,
        seasonId: season.id,
        firstName: input.firstName.trim(),
        lastName: input.lastName.trim(),
        number: input.number,
        positions: input.positions,
        photo: input.photo ?? null,
        createdAt: timestamp,
        updatedAt: timestamp,
      });
    }
    return created;
  };

  return {
    listTeams: () =>
      db.select().from(teams).orderBy(asc(teams.kind), asc(teams.name)).all().map(mapTeam),

    createTeam: (input) => {
      const timestamp = now();
      const team: Team = {
        id: ulid(),
        name: input.name.trim(),
        shortName: input.shortName.trim(),
        color: input.color.toUpperCase(),
        kind: input.kind,
        periodMinutes: input.periodMinutes ?? PERIOD_MINUTES.default,
        createdAt: timestamp,
      };
      db.insert(teams)
        .values({
          id: team.id,
          name: team.name,
          shortName: team.shortName,
          color: team.color,
          kind: team.kind,
          periodMinutes: team.periodMinutes,
          createdAt: team.createdAt,
        })
        .run();
      return { ok: true, team };
    },

    updateTeam: (input) => {
      const existing = getTeam(input.id);
      if (!existing) return fail('not_found');
      const next: Team = {
        ...existing,
        name: input.name?.trim() ?? existing.name,
        shortName: input.shortName?.trim() ?? existing.shortName,
        color: input.color?.toUpperCase() ?? existing.color,
        periodMinutes: input.periodMinutes ?? existing.periodMinutes,
      };
      db.update(teams)
        .set({
          name: next.name,
          shortName: next.shortName,
          color: next.color,
          periodMinutes: next.periodMinutes,
        })
        .where(eq(teams.id, input.id))
        .run();
      return { ok: true, team: next };
    },

    deleteTeam: (id) => {
      const existing = getTeam(id);
      if (!existing) return fail('not_found');
      const seasonCount = db.select().from(seasons).where(eq(seasons.teamId, id)).all().length;
      const asHome = db.select().from(matches).where(eq(matches.homeTeamId, id)).all().length;
      const asAway = db.select().from(matches).where(eq(matches.awayTeamId, id)).all().length;
      if (seasonCount > 0 || asHome > 0 || asAway > 0) return fail('has_dependencies');
      db.delete(teams).where(eq(teams.id, id)).run();
      return { ok: true };
    },

    listSeasons: (teamId) =>
      db
        .select()
        .from(seasons)
        .where(eq(seasons.teamId, teamId))
        .orderBy(desc(seasons.createdAt))
        .all()
        .map(mapSeason),

    createSeason: (input) => {
      const team = getTeam(input.teamId);
      if (!team) return fail('not_found');
      if (team.kind !== 'own') return fail('not_own_team');
      const season: Season = {
        id: ulid(),
        teamId: team.id,
        label: input.label.trim(),
        createdAt: now(),
      };
      db.insert(seasons)
        .values({
          id: season.id,
          teamId: season.teamId,
          label: season.label,
          createdAt: season.createdAt,
        })
        .run();
      return { ok: true, season };
    },

    updateSeason: (input) => {
      const existing = getSeason(input.id);
      if (!existing) return fail('not_found');
      const season: Season = { ...existing, label: input.label.trim() };
      db.update(seasons).set({ label: season.label }).where(eq(seasons.id, input.id)).run();
      return { ok: true, season };
    },

    deleteSeason: (id) => {
      const existing = getSeason(id);
      if (!existing) return fail('not_found');
      const playerCount = db.select().from(players).where(eq(players.seasonId, id)).all().length;
      const matchCount = db.select().from(matches).where(eq(matches.seasonId, id)).all().length;
      if (playerCount > 0 || matchCount > 0) return fail('has_dependencies');
      db.delete(seasons).where(eq(seasons.id, id)).run();
      return { ok: true };
    },

    listPlayers: (seasonId) =>
      db
        .select()
        .from(players)
        .where(eq(players.seasonId, seasonId))
        .orderBy(asc(players.number), asc(players.lastName))
        .all()
        .map(mapPlayer),

    createPlayer: (input) => {
      const season = getSeason(input.seasonId);
      if (!season) return fail('not_found');
      const team = getTeam(season.teamId);
      if (team?.kind !== 'own') return fail('not_own_team');
      const created = insertPlayerRows(season, [input], now());
      const player = created[0];
      if (!player) return fail('failed');
      return { ok: true, player };
    },

    updatePlayer: (input) => {
      const row = db.select().from(players).where(eq(players.id, input.id)).get();
      if (!row) return fail('not_found');
      const existing = mapPlayer(row);
      const next: Player = {
        ...existing,
        firstName: input.firstName?.trim() ?? existing.firstName,
        lastName: input.lastName?.trim() ?? existing.lastName,
        number: input.number ?? existing.number,
        positions: input.positions ?? existing.positions,
        photo: input.photo !== undefined ? input.photo : existing.photo,
        updatedAt: now(),
      };
      db.update(players)
        .set({
          firstName: next.firstName,
          lastName: next.lastName,
          number: next.number,
          positions: encodePositions(next.positions),
          photo: next.photo,
          updatedAt: next.updatedAt,
        })
        .where(eq(players.id, input.id))
        .run();
      return { ok: true, player: next };
    },

    deletePlayer: (id) => {
      const row = db.select().from(players).where(eq(players.id, id)).get();
      if (!row) return fail('not_found');
      db.delete(players).where(eq(players.id, id)).run();
      return { ok: true };
    },

    replaceSquad: (input) => {
      const season = getSeason(input.seasonId);
      if (!season) return fail('not_found');
      const team = getTeam(season.teamId);
      if (team?.kind !== 'own') return fail('not_own_team');
      const timestamp = now();
      const replaced = db.transaction(() => {
        db.delete(players).where(eq(players.seasonId, season.id)).run();
        return insertPlayerRows(season, input.players, timestamp);
      });
      return { ok: true, players: replaced };
    },

    listMatches: (filter) => {
      const teamRows = db.select().from(teams).all().map(mapTeam);
      const byId = new Map(teamRows.map((team) => [team.id, team]));
      const seasonRows = filter.seasonId
        ? db.select().from(seasons).where(eq(seasons.id, filter.seasonId)).all()
        : db.select().from(seasons).all();
      const seasonById = new Map(seasonRows.map((row) => [row.id, mapSeason(row)]));

      const matchRows = filter.seasonId
        ? db
            .select()
            .from(matches)
            .where(eq(matches.seasonId, filter.seasonId))
            .orderBy(desc(matches.date), desc(matches.createdAt))
            .all()
        : db.select().from(matches).orderBy(desc(matches.date), desc(matches.createdAt)).all();

      const query = filter.query?.trim().toLowerCase() ?? '';
      const items: MatchListItem[] = [];
      for (const row of matchRows) {
        const season = seasonById.get(row.seasonId);
        if (!season) continue;
        const home = byId.get(row.homeTeamId);
        const away = byId.get(row.awayTeamId);
        if (!home || !away) continue;
        const ownTeamId = season.teamId;
        const opponent = home.id === ownTeamId ? away : home;
        if (query) {
          const haystack =
            `${opponent.name} ${opponent.shortName} ${row.date} ${row.competition}`.toLowerCase();
          if (!haystack.includes(query)) continue;
        }
        items.push({
          id: row.id,
          seasonId: row.seasonId,
          date: row.date,
          homeTeamId: row.homeTeamId,
          awayTeamId: row.awayTeamId,
          competition: row.competition,
          venue: row.venue,
          notes: row.notes,
          projectPath: row.projectPath,
          createdAt: row.createdAt,
          homeTeamName: home.name,
          homeTeamShortName: home.shortName,
          awayTeamName: away.name,
          awayTeamShortName: away.shortName,
          ownTeamId,
          opponentTeamId: opponent.id,
          opponentName: opponent.name,
        });
      }
      return items;
    },

    createMatch: (input) => {
      const season = getSeason(input.seasonId);
      if (!season) return fail('not_found');
      const own = getTeam(season.teamId);
      if (own === null) return fail('not_found');
      if (own.kind !== 'own') return fail('not_own_team');
      const opponent = getTeam(input.opponentTeamId);
      if (!opponent) return fail('not_found');
      if (opponent.kind !== 'opponent') return fail('not_opponent');
      if (opponent.id === own.id) return fail('invalid');

      const homeTeamId = input.ownIsHome ? own.id : opponent.id;
      const awayTeamId = input.ownIsHome ? opponent.id : own.id;
      const named = input.projectName?.trim();
      const projectName =
        named !== undefined && named !== '' ? named : defaultProjectName(own, opponent, input.date);
      const created = projects.create(options.projectsFolder(), projectName);
      if (!created.ok) {
        return { ok: false, error: created.error };
      }

      const matchId = ulid();
      const timestamp = now();
      const squad = db
        .select()
        .from(players)
        .where(and(eq(players.seasonId, season.id), eq(players.teamId, own.id)))
        .all()
        .map(mapPlayer);

      const projectDb = projects.database();
      if (!projectDb) {
        return { ok: false, error: 'failed' };
      }
      try {
        projectDb.update(projectInfo).set({ periodMinutes: own.periodMinutes }).run();
        projectDb
          .insert(matchSnapshot)
          .values({
            matchId,
            date: input.date,
            competition: input.competition,
            venue: input.venue,
            notes: input.notes,
            homeTeam: JSON.stringify(teamSnapshotOf(input.ownIsHome ? own : opponent)),
            awayTeam: JSON.stringify(teamSnapshotOf(input.ownIsHome ? opponent : own)),
            ownPlayers: JSON.stringify(squad.map(playerSnapshotOf)),
          })
          .run();

        db.insert(matches)
          .values({
            id: matchId,
            seasonId: season.id,
            date: input.date,
            homeTeamId,
            awayTeamId,
            competition: input.competition,
            venue: input.venue,
            notes: input.notes,
            projectPath: created.project.path,
            createdAt: timestamp,
          })
          .run();
      } catch (error) {
        console.error('Creating match library row / snapshot failed', error);
        return { ok: false, error: 'failed' };
      }

      return {
        ok: true,
        match: {
          id: matchId,
          seasonId: season.id,
          date: input.date,
          homeTeamId,
          awayTeamId,
          competition: input.competition,
          venue: input.venue,
          notes: input.notes,
          projectPath: created.project.path,
          createdAt: timestamp,
        },
        project: created.project,
      };
    },

    openMatch: (id) => {
      const row = db.select().from(matches).where(eq(matches.id, id)).get();
      if (!row) return { ok: false, error: 'not_found' };
      return projects.open(row.projectPath);
    },

    deleteMatch: (id) => {
      const row = db.select().from(matches).where(eq(matches.id, id)).get();
      if (!row) return fail('not_found');
      db.delete(matches).where(eq(matches.id, id)).run();
      return { ok: true };
    },
  };
}
