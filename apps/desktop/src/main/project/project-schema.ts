// SPDX-License-Identifier: GPL-3.0-only
// Per-project database (<Name>.ofa/project.sqlite). One project = one match (ADR 0010).
// Tags and milestones join here in later items; never edit an old migration.
import { PERIOD_MINUTES } from '@ofa/core';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

/** Exactly one row: who this project is. The id doubles as the ofa-media:// root id. */
export const projectInfo = sqliteTable('project_info', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  createdAt: integer('created_at', { mode: 'number' }).notNull(),
  /** App version that created the project, for support/diagnostics. */
  createdWith: text('created_with').notNull(),
  /**
   * SRC-2: skip the YouTube download rights confirm for this project
   * ("nicht mehr fragen"). 0 = ask every time.
   */
  youtubeSkipDownloadConfirm: integer('youtube_skip_download_confirm', { mode: 'boolean' })
    .notNull()
    .default(false),
  /** SYNC-5 length of a half. Here and not in match_snapshot: quick projects have no snapshot. */
  periodMinutes: integer('period_minutes', { mode: 'number' })
    .notNull()
    .default(PERIOD_MINUTES.default),
});

/**
 * Snapshot of the library match + squads at project creation (PRJ-3/5).
 * Lets the `.ofa` folder open complete on another PC without the app library DB.
 * Exactly one row per project.
 */
export const matchSnapshot = sqliteTable('match_snapshot', {
  /** Same id as the library `matches` row when created from the library. */
  matchId: text('match_id').primaryKey(),
  date: text('date').notNull(),
  competition: text('competition').notNull(),
  venue: text('venue').notNull(),
  notes: text('notes').notNull(),
  /** JSON TeamSnapshot for the home side. */
  homeTeam: text('home_team').notNull(),
  /** JSON TeamSnapshot for the away side. */
  awayTeam: text('away_team').notNull(),
  /** JSON PlayerSnapshot[] for the own team's squad at kick-off. */
  ownPlayers: text('own_players').notNull(),
});

/**
 * Local (and later remote) video angles for this match.
 * Copied files use a path relative to the project root (`media/…`); linked files store an
 * absolute path and are served via the exact-file allowlist on ofa-media://.
 */
export const videoSources = sqliteTable('video_sources', {
  id: text('id').primaryKey(),
  label: text('label').notNull(),
  /** Relative (`media/…`) when copied; absolute filesystem path when linked. */
  path: text('path').notNull(),
  /** 1 = file lives under the project `media/` folder. */
  copied: integer('copied', { mode: 'boolean' }).notNull(),
  durationMs: integer('duration_ms', { mode: 'number' }).notNull(),
  fpsNum: integer('fps_num', { mode: 'number' }).notNull(),
  fpsDen: integer('fps_den', { mode: 'number' }).notNull(),
  width: integer('width', { mode: 'number' }).notNull(),
  height: integer('height', { mode: 'number' }).notNull(),
  videoCodec: text('video_codec').notNull(),
  audioCodec: text('audio_codec'),
  createdAt: integer('created_at', { mode: 'number' }).notNull(),
  /**
   * SRC-3: Google Drive file id. With `path = ''` and `copied = false` the source streams from
   * Drive; once downloaded the row becomes local (`copied = true`) and keeps the id as origin.
   */
  driveFileId: text('drive_file_id'),
  /**
   * SRC-2: YouTube video id. With `path = ''` and `copied = false` the source plays in the
   * IFrame player; once downloaded the row becomes local and keeps the id as origin.
   */
  youtubeVideoId: text('youtube_video_id'),
  /** SYNC-2: `sourceTime = master − offsetMs` (ADR 0003). */
  offsetMs: integer('offset_ms', { mode: 'number' }).notNull().default(0),
  /** The main video. With no row marked, the oldest one is it (every project before M6). */
  isPrimary: integer('is_primary', { mode: 'boolean' }).notNull().default(false),
  /** The user aligned this angle; otherwise the offset is only assumed or estimated. */
  synced: integer('synced', { mode: 'boolean' }).notNull().default(false),
});

/**
 * Match tags (PRJ-6/7). One project = one match (ADR 0010); matchId still stored for
 * interop/export. Mutations commit in small transactions immediately (never lose a tag).
 */
export const tags = sqliteTable('tags', {
  id: text('id').primaryKey(),
  matchId: text('match_id').notNull(),
  categoryId: text('category_id').notNull(),
  startMs: integer('start_ms', { mode: 'number' }).notNull(),
  endMs: integer('end_ms', { mode: 'number' }).notNull(),
  /** JSON string[] of player ids. */
  playerIds: text('player_ids').notNull(),
  /** JSON string[] of label ids. */
  labelIds: text('label_ids').notNull(),
  /** good | neutral | bad | null encoded as SQL NULL. */
  rating: text('rating'),
  /** JSON {x,y} or null. */
  pitchPos: text('pitch_pos'),
  note: text('note').notNull(),
  /** Start/stop still open (TAG-2); fixed tags are always closed. */
  open: integer('open', { mode: 'boolean' }).notNull().default(false),
  createdAt: integer('created_at', { mode: 'number' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'number' }).notNull(),
  authorId: text('author_id').notNull(),
});

/** SYNC-4 milestones on the master timeline. */
export const milestones = sqliteTable('milestones', {
  id: text('id').primaryKey(),
  /** MILESTONE_TYPES in @ofa/core. */
  type: text('type').notNull(),
  tMs: integer('t_ms', { mode: 'number' }).notNull(),
  /** home | away; null for kick-offs and period ends. */
  team: text('team'),
  /** JSON string[] of player ids. */
  playerIds: text('player_ids').notNull(),
  createdAt: integer('created_at', { mode: 'number' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'number' }).notNull(),
});

/**
 * Active template document snapshot for this project (portable `.ofa` folder).
 * TAG-1 owns the user template library in the app DB; this row is the project copy.
 * Single row with id = 'active'.
 */
export const activeTemplateSnapshot = sqliteTable('active_template_snapshot', {
  id: text('id').primaryKey(),
  templateId: text('template_id').notNull(),
  /** JSON template document. */
  document: text('document').notNull(),
  updatedAt: integer('updated_at', { mode: 'number' }).notNull(),
});

/**
 * TAG-6 links between tags ("Kombis"). Deleted together with either endpoint tag; the tag
 * delete command restores them on undo.
 */
export const tagLinks = sqliteTable(
  'tag_links',
  {
    id: text('id').primaryKey(),
    fromTagId: text('from_tag_id').notNull(),
    toTagId: text('to_tag_id').notNull(),
    /** leads_to | part_of (TAG_LINK_KINDS in @ofa/core). */
    kind: text('kind').notNull(),
    createdAt: integer('created_at', { mode: 'number' }).notNull(),
  },
  (t) => [
    uniqueIndex('tag_links_from_to_kind_uq').on(t.fromTagId, t.toTagId, t.kind),
    index('tag_links_to_idx').on(t.toTagId),
  ],
);

/**
 * M5 LIVE-2/3: one row per local live recording. The full stream URL is a secret and never
 * stored here (it lives encrypted in the app's userData); only the masked `display_url`.
 * `state`: recording | stopped | finalized | failed. The source row points at
 * `recordings/<id>/index.m3u8` until the MP4 exists.
 */
export const liveRecordings = sqliteTable('live_recordings', {
  id: text('id').primaryKey(),
  sourceId: text('source_id').notNull().unique(),
  kind: text('kind').notNull(),
  displayUrl: text('display_url').notNull(),
  state: text('state').notNull(),
  startedAt: integer('started_at', { mode: 'number' }).notNull(),
  endedAt: integer('ended_at', { mode: 'number' }),
  /** Relative to the project root: `recordings/<id>`. */
  dir: text('dir').notNull(),
  error: text('error'),
});

/** LIVE-5: stretches without media. `at_ms` is media time, `lost_*` wall clock (null = open). */
export const recordingGaps = sqliteTable('recording_gaps', {
  id: text('id').primaryKey(),
  recordingId: text('recording_id').notNull(),
  atMs: integer('at_ms', { mode: 'number' }).notNull(),
  lostFrom: integer('lost_from', { mode: 'number' }).notNull(),
  lostUntil: integer('lost_until', { mode: 'number' }),
});
