// SPDX-License-Identifier: GPL-3.0-only
// PRJ-3/4/5: teams, seasons, squads and matches living in the app library DB.
import { PERIOD_MINUTES } from '@ofa/core';
import { z } from 'zod';

/** Must match `@ofa/core` POSITIONS (kept here so ipc stays free of a core dependency). */
export const POSITION_IDS = ['GK', 'CB', 'FB', 'DM', 'CM', 'AM', 'W', 'ST'] as const;
export const positionIdSchema = z.enum(POSITION_IDS);
export type PositionId = z.infer<typeof positionIdSchema>;

export const teamKindSchema = z.enum(['own', 'opponent']);
export type TeamKind = z.infer<typeof teamKindSchema>;

/** Club colour as #RRGGBB (user data, not a design token). */
export const teamColorSchema = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'expected #RRGGBB');

/** SYNC-5: length of a half. */
export const periodMinutesSchema = z.number().int().min(PERIOD_MINUTES.min).max(PERIOD_MINUTES.max);

export const teamSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(120),
  shortName: z.string().min(1).max(4),
  color: teamColorSchema,
  kind: teamKindSchema,
  periodMinutes: periodMinutesSchema,
  createdAt: z.number().int(),
});
export type Team = z.infer<typeof teamSchema>;

export const teamCreateSchema = z
  .object({
    name: z.string().min(1).max(120),
    shortName: z.string().min(1).max(4),
    color: teamColorSchema,
    kind: teamKindSchema,
    periodMinutes: periodMinutesSchema.optional(),
  })
  .strict();
export type TeamCreate = z.infer<typeof teamCreateSchema>;

export const teamUpdateSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1).max(120).optional(),
    shortName: z.string().min(1).max(4).optional(),
    color: teamColorSchema.optional(),
    periodMinutes: periodMinutesSchema.optional(),
  })
  .strict();
export type TeamUpdate = z.infer<typeof teamUpdateSchema>;

export const seasonSchema = z.object({
  id: z.string().min(1),
  teamId: z.string().min(1),
  label: z.string().min(1).max(40),
  createdAt: z.number().int(),
});
export type Season = z.infer<typeof seasonSchema>;

export const seasonCreateSchema = z
  .object({
    teamId: z.string().min(1),
    label: z.string().min(1).max(40),
  })
  .strict();
export type SeasonCreate = z.infer<typeof seasonCreateSchema>;

export const seasonUpdateSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().min(1).max(40),
  })
  .strict();
export type SeasonUpdate = z.infer<typeof seasonUpdateSchema>;

export const playerSchema = z.object({
  id: z.string().min(1),
  teamId: z.string().min(1),
  seasonId: z.string().min(1),
  firstName: z.string().min(1).max(80),
  lastName: z.string().min(1).max(80),
  number: z.number().int().min(0).max(99),
  positions: z.array(positionIdSchema).min(1),
  photo: z.string().nullable(),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
});
export type Player = z.infer<typeof playerSchema>;

export const playerInputSchema = z
  .object({
    firstName: z.string().min(1).max(80),
    lastName: z.string().min(1).max(80),
    number: z.number().int().min(0).max(99),
    positions: z.array(positionIdSchema).min(1),
    photo: z.string().nullable().optional(),
  })
  .strict();
export type PlayerInput = z.infer<typeof playerInputSchema>;

export const playerCreateSchema = playerInputSchema
  .extend({ seasonId: z.string().min(1) })
  .strict();
export type PlayerCreate = z.infer<typeof playerCreateSchema>;

export const playerUpdateSchema = z
  .object({
    id: z.string().min(1),
    firstName: z.string().min(1).max(80).optional(),
    lastName: z.string().min(1).max(80).optional(),
    number: z.number().int().min(0).max(99).optional(),
    positions: z.array(positionIdSchema).min(1).optional(),
    photo: z.string().nullable().optional(),
  })
  .strict();
export type PlayerUpdate = z.infer<typeof playerUpdateSchema>;

export const squadReplaceSchema = z
  .object({
    seasonId: z.string().min(1),
    players: z.array(playerInputSchema),
  })
  .strict();
export type SquadReplace = z.infer<typeof squadReplaceSchema>;

/** Calendar date of the match (local), not a timeline timestamp. */
export const matchDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const matchSchema = z.object({
  id: z.string().min(1),
  seasonId: z.string().min(1),
  date: matchDateSchema,
  homeTeamId: z.string().min(1),
  awayTeamId: z.string().min(1),
  competition: z.string().max(120),
  venue: z.string().max(120),
  notes: z.string().max(2000),
  projectPath: z.string().min(1),
  createdAt: z.number().int(),
});
export type Match = z.infer<typeof matchSchema>;

/** Match plus resolved team names for library lists / search. */
export const matchListItemSchema = matchSchema.extend({
  homeTeamName: z.string(),
  homeTeamShortName: z.string(),
  awayTeamName: z.string(),
  awayTeamShortName: z.string(),
  ownTeamId: z.string(),
  opponentTeamId: z.string(),
  opponentName: z.string(),
});
export type MatchListItem = z.infer<typeof matchListItemSchema>;

export const matchCreateSchema = z
  .object({
    seasonId: z.string().min(1),
    date: matchDateSchema,
    /** true = own team is home. */
    ownIsHome: z.boolean(),
    opponentTeamId: z.string().min(1),
    competition: z.string().max(120).default(''),
    venue: z.string().max(120).default(''),
    notes: z.string().max(2000).default(''),
    /** Optional override; otherwise derived from short names + date. */
    projectName: z.string().min(1).max(200).optional(),
  })
  .strict();
export type MatchCreate = z.infer<typeof matchCreateSchema>;

export const matchSearchSchema = z
  .object({
    seasonId: z.string().min(1).optional(),
    /** Case-insensitive substring over opponent name, date or competition. */
    query: z.string().max(200).optional(),
  })
  .strict();
export type MatchSearch = z.infer<typeof matchSearchSchema>;

export const LIBRARY_ERRORS = [
  'not_found',
  'invalid',
  'not_own_team',
  'not_opponent',
  'has_dependencies',
  'failed',
] as const;
export const libraryErrorSchema = z.enum(LIBRARY_ERRORS);
export type LibraryError = z.infer<typeof libraryErrorSchema>;

export const teamResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), team: teamSchema }),
  z.object({ ok: z.literal(false), error: libraryErrorSchema }),
]);
export type TeamResult = z.infer<typeof teamResultSchema>;

export const seasonResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), season: seasonSchema }),
  z.object({ ok: z.literal(false), error: libraryErrorSchema }),
]);
export type SeasonResult = z.infer<typeof seasonResultSchema>;

export const playerResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), player: playerSchema }),
  z.object({ ok: z.literal(false), error: libraryErrorSchema }),
]);
export type PlayerResult = z.infer<typeof playerResultSchema>;

export const playersResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), players: z.array(playerSchema) }),
  z.object({ ok: z.literal(false), error: libraryErrorSchema }),
]);
export type PlayersResult = z.infer<typeof playersResultSchema>;

export const matchResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), match: matchSchema }),
  z.object({ ok: z.literal(false), error: libraryErrorSchema }),
]);
export type MatchResult = z.infer<typeof matchResultSchema>;

/** New match also opens the project (snapshot written into project.sqlite). */
export const matchCreateResultSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    match: matchSchema,
    project: z.object({
      id: z.string(),
      name: z.string(),
      path: z.string(),
      readOnly: z.boolean(),
      lockHolder: z
        .object({
          host: z.string(),
          user: z.string(),
          heartbeatAt: z.number().int(),
        })
        .nullable(),
    }),
  }),
  z.object({
    ok: z.literal(false),
    error: z.union([
      libraryErrorSchema,
      z.enum(['invalid_name', 'exists', 'not_found', 'not_a_project', 'failed']),
    ]),
  }),
]);
export type MatchCreateResult = z.infer<typeof matchCreateResultSchema>;

export const deleteResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), error: libraryErrorSchema }),
]);
export type DeleteResult = z.infer<typeof deleteResultSchema>;

/** Compact team copy stored inside a project snapshot. */
export const teamSnapshotSchema = z.object({
  id: z.string(),
  name: z.string(),
  shortName: z.string(),
  color: teamColorSchema,
  kind: teamKindSchema,
});
export type TeamSnapshot = z.infer<typeof teamSnapshotSchema>;

export const playerSnapshotSchema = z.object({
  id: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  number: z.number().int(),
  positions: z.array(positionIdSchema),
});
export type PlayerSnapshot = z.infer<typeof playerSnapshotSchema>;
