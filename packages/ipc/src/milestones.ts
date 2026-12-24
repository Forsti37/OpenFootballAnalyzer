// SPDX-License-Identifier: GPL-3.0-only
// SYNC-4 milestone DTOs.
import { MATCH_SIDES, MILESTONE_TYPES } from '@ofa/core';
import { z } from 'zod';
import { periodMinutesSchema } from './library';

export const milestoneTypeSchema = z.enum(MILESTONE_TYPES);
export const matchSideSchema = z.enum(MATCH_SIDES);
const timeSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const playerIdsSchema = z.array(z.string().min(1).max(100)).max(2);

export const milestoneSchema = z
  .object({
    id: z.string().min(1),
    type: milestoneTypeSchema,
    /** Master timeline (ADR 0003). */
    tMs: timeSchema,
    /** Null for kick-offs and period ends. */
    team: matchSideSchema.nullable(),
    /** Scorer or carded player; for a substitution: out, in. Empty = not known. */
    playerIds: playerIdsSchema,
    createdAt: z.number().int(),
    updatedAt: z.number().int(),
  })
  .strict();
export type MilestoneDto = z.infer<typeof milestoneSchema>;

export const milestoneCreateSchema = milestoneSchema.pick({
  type: true,
  tMs: true,
  team: true,
  playerIds: true,
});
export type MilestoneCreate = z.infer<typeof milestoneCreateSchema>;

export const milestoneUpdateSchema = z
  .object({
    id: z.string().min(1),
    tMs: timeSchema.optional(),
    team: matchSideSchema.optional(),
    playerIds: playerIdsSchema.optional(),
  })
  .strict();
export type MilestoneUpdate = z.infer<typeof milestoneUpdateSchema>;

const matchTeamSchema = z.object({ name: z.string(), shortName: z.string() });
/** Everything the milestone menu needs; the teams are null without a library match. */
export const milestoneStateSchema = z.object({
  milestones: z.array(milestoneSchema),
  home: matchTeamSchema.nullable(),
  away: matchTeamSchema.nullable(),
  /** The side whose squad is known. */
  ownSide: matchSideSchema.nullable(),
  periodMinutes: periodMinutesSchema,
});
export type MilestoneState = z.infer<typeof milestoneStateSchema>;

export const milestoneErrorSchema = z.enum(['no_project', 'read_only', 'not_found', 'invalid']);
export type MilestoneError = z.infer<typeof milestoneErrorSchema>;

export const milestoneResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), milestone: milestoneSchema }),
  z.object({ ok: z.literal(false), error: milestoneErrorSchema }),
]);
export type MilestoneResult = z.infer<typeof milestoneResultSchema>;
