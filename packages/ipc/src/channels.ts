// SPDX-License-Identifier: GPL-3.0-only
// Every IPC channel of the app. Add new ones here, then expose them in preload (window.ofa).
import { MATRIX_COLUMN_AXES, MATRIX_ROW_AXES } from '@ofa/core';
import { z } from 'zod';
import { defineChannel } from './define-channel';
import { jobProgressEventSchema } from './jobs';
import {
  deleteResultSchema,
  matchCreateResultSchema,
  matchCreateSchema,
  matchListItemSchema,
  matchSearchSchema,
  playerCreateSchema,
  playerResultSchema,
  playerSchema,
  playerSnapshotSchema,
  playersResultSchema,
  playerUpdateSchema,
  seasonCreateSchema,
  seasonResultSchema,
  seasonSchema,
  seasonUpdateSchema,
  squadReplaceSchema,
  teamCreateSchema,
  teamResultSchema,
  teamSchema,
  teamUpdateSchema,
  periodMinutesSchema,
} from './library';
import {
  angleResultSchema,
  angleUpdateSchema,
  sourceImportRequestSchema,
  sourceImportResultSchema,
  videoSourceSchema,
} from './sources';
import { editHistoryStateSchema, editRedoResultSchema, editUndoResultSchema } from './edit';
import {
  tagCreateSchema,
  tagDeleteResultSchema,
  tagResultSchema,
  tagSchema,
  tagUpdateSchema,
} from './tags';
import {
  milestoneCreateSchema,
  milestoneResultSchema,
  milestoneStateSchema,
  milestoneUpdateSchema,
} from './milestones';
import {
  tagLinkCreateSchema,
  tagLinkDeleteResultSchema,
  tagLinkResultSchema,
  tagLinkSchema,
} from './tag-links';
import {
  activeTemplateResultSchema,
  activeTemplateSetSchema,
  activeTemplateSnapshotSchema,
  tagTemplateSchema,
  templateDeleteResultSchema,
  templateExportResultSchema,
  templateImportSchema,
  templateResultSchema,
  templateSummarySchema,
  templateUpsertSchema,
} from './templates';
import { savedFilterSaveSchema, savedFilterSchema } from './filters';
import {
  INTEROP_IMPORT_ERRORS,
  INTEROP_IMPORT_SPORTSCODE_ERRORS,
  interopExportOfaResultSchema,
  interopExportSportscodeSchema,
  interopExportTagsCsvSchema,
  interopImportReportSchema,
  interopSportscodeImportReportSchema,
  sportscodeExportSettingsSchema,
  tagsCsvExportSettingsSchema,
} from './interop';
import {
  driveSetClientSchema,
  drivePickResultSchema,
  driveStatusSchema,
  sourceDownloadRequestSchema,
  sourceDownloadResultSchema,
} from './drive';
import {
  youtubeAddRequestSchema,
  youtubeAddResultSchema,
  youtubeRemoteMetaResultSchema,
  youtubeRemoteMetaSchema,
  youtubeRightsSkipSchema,
} from './youtube';
import {
  liveDeleteSegmentsResultSchema,
  liveRecoverRequestSchema,
  liveRecoverResultSchema,
  liveSourceRequestSchema,
  liveStartRequestSchema,
  liveStartResultSchema,
  liveStatusSchema,
  liveStopResultSchema,
} from './live';
import {
  webstreamOpenRequestSchema,
  webstreamOpenResultSchema,
  webstreamRecordRequestSchema,
  webstreamRecordResultSchema,
  webstreamStatusSchema,
} from './webstream';
import {
  windowCaptureListSchema,
  windowCaptureStartRequestSchema,
  windowCaptureStartResultSchema,
} from './window-capture';
import { updateStatusSchema } from './update';
import { crashReportSchema, diagnosticsExportResultSchema } from './diagnostics';
import { statsExportCsvResultSchema, statsExportCsvSchema } from './stats';
export const SUPPORTED_LANGUAGES = ['de', 'en'] as const;
export const languageSchema = z.enum(SUPPORTED_LANGUAGES);
export type Language = z.infer<typeof languageSchema>;

export const appInfoSchema = z.object({
  name: z.string(),
  version: z.string(),
  /** OS UI locale, e.g. "de-AT"; used for the default language (SYS-1). */
  osLocale: z.string(),
  /** Where new projects go while the user has not chosen a folder (Documents\OpenFootballAnalyzer). */
  defaultProjectsFolder: z.string(),
});
export type AppInfo = z.infer<typeof appInfoSchema>;

/** Panel id → size (% of group) as produced by react-resizable-panels. */
export const panelLayoutSchema = z.record(z.string().min(1), z.number());
export type PanelLayout = z.infer<typeof panelLayoutSchema>;

/** Persisted workspace chrome (DESIGN.md §3). null in settings = factory defaults. */
export const TAG_LIST_COLUMNS = ['players', 'rating', 'labels', 'note'] as const;
export type TagListColumn = (typeof TAG_LIST_COLUMNS)[number];

export const workspaceLayoutSchema = z
  .object({
    /** Library | video | side column. */
    main: panelLayoutSchema.optional(),
    /** Tag panel | inspector. */
    side: panelLayoutSchema.optional(),
    /** Main row | dock (transport + timeline). */
    outer: panelLayoutSchema.optional(),
    /** Transport | timeline. */
    dock: panelLayoutSchema.optional(),
    /** F11: video + tag panel + mini timeline only. */
    focusMode: z.boolean().optional(),
    /** Left panel tab (TAG-7). */
    sideTab: z.enum(['library', 'tags', 'stats']).optional(),
    /** TAG-9 matrix axes (view preference). */
    statsRows: z.enum(MATRIX_ROW_AXES).optional(),
    statsColumns: z.enum(MATRIX_COLUMN_AXES).optional(),
    /** SYNC-5 overlay parts over the video; shown unless switched off. */
    clockOverlay: z.boolean().optional(),
    scoreOverlay: z.boolean().optional(),
    /** Optional tag-list columns shown (TAG-7 column chooser); time/category always show. */
    tagListColumns: z.array(z.enum(TAG_LIST_COLUMNS)).max(TAG_LIST_COLUMNS.length).optional(),
  })
  .strict();
export type WorkspaceLayout = z.infer<typeof workspaceLayoutSchema>;

/** TAG-3 quick-assign window length (ms). SPEC default 2500. */
export const QUICK_ASSIGN_MS_MIN = 500;
export const QUICK_ASSIGN_MS_MAX = 15_000;
export const QUICK_ASSIGN_MS_DEFAULT = 2500;

export const appSettingsSchema = z.object({
  /** null = follow the OS language. */
  language: languageSchema.nullable(),
  /** Absolute folder for new projects; null = AppInfo.defaultProjectsFolder. */
  projectsFolder: z.string().nullable(),
  /** null = default panel sizes and focusMode off. */
  layout: workspaceLayoutSchema.nullable(),
  /** Quick-assign window after creating/closing a tag (TAG-3). */
  quickAssignMs: z.number().int().min(QUICK_ASSIGN_MS_MIN).max(QUICK_ASSIGN_MS_MAX),
  /** Last Sportscode XML export dialog choices (IO-1); null = dialog defaults. */
  sportscodeExport: sportscodeExportSettingsSchema.nullable(),
  /** Last tag-CSV export dialog choices (IO-3); null = dialog defaults. */
  tagsCsvExport: tagsCsvExportSettingsSchema.nullable(),
  /** SYS-4: keep a report of a crash for the next start. Off unless the user agrees. */
  crashReports: z.boolean(),
  /** SYS-3: look for updates, download them and install on quit. */
  autoUpdate: z.boolean(),
});
export type AppSettings = z.infer<typeof appSettingsSchema>;

/**
 * What the renderer may change directly. Paths are not in here: they are only ever set from a
 * native dialog in main, so a compromised renderer cannot point the app at arbitrary folders.
 */
export const appSettingsPatchSchema = appSettingsSchema
  .omit({ projectsFolder: true })
  .partial()
  .strict();
export type AppSettingsPatch = z.infer<typeof appSettingsPatchSchema>;

export const DEFAULT_APP_SETTINGS: AppSettings = {
  language: null,
  projectsFolder: null,
  layout: null,
  quickAssignMs: QUICK_ASSIGN_MS_DEFAULT,
  sportscodeExport: null,
  tagsCsvExport: null,
  crashReports: false,
  autoUpdate: true,
};

// --- Projects (PRJ-1/2) ---------------------------------------------------------------------

export const projectLockHolderSchema = z.object({
  host: z.string(),
  user: z.string(),
  heartbeatAt: z.number().int(),
});
export type ProjectLockHolder = z.infer<typeof projectLockHolderSchema>;

export const projectStateSchema = z.object({
  id: z.string(),
  name: z.string(),
  path: z.string(),
  /** Another live instance holds the lock; nothing may be written. */
  readOnly: z.boolean(),
  lockHolder: projectLockHolderSchema.nullable(),
});
export type ProjectState = z.infer<typeof projectStateSchema>;

export const interopImportOfaResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), project: projectStateSchema, report: interopImportReportSchema }),
  z.object({
    ok: z.literal(false),
    error: z.enum(INTEROP_IMPORT_ERRORS),
    issues: z.array(z.string().max(500)).max(50).optional(),
  }),
]);
export type InteropImportOfaResult = z.infer<typeof interopImportOfaResultSchema>;

export const interopImportSportscodeResultSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    project: projectStateSchema,
    report: interopSportscodeImportReportSchema,
  }),
  z.object({
    ok: z.literal(false),
    error: z.enum(INTEROP_IMPORT_SPORTSCODE_ERRORS),
    issues: z.array(z.string().max(500)).max(50).optional(),
  }),
]);
export type InteropImportSportscodeResult = z.infer<typeof interopImportSportscodeResultSchema>;

export const PROJECT_ERRORS = [
  'invalid_name',
  'exists',
  'not_found',
  'not_a_project',
  'failed',
] as const;
export const projectErrorSchema = z.enum(PROJECT_ERRORS);
export type ProjectError = z.infer<typeof projectErrorSchema>;

export const projectResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), project: projectStateSchema }),
  z.object({ ok: z.literal(false), error: projectErrorSchema }),
]);
export type ProjectResult = z.infer<typeof projectResultSchema>;

export const recentProjectSchema = z.object({
  path: z.string(),
  name: z.string(),
  openedAt: z.number().int(),
  /** False when the folder is gone or not synced to this PC yet. */
  available: z.boolean(),
});
export type RecentProject = z.infer<typeof recentProjectSchema>;
const recentProjectsSchema = z.array(recentProjectSchema);

/** Action id → binding list. Sanitised in main with `@ofa/core` before persistence. */
export const keymapOverridesSchema = z.record(z.string(), z.array(z.string()));
export type KeymapOverridesDto = z.infer<typeof keymapOverridesSchema>;

export const keymapResetRequestSchema = z
  .object({
    /** Omit or empty = reset every action to its defaults. */
    actionIds: z.array(z.string()).optional(),
  })
  .strict();
export type KeymapResetRequest = z.infer<typeof keymapResetRequestSchema>;

export const keymapImportResultSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    overrides: keymapOverridesSchema,
    dropped: z.number().int().nonnegative(),
  }),
  z.object({
    ok: z.literal(false),
    reason: z.enum(['invalid-json', 'wrong-format', 'unsupported-version']),
  }),
]);
export type KeymapImportResult = z.infer<typeof keymapImportResultSchema>;

export const channels = {
  appGetInfo: defineChannel('app:get-info', z.undefined(), appInfoSchema),
  /** Opens the guide in the browser. Main owns the address. */
  appOpenHelp: defineChannel('app:open-help', languageSchema, z.null()),
  /** Save dialog + write of the diagnostics text (SYS-5); main picks the path. */
  diagnosticsExport: defineChannel(
    'diagnostics:export',
    z.undefined(),
    diagnosticsExportResultSchema,
  ),
  diagnosticsCrashReport: defineChannel(
    'diagnostics:crash-report',
    z.undefined(),
    crashReportSchema.nullable(),
  ),
  diagnosticsDismissCrash: defineChannel('diagnostics:dismiss-crash', z.undefined(), z.null()),
  /** Copies the pending report and opens an empty GitHub issue in the browser. */
  diagnosticsReportOnGithub: defineChannel('diagnostics:report-on-github', z.undefined(), z.null()),
  updateStatus: defineChannel('update:get-status', z.undefined(), updateStatusSchema),
  /** Answers when the check, and the download if there is one, has ended. */
  updateCheckNow: defineChannel('update:check-now', z.undefined(), updateStatusSchema),
  settingsGet: defineChannel('settings:get', z.undefined(), appSettingsSchema),
  settingsUpdate: defineChannel('settings:update', appSettingsPatchSchema, appSettingsSchema),
  /** Native folder dialog; returns the updated settings (unchanged if cancelled). */
  settingsChooseProjectsFolder: defineChannel(
    'settings:choose-projects-folder',
    z.undefined(),
    appSettingsSchema,
  ),

  projectCurrent: defineChannel('project:current', z.undefined(), projectStateSchema.nullable()),
  projectCreate: defineChannel(
    'project:create',
    z.object({ name: z.string().min(1).max(200) }).strict(),
    projectResultSchema,
  ),
  /** Only paths from the recent list are accepted; new paths come from projectPickAndOpen. */
  projectOpenRecent: defineChannel(
    'project:open-recent',
    z.object({ path: z.string().min(1) }).strict(),
    projectResultSchema,
  ),
  /** Native folder dialog for a `.ofa` folder; null if cancelled. */
  projectPickAndOpen: defineChannel(
    'project:pick-open',
    z.undefined(),
    projectResultSchema.nullable(),
  ),
  /** Take the lock from another instance (PRJ-2 "take over"). */
  projectTakeOver: defineChannel('project:take-over', z.undefined(), projectResultSchema),
  projectClose: defineChannel('project:close', z.undefined(), z.null()),
  projectRecent: defineChannel('project:recent', z.undefined(), recentProjectsSchema),
  projectForgetRecent: defineChannel(
    'project:forget-recent',
    z.object({ path: z.string().min(1) }).strict(),
    recentProjectsSchema,
  ),
  /** Own-team squad snapshot for the open project (TAG-3 player quick-assign). */
  projectOwnSquad: defineChannel('project:own-squad', z.undefined(), z.array(playerSnapshotSchema)),

  keymapGet: defineChannel('keymap:get', z.undefined(), keymapOverridesSchema),
  /** Replaces the full override map (empty object = all defaults). */
  keymapSet: defineChannel('keymap:set', keymapOverridesSchema, keymapOverridesSchema),
  keymapReset: defineChannel('keymap:reset', keymapResetRequestSchema, keymapOverridesSchema),
  keymapExport: defineChannel('keymap:export', z.undefined(), z.string()),
  keymapImport: defineChannel('keymap:import', z.string(), keymapImportResultSchema),

  // --- Library (PRJ-3/4/5) -------------------------------------------------------------------

  teamList: defineChannel('team:list', z.undefined(), z.array(teamSchema)),
  teamCreate: defineChannel('team:create', teamCreateSchema, teamResultSchema),
  teamUpdate: defineChannel('team:update', teamUpdateSchema, teamResultSchema),
  teamDelete: defineChannel(
    'team:delete',
    z.object({ id: z.string().min(1) }).strict(),
    deleteResultSchema,
  ),

  seasonList: defineChannel(
    'season:list',
    z.object({ teamId: z.string().min(1) }).strict(),
    z.array(seasonSchema),
  ),
  seasonCreate: defineChannel('season:create', seasonCreateSchema, seasonResultSchema),
  seasonUpdate: defineChannel('season:update', seasonUpdateSchema, seasonResultSchema),
  seasonDelete: defineChannel(
    'season:delete',
    z.object({ id: z.string().min(1) }).strict(),
    deleteResultSchema,
  ),

  playerList: defineChannel(
    'player:list',
    z.object({ seasonId: z.string().min(1) }).strict(),
    z.array(playerSchema),
  ),
  playerCreate: defineChannel('player:create', playerCreateSchema, playerResultSchema),
  playerUpdate: defineChannel('player:update', playerUpdateSchema, playerResultSchema),
  playerDelete: defineChannel(
    'player:delete',
    z.object({ id: z.string().min(1) }).strict(),
    deleteResultSchema,
  ),
  /** Replace the whole squad for a season (CSV import commit). */
  playerReplaceSquad: defineChannel(
    'player:replace-squad',
    squadReplaceSchema,
    playersResultSchema,
  ),

  matchList: defineChannel('match:list', matchSearchSchema, z.array(matchListItemSchema)),
  matchCreate: defineChannel('match:create', matchCreateSchema, matchCreateResultSchema),
  /** Open the project folder linked from a library match (path comes from the app DB). */
  matchOpen: defineChannel(
    'match:open',
    z.object({ id: z.string().min(1) }).strict(),
    projectResultSchema,
  ),
  matchDelete: defineChannel(
    'match:delete',
    z.object({ id: z.string().min(1) }).strict(),
    deleteResultSchema,
  ),

  /** Video sources of the open project (empty when none). */
  sourceList: defineChannel('source:list', z.undefined(), z.array(videoSourceSchema)),
  /**
   * Native file picker then import. `copyIntoProject` defaults to true in the UI.
   * null = user cancelled the dialog.
   */
  sourcePickAndImport: defineChannel(
    'source:pick-import',
    z.object({ copyIntoProject: z.boolean() }).strict(),
    sourceImportResultSchema.nullable(),
  ),
  /** Import a path from drag-and-drop (absolute path resolved in preload via webUtils). */
  sourceImport: defineChannel('source:import', sourceImportRequestSchema, sourceImportResultSchema),

  /** Start a streamed (Drive or YouTube) source's download into the project; runs as a job. */
  sourceDownload: defineChannel(
    'source:download',
    sourceDownloadRequestSchema,
    sourceDownloadResultSchema,
  ),
  /** SYNC-1/2: label and offset of an angle (undoable). */
  sourceUpdateAngle: defineChannel('source:update-angle', angleUpdateSchema, angleResultSchema),
  /** Makes another angle the main video; only while the project has no tags (undoable). */
  sourceSetPrimary: defineChannel(
    'source:set-primary',
    z.object({ sourceId: z.string().min(1) }).strict(),
    angleResultSchema,
  ),
  sourceSetRemoteMeta: defineChannel(
    'source:set-remote-meta',
    youtubeRemoteMetaSchema,
    youtubeRemoteMetaResultSchema,
  ),

  // --- YouTube (SRC-2) -----------------------------------------------------------------------

  youtubeAdd: defineChannel('youtube:add', youtubeAddRequestSchema, youtubeAddResultSchema),
  youtubeRightsSkip: defineChannel('youtube:rights-skip', z.undefined(), youtubeRightsSkipSchema),
  youtubeSetRightsSkip: defineChannel(
    'youtube:set-rights-skip',
    youtubeRightsSkipSchema,
    youtubeRightsSkipSchema,
  ),

  // --- Live (M5 LIVE-2/3) ---------------------------------------------------------------------

  liveStart: defineChannel('live:start', liveStartRequestSchema, liveStartResultSchema),
  liveStop: defineChannel('live:stop', liveSourceRequestSchema, liveStopResultSchema),
  /** Polled by the renderer (~1 s) while a recording runs; also the disk-space source. */
  liveStatus: defineChannel('live:status', z.undefined(), liveStatusSchema),
  /** After a crash: continue a `recoverable` recording or only save it. */
  liveRecover: defineChannel('live:recover', liveRecoverRequestSchema, liveRecoverResultSchema),
  liveDeleteSegments: defineChannel(
    'live:delete-segments',
    liveSourceRequestSchema,
    liveDeleteSegmentsResultSchema,
  ),

  // --- Web stream (M5 LIVE-1) -----------------------------------------------------------------

  /** Opens the club stream page (URL typed by the user) in the isolated web-stream window. */
  webstreamOpen: defineChannel(
    'webstream:open',
    webstreamOpenRequestSchema,
    webstreamOpenResultSchema,
  ),
  /** Polled (~1 s) while the window is open: detected streams (opaque ids only). */
  webstreamStatus: defineChannel('webstream:status', z.undefined(), webstreamStatusSchema),
  webstreamRecord: defineChannel(
    'webstream:record',
    webstreamRecordRequestSchema,
    webstreamRecordResultSchema,
  ),
  webstreamClose: defineChannel('webstream:close', z.undefined(), z.null()),
  /** Clears cookies, storage and cache of the web-stream partition ("Web-Anmeldungen löschen"). */
  webstreamClearLogins: defineChannel('webstream:clear-logins', z.undefined(), z.null()),

  // --- Window capture (M5 SRC-5) -------------------------------------------------------------

  /** Open windows with previews (OFA itself is left out). Each call issues new ids. */
  windowCaptureList: defineChannel('windowcapture:list', z.undefined(), windowCaptureListSchema),
  /** Records one window; stop it with `live:stop` like any other live recording. */
  windowCaptureStart: defineChannel(
    'windowcapture:start',
    windowCaptureStartRequestSchema,
    windowCaptureStartResultSchema,
  ),

  // --- Google Drive (SRC-3) ------------------------------------------------------------------

  driveStatus: defineChannel('drive:status', z.undefined(), driveStatusSchema),
  /** Opens the Google Picker in the browser and imports the picked videos as streamed sources. */
  drivePick: defineChannel('drive:pick', z.undefined(), drivePickResultSchema),
  driveCancelPick: defineChannel('drive:cancel-pick', z.undefined(), z.null()),
  driveSignOut: defineChannel('drive:sign-out', z.undefined(), driveStatusSchema),
  driveSetClient: defineChannel('drive:set-client', driveSetClientSchema, driveStatusSchema),

  // --- Template library (TAG-1) --------------------------------------------------------------

  filterList: defineChannel('filter:list', z.undefined(), z.array(savedFilterSchema)),
  filterSave: defineChannel('filter:save', savedFilterSaveSchema, savedFilterSchema.nullable()),
  filterDelete: defineChannel(
    'filter:delete',
    z.object({ id: z.string().min(1) }).strict(),
    z.array(savedFilterSchema),
  ),
  /** Save-dialog + write of a stats matrix CSV (TAG-9). Main picks the path. */
  statsExportCsv: defineChannel(
    'stats:export-csv',
    statsExportCsvSchema,
    statsExportCsvResultSchema,
  ),
  interopExportOfa: defineChannel(
    'interop:export-ofa',
    z.undefined(),
    interopExportOfaResultSchema,
  ),
  interopExportSportscode: defineChannel(
    'interop:export-sportscode',
    interopExportSportscodeSchema,
    interopExportOfaResultSchema,
  ),
  interopImportOfa: defineChannel(
    'interop:import-ofa',
    z.undefined(),
    interopImportOfaResultSchema,
  ),
  interopImportSportscode: defineChannel(
    'interop:import-sportscode',
    z.undefined(),
    interopImportSportscodeResultSchema,
  ),
  interopExportTagsCsv: defineChannel(
    'interop:export-tags-csv',
    interopExportTagsCsvSchema,
    interopExportOfaResultSchema,
  ),
  templateList: defineChannel('template:list', z.undefined(), z.array(templateSummarySchema)),
  templateGet: defineChannel(
    'template:get',
    z.object({ id: z.string().min(1) }).strict(),
    tagTemplateSchema.nullable(),
  ),
  templateCreate: defineChannel('template:create', templateUpsertSchema, templateResultSchema),
  templateUpdate: defineChannel('template:update', templateUpsertSchema, templateResultSchema),
  templateDelete: defineChannel(
    'template:delete',
    z.object({ id: z.string().min(1) }).strict(),
    templateDeleteResultSchema,
  ),
  templateImport: defineChannel('template:import', templateImportSchema, templateResultSchema),
  templateExport: defineChannel(
    'template:export',
    z.object({ id: z.string().min(1) }).strict(),
    templateExportResultSchema,
  ),

  jobCancel: defineChannel(
    'job:cancel',
    z.object({ jobId: z.string().min(1) }).strict(),
    z.boolean(),
  ),

  // --- Tags + session edit history (PRJ-6/7) -----------------------------------------------

  tagList: defineChannel('tag:list', z.undefined(), z.array(tagSchema)),
  tagCreate: defineChannel('tag:create', tagCreateSchema, tagResultSchema),
  tagUpdate: defineChannel('tag:update', tagUpdateSchema, tagResultSchema),
  tagDelete: defineChannel(
    'tag:delete',
    z.object({ id: z.string().min(1) }).strict(),
    tagDeleteResultSchema,
  ),
  milestoneState: defineChannel('milestone:state', z.undefined(), milestoneStateSchema),
  milestoneCreate: defineChannel('milestone:create', milestoneCreateSchema, milestoneResultSchema),
  milestoneUpdate: defineChannel('milestone:update', milestoneUpdateSchema, milestoneResultSchema),
  milestoneSetPeriodMinutes: defineChannel(
    'milestone:set-period-minutes',
    z.object({ minutes: periodMinutesSchema }).strict(),
    z.object({ ok: z.boolean() }),
  ),
  milestoneDelete: defineChannel(
    'milestone:delete',
    z.object({ id: z.string().min(1) }).strict(),
    z.object({ ok: z.boolean() }),
  ),
  tagLinkList: defineChannel('tag-link:list', z.undefined(), z.array(tagLinkSchema)),
  tagLinkCreate: defineChannel('tag-link:create', tagLinkCreateSchema, tagLinkResultSchema),
  tagLinkDelete: defineChannel(
    'tag-link:delete',
    z.object({ id: z.string().min(1) }).strict(),
    tagLinkDeleteResultSchema,
  ),

  /**
   * Project-local active template snapshot (undoable via HistoryService).
   * TAG-1 writes a full TagTemplate document; the panel validates before display.
   */
  templateGetActive: defineChannel(
    'template:get-active',
    z.undefined(),
    activeTemplateSnapshotSchema.nullable(),
  ),
  templateSetActive: defineChannel(
    'template:set-active',
    activeTemplateSetSchema,
    activeTemplateResultSchema,
  ),

  editUndo: defineChannel('edit:undo', z.undefined(), editUndoResultSchema),
  editRedo: defineChannel('edit:redo', z.undefined(), editRedoResultSchema),
  editHistoryState: defineChannel('edit:history-state', z.undefined(), editHistoryStateSchema),
} as const;

/** Push channel: main → renderer job progress (not an invoke). */
export const JOB_PROGRESS_EVENT = 'job:progress' as const;
export const jobProgressPushSchema = jobProgressEventSchema;

/** Push channel: main → renderer when the open project changed outside a request (lock lost). */
export const PROJECT_STATE_EVENT = 'project:state' as const;
export const projectStatePushSchema = projectStateSchema.nullable();

/** Push channel: main → renderer after undo/redo or a recorded edit (tags/layout/template). */
export const EDIT_HISTORY_EVENT = 'edit:history' as const;
export const editHistoryPushSchema = editHistoryStateSchema;
