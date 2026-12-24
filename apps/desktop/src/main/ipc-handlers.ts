// SPDX-License-Identifier: GPL-3.0-only
import {
  channels,
  EDIT_HISTORY_EVENT,
  handleChannel,
  JOB_PROGRESS_EVENT,
  PROJECT_STATE_EVENT,
  type EditHistoryState,
  type JobProgressEvent,
  type ProjectState,
  UPDATE_STATUS_EVENT,
  type UpdateStatus,
} from '@ofa/ipc';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { OFA_MAX_TEXT_CHARS, SPORTSCODE_MAX_XML_CHARS } from '@ofa/interop';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  type OpenDialogOptions,
  type SaveDialogOptions,
  clipboard,
  shell,
} from 'electron';
import type { UpdateService } from './update/update-service';
import type { DiagnosticsService } from './diagnostics/diagnostics-service';
import { drivePickErrorSchema, type DrivePickError, type DrivePickResult } from '@ofa/ipc';
import type { DriveClient } from './google/drive-client';
import type { GoogleAuth } from './google/google-auth';
import type { HistoryService } from './edit/history-service';
import type { AngleService } from './project/angle-service';
import type { FilterService } from './tag/filter-service';
import type { JobRunner } from './jobs/job-runner';
import { isUncOrDevicePath, type OfaJsonService } from './interop/ofa-json-service';
import { buildSportscodeExport } from './interop/sportscode-export';
import { buildTagsCsvExport } from './interop/tags-csv-export';
import type { KeymapStore } from './keymap-store';
import type { LibraryService } from './library/library-service';
import type { ProjectService } from './project/project-service';
import type { RecentProjects } from './project/recent-projects';
import type { SourceService } from './project/source-service';
import type { SettingsStore } from './settings-store';
import type { MilestoneService } from './project/milestone-service';
import type { TagLinkService } from './tag/link-service';
import type { TagService } from './tag/tag-service';
import type { LiveService } from './live/live-service';
import type { WebstreamService } from './live/webstream-service';
import type { WindowCaptureService } from './live/window-capture-service';
import type { TemplateService } from './tag/template-service';
import type { TemplateSnapshotService } from './template/template-snapshot-service';
import { sanitizeCsvFileName } from './stats/csv-file-name';
import { createSenderAuthorizer, type AppTrust } from './trusted-origin';

const REPO_URL = 'https://github.com/Forsti37/OpenFootballAnalyzer';
const NEW_ISSUE_URL = `${REPO_URL}/issues/new`;

export interface IpcDependencies {
  settings: SettingsStore;
  keymap: KeymapStore;
  projects: ProjectService;
  recent: RecentProjects;
  library: LibraryService;
  sources: SourceService;
  /** M5 live recording (LIVE-2/3). */
  live: LiveService;
  /** M5 LIVE-1 web-stream window + stream detection. */
  webstream: WebstreamService;
  /** M5 SRC-5 window picker + recording start. */
  windowCapture: WindowCaptureService;
  /** SRC-3 Google session (tokens never leave main) and the Drive client built on it. */
  googleAuth: GoogleAuth;
  driveClient: DriveClient;
  diagnostics: DiagnosticsService;
  updates: UpdateService;
  jobs: JobRunner;
  tags: TagService;
  tagLinks: TagLinkService;
  milestones: MilestoneService;
  /** App-DB template library (TAG-1). */
  templateLibrary: TemplateService;
  /** Saved tag filters (TAG-8, app DB). */
  filters: FilterService;
  /** Project active snapshot with undo (PRJ-6/7). */
  templates: TemplateSnapshotService;
  history: HistoryService;
  angles: AngleService;
  /** OFA JSON export/import (IO-4). */
  ofaJson: OfaJsonService;
  /** Fallback when the user has not chosen a projects folder (Documents\OpenFootballAnalyzer). */
  defaultProjectsFolder: string;
}

/** Native folder picker, modal to the app window. Returns null if cancelled. */
async function pickFolder(options: OpenDialogOptions): Promise<string | null> {
  const parent = BrowserWindow.getFocusedWindow();
  const result = parent
    ? await dialog.showOpenDialog(parent, options)
    : await dialog.showOpenDialog(options);
  return result.canceled ? null : (result.filePaths[0] ?? null);
}

async function pickVideoFile(): Promise<string | null> {
  const parent = BrowserWindow.getFocusedWindow();
  const options: OpenDialogOptions = {
    properties: ['openFile'],
    filters: [
      { name: 'Video', extensions: ['mp4', 'm4v', 'mov', 'mkv', 'webm'] },
      { name: 'All', extensions: ['*'] },
    ],
  };
  const result = parent
    ? await dialog.showOpenDialog(parent, options)
    : await dialog.showOpenDialog(options);
  return result.canceled ? null : (result.filePaths[0] ?? null);
}

/** Save dialog. Test hook: OFA_E2E_SAVE_PATH skips the dialog (unpackaged only). */
async function pickSavePath(options: {
  defaultPath: string;
  ext: string;
  filterName: string;
}): Promise<string | null> {
  const stub = !app.isPackaged ? process.env.OFA_E2E_SAVE_PATH : undefined;
  if (stub) return stub;
  const parent = BrowserWindow.getFocusedWindow();
  const dialogOptions: SaveDialogOptions = {
    defaultPath: options.defaultPath,
    filters: [{ name: options.filterName, extensions: [options.ext] }],
  };
  const result = parent
    ? await dialog.showSaveDialog(parent, dialogOptions)
    : await dialog.showSaveDialog(dialogOptions);
  return result.canceled ? null : result.filePath;
}

/** Open dialog. Test hook: OFA_E2E_OPEN_PATH (unpackaged only). */
async function pickOpenPath(
  defaultPath: string,
  filters: NonNullable<OpenDialogOptions['filters']>,
): Promise<string | null> {
  const stub = !app.isPackaged ? process.env.OFA_E2E_OPEN_PATH : undefined;
  if (stub) return stub;
  const parent = BrowserWindow.getFocusedWindow();
  const options: OpenDialogOptions = {
    defaultPath,
    properties: ['openFile'],
    filters,
  };
  const result = parent
    ? await dialog.showOpenDialog(parent, options)
    : await dialog.showOpenDialog(options);
  return result.canceled ? null : (result.filePaths[0] ?? null);
}

function broadcastJobProgress(event: JobProgressEvent): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(JOB_PROGRESS_EVENT, event);
  }
}

/** Tells every window that the open project changed without a renderer request. */
export function broadcastProjectState(state: ProjectState | null): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(PROJECT_STATE_EVENT, state);
  }
}

function broadcastHistory(state: EditHistoryState): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(EDIT_HISTORY_EVENT, state);
  }
}

export function broadcastUpdateStatus(status: UpdateStatus): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(UPDATE_STATUS_EVENT, status);
  }
}

function toPickError(error: string): DrivePickError {
  const parsed = drivePickErrorSchema.safeParse(error);
  return parsed.success ? parsed.data : 'failed';
}

function focusMainWindow(): void {
  const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed());
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

export function registerIpcHandlers(deps: IpcDependencies, trust: AppTrust): void {
  const authorize = createSenderAuthorizer(trust);
  const {
    settings,
    keymap,
    projects,
    recent,
    library,
    sources,
    googleAuth,
    driveClient,
    diagnostics,
    updates,
    jobs,
    tags,
    tagLinks,
    milestones,
    templateLibrary,
    filters,
    templates,
    history,
    ofaJson,
  } = deps;
  const projectsFolder = (): string => settings.get().projectsFolder ?? deps.defaultProjectsFolder;

  jobs.onProgress(broadcastJobProgress);
  history.onChange(broadcastHistory);

  handleChannel(
    ipcMain,
    channels.appGetInfo,
    () => ({
      name: app.getName(),
      version: app.getVersion(),
      osLocale: app.getLocale(),
      defaultProjectsFolder: deps.defaultProjectsFolder,
    }),
    authorize,
  );
  handleChannel(
    ipcMain,
    channels.diagnosticsExport,
    async () => {
      const day = new Date().toISOString().slice(0, 10);
      const target = await pickSavePath({
        defaultPath: join(app.getPath('documents'), `OFA-Diagnose-${day}.txt`),
        ext: 'txt',
        filterName: 'Text',
      });
      if (target === null) return 'cancelled' as const;
      if (isUncOrDevicePath(target)) return 'failed' as const;
      try {
        await writeFile(target, diagnostics.exportText(), 'utf8');
        return 'saved' as const;
      } catch (error) {
        console.error('Diagnostics export failed', error);
        return 'failed' as const;
      }
    },
    authorize,
  );
  handleChannel(
    ipcMain,
    channels.diagnosticsCrashReport,
    () => diagnostics.crashReport(),
    authorize,
  );
  handleChannel(
    ipcMain,
    channels.diagnosticsDismissCrash,
    () => {
      diagnostics.dismissCrash();
      return null;
    },
    authorize,
  );
  handleChannel(
    ipcMain,
    channels.diagnosticsReportOnGithub,
    async () => {
      const report = diagnostics.crashReport();
      if (!report) return null;
      // Through the clipboard, not the address: nothing leaves the PC until the user pastes it.
      await clipboard.writeText(report.text);
      await shell.openExternal(NEW_ISSUE_URL);
      return null;
    },
    authorize,
  );
  handleChannel(
    ipcMain,
    channels.appOpenHelp,
    async (language) => {
      await shell.openExternal(`${REPO_URL}/blob/main/docs/guide/${language}/README.md`);
      return null;
    },
    authorize,
  );
  handleChannel(ipcMain, channels.updateStatus, () => updates.status(), authorize);
  handleChannel(ipcMain, channels.updateCheckNow, () => updates.checkNow(), authorize);
  handleChannel(ipcMain, channels.settingsGet, () => settings.get(), authorize);
  handleChannel(
    ipcMain,
    channels.settingsUpdate,
    (patch) => {
      const next = settings.update(patch);
      if (patch.crashReports === false) diagnostics.forgetCrashes();
      if (patch.autoUpdate !== undefined) updates.automaticChanged();
      return next;
    },
    authorize,
  );
  handleChannel(
    ipcMain,
    channels.settingsChooseProjectsFolder,
    async () => {
      const folder = await pickFolder({
        defaultPath: projectsFolder(),
        properties: ['openDirectory', 'createDirectory'],
      });
      return folder === null ? settings.get() : settings.update({ projectsFolder: folder });
    },
    authorize,
  );

  handleChannel(ipcMain, channels.projectCurrent, () => projects.current(), authorize);
  handleChannel(
    ipcMain,
    channels.projectCreate,
    ({ name }) => projects.create(projectsFolder(), name),
    authorize,
  );
  handleChannel(
    ipcMain,
    channels.projectOpenRecent,
    // Only paths the user opened before: the renderer cannot make main open arbitrary folders.
    ({ path }) =>
      recent.has(path) ? projects.open(path) : { ok: false as const, error: 'not_found' as const },
    authorize,
  );
  handleChannel(
    ipcMain,
    channels.projectPickAndOpen,
    async () => {
      const folder = await pickFolder({
        defaultPath: projectsFolder(),
        properties: ['openDirectory'],
      });
      return folder === null ? null : projects.open(folder);
    },
    authorize,
  );
  handleChannel(ipcMain, channels.projectTakeOver, () => projects.takeOver(), authorize);
  handleChannel(
    ipcMain,
    channels.projectClose,
    () => {
      projects.close();
      return null;
    },
    authorize,
  );
  handleChannel(ipcMain, channels.projectRecent, () => recent.list(), authorize);
  handleChannel(
    ipcMain,
    channels.projectForgetRecent,
    ({ path }) => {
      recent.forget(path);
      return recent.list();
    },
    authorize,
  );
  handleChannel(ipcMain, channels.projectOwnSquad, () => projects.ownSquad(), authorize);

  handleChannel(ipcMain, channels.keymapGet, () => keymap.get(), authorize);
  handleChannel(ipcMain, channels.keymapSet, (overrides) => keymap.set(overrides), authorize);
  handleChannel(
    ipcMain,
    channels.keymapReset,
    (request) => keymap.reset(request.actionIds),
    authorize,
  );
  handleChannel(ipcMain, channels.keymapExport, () => keymap.exportFile(), authorize);
  handleChannel(ipcMain, channels.keymapImport, (text) => keymap.importFile(text), authorize);

  handleChannel(ipcMain, channels.teamList, () => library.listTeams(), authorize);
  handleChannel(ipcMain, channels.teamCreate, (input) => library.createTeam(input), authorize);
  handleChannel(ipcMain, channels.teamUpdate, (input) => library.updateTeam(input), authorize);
  handleChannel(ipcMain, channels.teamDelete, ({ id }) => library.deleteTeam(id), authorize);

  handleChannel(
    ipcMain,
    channels.seasonList,
    ({ teamId }) => library.listSeasons(teamId),
    authorize,
  );
  handleChannel(ipcMain, channels.seasonCreate, (input) => library.createSeason(input), authorize);
  handleChannel(ipcMain, channels.seasonUpdate, (input) => library.updateSeason(input), authorize);
  handleChannel(ipcMain, channels.seasonDelete, ({ id }) => library.deleteSeason(id), authorize);

  handleChannel(
    ipcMain,
    channels.playerList,
    ({ seasonId }) => library.listPlayers(seasonId),
    authorize,
  );
  handleChannel(ipcMain, channels.playerCreate, (input) => library.createPlayer(input), authorize);
  handleChannel(ipcMain, channels.playerUpdate, (input) => library.updatePlayer(input), authorize);
  handleChannel(ipcMain, channels.playerDelete, ({ id }) => library.deletePlayer(id), authorize);
  handleChannel(
    ipcMain,
    channels.playerReplaceSquad,
    (input) => library.replaceSquad(input),
    authorize,
  );

  handleChannel(ipcMain, channels.matchList, (filter) => library.listMatches(filter), authorize);
  handleChannel(ipcMain, channels.matchCreate, (input) => library.createMatch(input), authorize);
  handleChannel(ipcMain, channels.matchOpen, ({ id }) => library.openMatch(id), authorize);
  handleChannel(ipcMain, channels.matchDelete, ({ id }) => library.deleteMatch(id), authorize);
  handleChannel(ipcMain, channels.sourceList, () => sources.list(), authorize);
  handleChannel(
    ipcMain,
    channels.sourcePickAndImport,
    async ({ copyIntoProject }) => {
      const file = await pickVideoFile();
      if (file === null) return null;
      return sources.importFile({ absolutePath: file, copyIntoProject });
    },
    authorize,
  );
  handleChannel(
    ipcMain,
    channels.sourceImport,
    (request) => sources.importFile(request),
    authorize,
  );
  handleChannel(
    ipcMain,
    channels.sourceDownload,
    ({ sourceId }) => sources.startDownload({ sourceId, drive: driveClient }),
    authorize,
  );
  handleChannel(
    ipcMain,
    channels.sourceSetRemoteMeta,
    (input) => sources.setRemoteMeta(input),
    authorize,
  );
  handleChannel(
    ipcMain,
    channels.sourceUpdateAngle,
    (input) => deps.angles.update(input),
    authorize,
  );
  handleChannel(
    ipcMain,
    channels.sourceSetPrimary,
    ({ sourceId }) => deps.angles.setPrimary(sourceId),
    authorize,
  );
  handleChannel(ipcMain, channels.liveStart, (input) => deps.live.start(input), authorize);
  handleChannel(ipcMain, channels.liveStop, ({ sourceId }) => deps.live.stop(sourceId), authorize);
  handleChannel(ipcMain, channels.liveStatus, () => deps.live.status(), authorize);
  handleChannel(ipcMain, channels.liveRecover, (input) => deps.live.recover(input), authorize);
  handleChannel(
    ipcMain,
    channels.liveDeleteSegments,
    ({ sourceId }) => deps.live.deleteSegments(sourceId),
    authorize,
  );
  handleChannel(ipcMain, channels.windowCaptureList, () => deps.windowCapture.list(), authorize);
  handleChannel(
    ipcMain,
    channels.windowCaptureStart,
    (request) => deps.windowCapture.start(request),
    authorize,
  );
  handleChannel(ipcMain, channels.webstreamOpen, ({ url }) => deps.webstream.open(url), authorize);
  handleChannel(ipcMain, channels.webstreamStatus, () => deps.webstream.status(), authorize);
  handleChannel(
    ipcMain,
    channels.webstreamRecord,
    ({ streamIds }) => deps.webstream.record(streamIds),
    authorize,
  );
  handleChannel(
    ipcMain,
    channels.webstreamClose,
    () => {
      deps.webstream.close();
      return null;
    },
    authorize,
  );
  handleChannel(
    ipcMain,
    channels.webstreamClearLogins,
    async () => {
      await deps.webstream.clearLogins();
      return null;
    },
    authorize,
  );
  handleChannel(
    ipcMain,
    channels.youtubeAdd,
    ({ videoId }) => sources.addYoutube(videoId),
    authorize,
  );
  handleChannel(
    ipcMain,
    channels.youtubeRightsSkip,
    () => ({ skip: sources.youtubeRightsSkip() }),
    authorize,
  );
  handleChannel(
    ipcMain,
    channels.youtubeSetRightsSkip,
    ({ skip }) => {
      sources.setYoutubeRightsSkip(skip);
      return { skip: sources.youtubeRightsSkip() };
    },
    authorize,
  );
  handleChannel(ipcMain, channels.driveStatus, () => googleAuth.status(), authorize);
  // One pick + import at a time: a second request (retry, second window) shares the result
  // instead of importing the same Drive files twice.
  let pickInFlight: Promise<DrivePickResult> | null = null;
  const pickAndImport = async (): Promise<DrivePickResult> => {
    const picked = await googleAuth.pick();
    // The Picker lives in the system browser: bring the app back to the front afterwards.
    if (picked.ok) focusMainWindow();
    if (!picked.ok) return { ok: false, error: picked.error };
    const imported = await sources.importDriveFiles({
      fileIds: picked.fileIds,
      drive: driveClient,
    });
    if (!imported.ok) return { ok: false, error: imported.error };
    return {
      ok: true,
      sources: imported.sources,
      failed: imported.failed.map((item) => ({
        name: item.name,
        error: toPickError(item.error),
      })),
    };
  };
  handleChannel(
    ipcMain,
    channels.drivePick,
    () => {
      pickInFlight ??= pickAndImport().finally(() => {
        pickInFlight = null;
      });
      return pickInFlight;
    },
    authorize,
  );
  handleChannel(
    ipcMain,
    channels.driveCancelPick,
    () => {
      googleAuth.cancelPick();
      return null;
    },
    authorize,
  );
  handleChannel(
    ipcMain,
    channels.driveSignOut,
    async () => {
      await googleAuth.signOut();
      return googleAuth.status();
    },
    authorize,
  );
  handleChannel(
    ipcMain,
    channels.driveSetClient,
    async (client) => {
      await googleAuth.setClient(client);
      return googleAuth.status();
    },
    authorize,
  );
  handleChannel(ipcMain, channels.filterList, () => filters.list(), authorize);
  handleChannel(ipcMain, channels.filterSave, (input) => filters.save(input), authorize);
  handleChannel(ipcMain, channels.filterDelete, ({ id }) => filters.delete(id), authorize);
  handleChannel(ipcMain, channels.templateList, () => templateLibrary.list(), authorize);
  handleChannel(ipcMain, channels.templateGet, ({ id }) => templateLibrary.get(id), authorize);
  handleChannel(
    ipcMain,
    channels.templateCreate,
    (input) => templateLibrary.create(input),
    authorize,
  );
  handleChannel(
    ipcMain,
    channels.templateUpdate,
    (input) => templateLibrary.update(input),
    authorize,
  );
  handleChannel(
    ipcMain,
    channels.templateDelete,
    ({ id }) => templateLibrary.delete(id),
    authorize,
  );
  handleChannel(
    ipcMain,
    channels.templateImport,
    ({ json }) => templateLibrary.importJson(json),
    authorize,
  );
  handleChannel(
    ipcMain,
    channels.templateExport,
    ({ id }) => templateLibrary.exportJson(id),
    authorize,
  );

  handleChannel(
    ipcMain,
    channels.statsExportCsv,
    async ({ csv, suggestedName }) => {
      const fileName = sanitizeCsvFileName(suggestedName);
      const project = projects.current();
      const folder = project ? join(project.path, 'renders') : app.getPath('documents');
      const target = await pickSavePath({
        defaultPath: join(folder, fileName),
        ext: 'csv',
        filterName: 'CSV',
      });
      if (target === null) return { ok: false as const, error: 'cancelled' as const };
      try {
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, csv, 'utf8');
        return { ok: true as const, path: target };
      } catch {
        return { ok: false as const, error: 'write_failed' as const };
      }
    },
    authorize,
  );

  handleChannel(
    ipcMain,
    channels.interopExportOfa,
    async () => {
      const built = ofaJson.buildExport();
      if (!built.ok) {
        const error = built.error === 'failed' ? ('write_failed' as const) : built.error;
        return { ok: false as const, error };
      }
      const project = projects.current();
      const folder = project ? join(project.path, 'renders') : app.getPath('documents');
      const target = await pickSavePath({
        defaultPath: join(folder, built.suggestedName),
        ext: 'json',
        filterName: 'OFA JSON',
      });
      if (target === null) return { ok: false as const, error: 'cancelled' as const };
      if (isUncOrDevicePath(target)) return { ok: false as const, error: 'write_failed' as const };
      try {
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, built.text, 'utf8');
        return { ok: true as const, path: target };
      } catch {
        return { ok: false as const, error: 'write_failed' as const };
      }
    },
    authorize,
  );
  handleChannel(
    ipcMain,
    channels.interopExportSportscode,
    async ({ options }) => {
      const built = buildSportscodeExport(ofaJson, options);
      if (!built.ok) {
        const error = built.error === 'failed' ? ('write_failed' as const) : built.error;
        return { ok: false as const, error };
      }
      const project = projects.current();
      const folder = project ? join(project.path, 'renders') : app.getPath('documents');
      const target = await pickSavePath({
        defaultPath: join(folder, built.suggestedName),
        ext: 'xml',
        filterName: 'Sportscode XML',
      });
      if (target === null) return { ok: false as const, error: 'cancelled' as const };
      if (isUncOrDevicePath(target)) return { ok: false as const, error: 'write_failed' as const };
      try {
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, built.text, 'utf8');
        return { ok: true as const, path: target };
      } catch {
        return { ok: false as const, error: 'write_failed' as const };
      }
    },
    authorize,
  );
  handleChannel(
    ipcMain,
    channels.interopImportOfa,
    async () => {
      const source = await pickOpenPath(projectsFolder(), [
        { name: 'OFA JSON', extensions: ['json'] },
        { name: 'All', extensions: ['*'] },
      ]);
      if (source === null) return { ok: false as const, error: 'cancelled' as const };
      // UNC/device paths would make Windows contact other hosts just by stat().
      if (isUncOrDevicePath(source)) return { ok: false as const, error: 'read_failed' as const };
      let text: string;
      try {
        const info = await stat(source);
        if (!info.isFile()) return { ok: false as const, error: 'read_failed' as const };
        if (info.size > OFA_MAX_TEXT_CHARS) {
          return { ok: false as const, error: 'too_large' as const };
        }
        text = (await readFile(source, 'utf8')).replace(/^\uFEFF/, '');
      } catch {
        return { ok: false as const, error: 'read_failed' as const };
      }
      return ofaJson.importText(text);
    },
    authorize,
  );
  handleChannel(
    ipcMain,
    channels.interopImportSportscode,
    async () => {
      const source = await pickOpenPath(projectsFolder(), [
        { name: 'Sportscode XML', extensions: ['xml'] },
        { name: 'All', extensions: ['*'] },
      ]);
      if (source === null) return { ok: false as const, error: 'cancelled' as const };
      if (isUncOrDevicePath(source)) return { ok: false as const, error: 'read_failed' as const };
      let text: string;
      try {
        const info = await stat(source);
        if (!info.isFile()) return { ok: false as const, error: 'read_failed' as const };
        if (info.size > SPORTSCODE_MAX_XML_CHARS) {
          return { ok: false as const, error: 'too_large' as const };
        }
        text = (await readFile(source, 'utf8')).replace(/^\uFEFF/, '');
      } catch {
        return { ok: false as const, error: 'read_failed' as const };
      }
      const fileName = source.split(/[\\/]/).filter(Boolean).pop() ?? source;
      return ofaJson.importSportscodeXml(text, fileName);
    },
    authorize,
  );
  handleChannel(
    ipcMain,
    channels.interopExportTagsCsv,
    async ({ options }) => {
      const built = buildTagsCsvExport(ofaJson, options);
      if (!built.ok) {
        const error = built.error === 'failed' ? ('write_failed' as const) : built.error;
        return { ok: false as const, error };
      }
      const project = projects.current();
      const folder = project ? join(project.path, 'renders') : app.getPath('documents');
      const target = await pickSavePath({
        defaultPath: join(folder, built.suggestedName),
        ext: 'csv',
        filterName: 'CSV',
      });
      if (target === null) return { ok: false as const, error: 'cancelled' as const };
      if (isUncOrDevicePath(target)) return { ok: false as const, error: 'write_failed' as const };
      try {
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, built.text, 'utf8');
        return { ok: true as const, path: target };
      } catch {
        return { ok: false as const, error: 'write_failed' as const };
      }
    },
    authorize,
  );

  handleChannel(ipcMain, channels.jobCancel, ({ jobId }) => jobs.cancel(jobId), authorize);

  handleChannel(ipcMain, channels.tagList, () => tags.list(), authorize);
  handleChannel(ipcMain, channels.tagCreate, (input) => tags.create(input), authorize);
  handleChannel(ipcMain, channels.tagUpdate, (input) => tags.update(input), authorize);
  handleChannel(ipcMain, channels.tagDelete, ({ id }) => tags.delete(id), authorize);
  handleChannel(ipcMain, channels.milestoneState, () => milestones.state(), authorize);
  handleChannel(ipcMain, channels.milestoneCreate, (input) => milestones.create(input), authorize);
  handleChannel(ipcMain, channels.milestoneUpdate, (input) => milestones.update(input), authorize);
  handleChannel(
    ipcMain,
    channels.milestoneSetPeriodMinutes,
    ({ minutes }) => milestones.setPeriodMinutes(minutes),
    authorize,
  );
  handleChannel(ipcMain, channels.milestoneDelete, ({ id }) => milestones.delete(id), authorize);
  handleChannel(ipcMain, channels.tagLinkList, () => tagLinks.list(), authorize);
  handleChannel(ipcMain, channels.tagLinkCreate, (input) => tagLinks.create(input), authorize);
  handleChannel(ipcMain, channels.tagLinkDelete, ({ id }) => tagLinks.delete(id), authorize);

  handleChannel(ipcMain, channels.templateGetActive, () => templates.getActive(), authorize);
  handleChannel(
    ipcMain,
    channels.templateSetActive,
    (input) => templates.setActive(input),
    authorize,
  );

  handleChannel(ipcMain, channels.editUndo, () => history.undo(), authorize);
  handleChannel(ipcMain, channels.editRedo, () => history.redo(), authorize);
  handleChannel(ipcMain, channels.editHistoryState, () => history.state(), authorize);
}
