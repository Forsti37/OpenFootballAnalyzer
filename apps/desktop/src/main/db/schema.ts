// SPDX-License-Identifier: GPL-3.0-only
// App-wide database (userData/ofa.sqlite): settings (incl. keymap overrides), recent projects,
// library.
// Project data lives in each project's own project.sqlite (PRJ-1, M1).
import { PERIOD_MINUTES } from '@ofa/core';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const appSettings = sqliteTable('app_settings', {
  key: text('key').primaryKey(),
  /** JSON-encoded value, validated with the zod schema in @ofa/ipc on read. */
  value: text('value').notNull(),
  updatedAt: integer('updated_at', { mode: 'number' }).notNull(),
});

/** PRJ-1: projects opened on this PC, newest first. Paths are absolute and machine-local. */
export const recentProjects = sqliteTable('recent_projects', {
  path: text('path').primaryKey(),
  name: text('name').notNull(),
  openedAt: integer('opened_at', { mode: 'number' }).notNull(),
});

/** PRJ-4: own clubs/sides and opponents (name + short name + color only). */
export const teams = sqliteTable('teams', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  /** Max 4 characters (DESIGN.md match clock). */
  shortName: text('short_name').notNull(),
  /** User-chosen club colour (hex); not a design token. */
  color: text('color').notNull(),
  kind: text('kind', { enum: ['own', 'opponent'] }).notNull(),
  /** SYNC-5 length of a half; the default for new matches of an own team. */
  periodMinutes: integer('period_minutes', { mode: 'number' })
    .notNull()
    .default(PERIOD_MINUTES.default),
  createdAt: integer('created_at', { mode: 'number' }).notNull(),
});

/** PRJ-4/5: a season of an own team (opponents have no seasons). */
export const seasons = sqliteTable('seasons', {
  id: text('id').primaryKey(),
  teamId: text('team_id')
    .notNull()
    .references(() => teams.id),
  /** e.g. "2026/27" */
  label: text('label').notNull(),
  createdAt: integer('created_at', { mode: 'number' }).notNull(),
});

/** PRJ-5: squad players for an own team + season. */
export const players = sqliteTable('players', {
  id: text('id').primaryKey(),
  teamId: text('team_id')
    .notNull()
    .references(() => teams.id),
  seasonId: text('season_id')
    .notNull()
    .references(() => seasons.id),
  firstName: text('first_name').notNull(),
  lastName: text('last_name').notNull(),
  number: integer('number', { mode: 'number' }).notNull(),
  /** JSON array of Position ids (GK|CB|…). */
  positions: text('positions').notNull(),
  /** Local file path; never exported. */
  photo: text('photo'),
  createdAt: integer('created_at', { mode: 'number' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'number' }).notNull(),
});

/** PRJ-3: match index in the app library; project folder holds the snapshot + tags. */
export const matches = sqliteTable('matches', {
  id: text('id').primaryKey(),
  seasonId: text('season_id')
    .notNull()
    .references(() => seasons.id),
  /** Calendar date YYYY-MM-DD. */
  date: text('date').notNull(),
  homeTeamId: text('home_team_id')
    .notNull()
    .references(() => teams.id),
  awayTeamId: text('away_team_id')
    .notNull()
    .references(() => teams.id),
  competition: text('competition').notNull().default(''),
  venue: text('venue').notNull().default(''),
  notes: text('notes').notNull().default(''),
  /** Absolute path to the `<Name>.ofa` project folder on this machine. */
  projectPath: text('project_path').notNull(),
  createdAt: integer('created_at', { mode: 'number' }).notNull(),
});

/**
 * TAG-1: user + starter tag templates (library). Active snapshot lives in the project DB
 * so a copied `.ofa` folder stays self-contained on another PC.
 */
export const tagTemplates = sqliteTable('tag_templates', {
  id: text('id').primaryKey(),
  /** Full TagTemplate JSON (validated with @ofa/core). */
  document: text('document').notNull(),
  /** 1 = shipped starter (stable slug id); may be reset, not deleted. */
  builtin: integer('builtin', { mode: 'boolean' }).notNull(),
  createdAt: integer('created_at', { mode: 'number' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'number' }).notNull(),
});

/** TAG-8: named tag filters, reusable in every match (decided 2026-12-19). */
export const savedFilters = sqliteTable('saved_filters', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  /** TagFilter JSON (validated with @ofa/core tagFilterSchema on read and write). */
  filter: text('filter').notNull(),
  createdAt: integer('created_at', { mode: 'number' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'number' }).notNull(),
});
