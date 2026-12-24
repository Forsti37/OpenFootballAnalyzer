// SPDX-License-Identifier: GPL-3.0-only
// SYNC-4: milestones, saved at once and undoable.
import { isDeepStrictEqual } from 'node:util';
import { isPeriodMilestone, maxMilestonePlayers, type MatchSide, PERIOD_MINUTES } from '@ofa/core';
import {
  teamSnapshotSchema,
  type MilestoneCreate,
  type MilestoneDto,
  type MilestoneError,
  type MilestoneResult,
  type MilestoneState,
  type MilestoneUpdate,
  type TeamSnapshot,
} from '@ofa/ipc';
import { asc, eq } from 'drizzle-orm';
import { ulid } from 'ulid';
import type { HistoryService } from '../edit/history-service';
import { matchSnapshot, milestones, projectInfo } from './project-schema';
import type { ProjectService } from './project-service';

export interface MilestoneServiceOptions {
  projects: ProjectService;
  history: HistoryService;
  now?: () => number;
  newId?: () => string;
}

export interface MilestoneService {
  state(): MilestoneState;
  /** A period mark that exists already is moved: each one happens once per match. */
  create(input: MilestoneCreate): MilestoneResult;
  update(input: MilestoneUpdate): MilestoneResult;
  setPeriodMinutes(minutes: number): { ok: boolean };
  delete(id: string): { ok: boolean };
}

type ProjectDb = NonNullable<ReturnType<ProjectService['database']>>;
type Row = typeof milestones.$inferSelect;

export function milestoneRowToDto(row: Row): MilestoneDto {
  return {
    ...row,
    type: row.type as MilestoneDto['type'],
    team: row.team as MatchSide | null,
    playerIds: JSON.parse(row.playerIds) as string[],
  };
}
export function milestoneDtoToRow(milestone: MilestoneDto): Row {
  return { ...milestone, playerIds: JSON.stringify(milestone.playerIds) };
}

const periodMinutesOf = (db: ProjectDb): number =>
  db.select().from(projectInfo).get()?.periodMinutes ?? PERIOD_MINUTES.default;

const isValid = ({ type, team, playerIds }: MilestoneCreate): boolean =>
  isPeriodMilestone(type)
    ? team === null && playerIds.length === 0
    : team !== null &&
      playerIds.length <= maxMilestonePlayers(type) &&
      new Set(playerIds).size === playerIds.length;

const fail = (error: MilestoneError): MilestoneResult => ({ ok: false, error });

function parseTeam(raw: string | undefined): TeamSnapshot | null {
  if (raw === undefined) return null;
  try {
    return teamSnapshotSchema.safeParse(JSON.parse(raw)).data ?? null;
  } catch {
    return null;
  }
}

export function createMilestoneService(options: MilestoneServiceOptions): MilestoneService {
  const { projects, history } = options;
  const now = options.now ?? Date.now;
  const newId = options.newId ?? ulid;

  const gate = (): { ok: true; db: ProjectDb } | { ok: false; error: MilestoneError } => {
    const db = projects.database();
    if (!db) return { ok: false, error: 'no_project' };
    if (projects.current()?.readOnly) return { ok: false, error: 'read_only' };
    return { ok: true, db };
  };

  /** Null = the milestone does not exist in this state. */
  const write = (id: string, state: MilestoneDto | null): void => {
    const g = gate();
    // Undo/redo after the project was closed or locked by another PC: nothing to do.
    if (!g.ok) return;
    g.db.transaction((tx) => {
      tx.delete(milestones).where(eq(milestones.id, id)).run();
      if (state) tx.insert(milestones).values(milestoneDtoToRow(state)).run();
    });
  };
  const commit = (id: string, before: MilestoneDto | null, after: MilestoneDto | null): void => {
    write(id, after);
    history.push({
      undo: () => {
        write(id, before);
      },
      redo: () => {
        write(id, after);
      },
    });
  };

  const list = (db: ProjectDb): MilestoneDto[] =>
    db
      .select()
      .from(milestones)
      .orderBy(asc(milestones.tMs), asc(milestones.id))
      .all()
      .map(milestoneRowToDto);

  const change = (
    before: MilestoneDto,
    patch: Partial<Pick<MilestoneDto, 'tMs' | 'team' | 'playerIds'>>,
  ): MilestoneResult => {
    const after = { ...before, ...patch };
    if (!isValid(after)) return fail('invalid');
    // No undo step that does nothing.
    if (isDeepStrictEqual(before, after)) return { ok: true, milestone: before };
    after.updatedAt = now();
    commit(before.id, before, after);
    return { ok: true, milestone: after };
  };

  return {
    state: () => {
      const db = projects.database();
      if (!db) {
        const periodMinutes = PERIOD_MINUTES.default;
        return { milestones: [], home: null, away: null, ownSide: null, periodMinutes };
      }
      const snapshot = db.select().from(matchSnapshot).get();
      const [home, away] = [parseTeam(snapshot?.homeTeam), parseTeam(snapshot?.awayTeam)];
      const name = (team: TeamSnapshot | null) =>
        team && { name: team.name, shortName: team.shortName };
      return {
        milestones: list(db),
        home: name(home),
        away: name(away),
        ownSide: home?.kind === 'own' ? 'home' : away?.kind === 'own' ? 'away' : null,
        periodMinutes: periodMinutesOf(db),
      };
    },

    create: (input) => {
      const g = gate();
      if (!g.ok) return g;
      if (!isValid(input)) return fail('invalid');
      if (isPeriodMilestone(input.type)) {
        const existing = list(g.db).find((item) => item.type === input.type);
        if (existing) return change(existing, { tMs: input.tMs });
      }
      const at = now();
      const milestone: MilestoneDto = { id: newId(), ...input, createdAt: at, updatedAt: at };
      commit(milestone.id, null, milestone);
      return { ok: true, milestone };
    },

    update: ({ id, tMs, team, playerIds }) => {
      const g = gate();
      if (!g.ok) return g;
      const before = list(g.db).find((item) => item.id === id);
      if (!before) return fail('not_found');
      return change(before, {
        ...(tMs === undefined ? {} : { tMs }),
        ...(team === undefined ? {} : { team }),
        ...(playerIds === undefined ? {} : { playerIds }),
      });
    },

    setPeriodMinutes: (minutes) => {
      const g = gate();
      if (!g.ok) return { ok: false };
      const before = periodMinutesOf(g.db);
      if (before === minutes) return { ok: true };
      const set = (value: number): void => {
        const current = gate();
        if (current.ok) current.db.update(projectInfo).set({ periodMinutes: value }).run();
      };
      set(minutes);
      history.push({
        undo: () => {
          set(before);
        },
        redo: () => {
          set(minutes);
        },
      });
      return { ok: true };
    },

    delete: (id) => {
      const g = gate();
      if (!g.ok) return { ok: false };
      const before = list(g.db).find((item) => item.id === id);
      if (!before) return { ok: false };
      commit(id, before, null);
      return { ok: true };
    },
  };
}
