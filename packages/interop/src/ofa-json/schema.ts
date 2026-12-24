// SPDX-License-Identifier: GPL-3.0-only
// OFA project JSON (IO-4). Own schema: the file format is a stable contract and must not
// change just because an IPC DTO does. Unknown keys are stripped (forward tolerance).
import {
  MATCH_SIDES,
  MILESTONE_TYPES,
  TAG_LINK_KINDS,
  TAG_RATINGS,
  tagTemplateSchema,
  PERIOD_MINUTES,
} from '@ofa/core';
import { z } from 'zod';

export const OFA_FORMAT = 'ofa-project' as const;
export const OFA_SCHEMA_VERSION = 1 as const;

export const OFA_MAX_TAGS = 100_000;
export const OFA_MAX_LINKS = 200_000;
export const OFA_MAX_SOURCES = 64;
export const OFA_MAX_PLAYERS = 200;

const id = z.string().min(1).max(64);
const shortText = z.string().max(500);
const ms = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const timestamp = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

const positionIds = ['GK', 'CB', 'FB', 'DM', 'CM', 'AM', 'W', 'ST'] as const;
const hexColor = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'expected #RRGGBB');

export const ofaTeamSchema = z.object({
  id: z.string().max(64),
  name: z.string().max(120),
  shortName: z.string().max(8),
  color: hexColor,
  kind: z.enum(['own', 'opponent']),
});

export const ofaPlayerSchema = z.object({
  id: z.string().max(64),
  firstName: z.string().max(80),
  lastName: z.string().max(80),
  number: z.number().int().min(0).max(999),
  positions: z.array(z.enum(positionIds)).max(8),
});

export const ofaMatchSchema = z.object({
  id: id,
  date: shortText,
  competition: shortText,
  venue: shortText,
  notes: z.string().max(10_000),
  homeTeam: ofaTeamSchema,
  awayTeam: ofaTeamSchema,
  ownPlayers: z.array(ofaPlayerSchema).max(OFA_MAX_PLAYERS),
});

export const ofaPitchPosSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
});

export const ofaTagSchema = z.object({
  id,
  categoryId: z.string().min(1).max(64),
  startMs: ms,
  endMs: ms,
  playerIds: z.array(z.string().max(64)).max(OFA_MAX_PLAYERS),
  labelIds: z.array(z.string().max(64)).max(256),
  rating: z.enum(TAG_RATINGS).nullable(),
  pitchPos: ofaPitchPosSchema.nullable(),
  note: z.string().max(10_000),
  createdAt: timestamp,
  updatedAt: timestamp,
  authorId: z.string().max(64),
});

export const ofaTagLinkSchema = z.object({
  id,
  fromTagId: id,
  toTagId: id,
  kind: z.enum(TAG_LINK_KINDS),
  createdAt: timestamp,
});

/** Media info only — never a filesystem path. */
export const ofaSourceSchema = z.object({
  id,
  label: z.string().max(200),
  fileName: z.string().max(260),
  durationMs: ms,
  fps: z.object({
    num: z.number().int().min(1).max(1_000_000),
    den: z.number().int().min(1).max(1_000_000),
  }),
  width: z.number().int().min(0).max(100_000),
  height: z.number().int().min(0).max(100_000),
  videoCodec: z.string().max(64),
  audioCodec: z.string().max(64).nullable(),
  // Camera angles (M6). Optional without a version bump: files written before have none
  // (offset 0, not marked, not aligned) and older app versions strip unknown keys.
  /** sourceTime = master - offsetMs; 0 for the main video. */
  offsetMs: z.number().int().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER).optional(),
  isPrimary: z.boolean().optional(),
  /** False: the offset is only assumed or estimated. */
  synced: z.boolean().optional(),
});

export const OFA_MAX_MILESTONES = 1000;
export const ofaMilestoneSchema = z.object({
  id: z.string().min(1).max(100),
  type: z.enum(MILESTONE_TYPES),
  tMs: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  /** Null for kick-offs and period ends. */
  team: z.enum(MATCH_SIDES).nullable(),
  /** Scorer or carded player; for a substitution: out, in. */
  playerIds: z.array(z.string().min(1).max(100)).max(2),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
});

export const OFA_MAX_GAPS = 10_000;
export const ofaRecordingGapSchema = z.object({ atMs: ms, lostMs: ms });

export const ofaDocumentSchema = z
  .object({
    format: z.literal(OFA_FORMAT),
    schemaVersion: z.literal(OFA_SCHEMA_VERSION),
    exportedAt: z.iso.datetime(),
    app: z.object({ name: z.string().max(100), version: z.string().max(50) }),
    project: z.object({ name: z.string().max(200) }),
    match: ofaMatchSchema.nullable(),
    template: tagTemplateSchema,
    tags: z.array(ofaTagSchema).max(OFA_MAX_TAGS),
    tagLinks: z.array(ofaTagLinkSchema).max(OFA_MAX_LINKS),
    sources: z.array(ofaSourceSchema).max(OFA_MAX_SOURCES),
    /** M6. Optional without a version bump: files written before have none. */
    milestones: z.array(ofaMilestoneSchema).max(OFA_MAX_MILESTONES).optional(),
    /** Length of a half. */
    periodMinutes: z.number().int().min(PERIOD_MINUTES.min).max(PERIOD_MINUTES.max).optional(),
    /** Real time the main recording is missing at `atMs`; match time runs on across it. */
    recordingGaps: z.array(ofaRecordingGapSchema).max(OFA_MAX_GAPS).optional(),
  })
  .meta({
    title: 'OpenFootballAnalyzer project (OFA JSON v1)',
    description: 'Lossless export of one OFA match project: match, tag template, tags, links.',
  });

export type OfaTeam = z.infer<typeof ofaTeamSchema>;
export type OfaPlayer = z.infer<typeof ofaPlayerSchema>;
export type OfaMatch = z.infer<typeof ofaMatchSchema>;
export type OfaTag = z.infer<typeof ofaTagSchema>;
export type OfaTagLink = z.infer<typeof ofaTagLinkSchema>;
export type OfaSource = z.infer<typeof ofaSourceSchema>;
export type OfaRecordingGap = z.infer<typeof ofaRecordingGapSchema>;
export type OfaMilestone = z.infer<typeof ofaMilestoneSchema>;
export type OfaDocument = z.infer<typeof ofaDocumentSchema>;
