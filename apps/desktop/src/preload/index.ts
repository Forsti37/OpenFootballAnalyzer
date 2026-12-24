// SPDX-License-Identifier: GPL-3.0-only
// The only bridge between renderer and main: a small, typed, validated API on `window.ofa`.
// No ipcRenderer, no Node objects are exposed.
import {
  channels,
  EDIT_HISTORY_EVENT,
  editHistoryPushSchema,
  invokeChannel,
  JOB_PROGRESS_EVENT,
  jobProgressPushSchema,
  PROJECT_STATE_EVENT,
  projectStatePushSchema,
  UPDATE_STATUS_EVENT,
  updateStatusSchema,
  type OfaApi,
} from '@ofa/ipc';
import { contextBridge, ipcRenderer, webUtils } from 'electron';

const api: OfaApi = {
  app: {
    getInfo: () => invokeChannel(ipcRenderer, channels.appGetInfo, undefined),
    openHelp: (language) => invokeChannel(ipcRenderer, channels.appOpenHelp, language),
  },
  updates: {
    status: () => invokeChannel(ipcRenderer, channels.updateStatus, undefined),
    checkNow: () => invokeChannel(ipcRenderer, channels.updateCheckNow, undefined),
    onStatus: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, raw: unknown): void => {
        const parsed = updateStatusSchema.safeParse(raw);
        if (parsed.success) listener(parsed.data);
      };
      ipcRenderer.on(UPDATE_STATUS_EVENT, handler);
      return () => {
        ipcRenderer.removeListener(UPDATE_STATUS_EVENT, handler);
      };
    },
  },
  diagnostics: {
    exportFile: () => invokeChannel(ipcRenderer, channels.diagnosticsExport, undefined),
    crashReport: () => invokeChannel(ipcRenderer, channels.diagnosticsCrashReport, undefined),
    dismissCrash: () => invokeChannel(ipcRenderer, channels.diagnosticsDismissCrash, undefined),
    reportOnGithub: () => invokeChannel(ipcRenderer, channels.diagnosticsReportOnGithub, undefined),
  },
  settings: {
    get: () => invokeChannel(ipcRenderer, channels.settingsGet, undefined),
    update: (patch) => invokeChannel(ipcRenderer, channels.settingsUpdate, patch),
    chooseProjectsFolder: () =>
      invokeChannel(ipcRenderer, channels.settingsChooseProjectsFolder, undefined),
  },
  project: {
    current: () => invokeChannel(ipcRenderer, channels.projectCurrent, undefined),
    create: (name) => invokeChannel(ipcRenderer, channels.projectCreate, { name }),
    openRecent: (path) => invokeChannel(ipcRenderer, channels.projectOpenRecent, { path }),
    pickAndOpen: () => invokeChannel(ipcRenderer, channels.projectPickAndOpen, undefined),
    takeOver: () => invokeChannel(ipcRenderer, channels.projectTakeOver, undefined),
    close: () => invokeChannel(ipcRenderer, channels.projectClose, undefined),
    recent: () => invokeChannel(ipcRenderer, channels.projectRecent, undefined),
    forgetRecent: (path) => invokeChannel(ipcRenderer, channels.projectForgetRecent, { path }),
    ownSquad: () => invokeChannel(ipcRenderer, channels.projectOwnSquad, undefined),
    onStateChange: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, raw: unknown): void => {
        const parsed = projectStatePushSchema.safeParse(raw);
        if (!parsed.success) return;
        listener(parsed.data);
      };
      ipcRenderer.on(PROJECT_STATE_EVENT, handler);
      return () => {
        ipcRenderer.removeListener(PROJECT_STATE_EVENT, handler);
      };
    },
  },
  keymap: {
    get: () => invokeChannel(ipcRenderer, channels.keymapGet, undefined),
    set: (overrides) => invokeChannel(ipcRenderer, channels.keymapSet, overrides),
    reset: (request = {}) => invokeChannel(ipcRenderer, channels.keymapReset, request),
    export: () => invokeChannel(ipcRenderer, channels.keymapExport, undefined),
    import: (text) => invokeChannel(ipcRenderer, channels.keymapImport, text),
  },
  library: {
    listTeams: () => invokeChannel(ipcRenderer, channels.teamList, undefined),
    createTeam: (input) => invokeChannel(ipcRenderer, channels.teamCreate, input),
    updateTeam: (input) => invokeChannel(ipcRenderer, channels.teamUpdate, input),
    deleteTeam: (id) => invokeChannel(ipcRenderer, channels.teamDelete, { id }),
    listSeasons: (teamId) => invokeChannel(ipcRenderer, channels.seasonList, { teamId }),
    createSeason: (input) => invokeChannel(ipcRenderer, channels.seasonCreate, input),
    updateSeason: (input) => invokeChannel(ipcRenderer, channels.seasonUpdate, input),
    deleteSeason: (id) => invokeChannel(ipcRenderer, channels.seasonDelete, { id }),
    listPlayers: (seasonId) => invokeChannel(ipcRenderer, channels.playerList, { seasonId }),
    createPlayer: (input) => invokeChannel(ipcRenderer, channels.playerCreate, input),
    updatePlayer: (input) => invokeChannel(ipcRenderer, channels.playerUpdate, input),
    deletePlayer: (id) => invokeChannel(ipcRenderer, channels.playerDelete, { id }),
    replaceSquad: (input) => invokeChannel(ipcRenderer, channels.playerReplaceSquad, input),
    listMatches: (filter = {}) => invokeChannel(ipcRenderer, channels.matchList, filter),
    createMatch: (input) => invokeChannel(ipcRenderer, channels.matchCreate, input),
    openMatch: (id) => invokeChannel(ipcRenderer, channels.matchOpen, { id }),
    deleteMatch: (id) => invokeChannel(ipcRenderer, channels.matchDelete, { id }),
  },
  source: {
    list: () => invokeChannel(ipcRenderer, channels.sourceList, undefined),
    pickAndImport: (copyIntoProject) =>
      invokeChannel(ipcRenderer, channels.sourcePickAndImport, { copyIntoProject }),
    importFile: (file, copyIntoProject) => {
      // Only real user-supplied Files carry a path; never accept a path string from the page.
      const absolutePath = file instanceof File ? webUtils.getPathForFile(file) : '';
      if (absolutePath === '') return Promise.resolve({ ok: false, error: 'not_found' });
      return invokeChannel(ipcRenderer, channels.sourceImport, { absolutePath, copyIntoProject });
    },
    download: (sourceId) => invokeChannel(ipcRenderer, channels.sourceDownload, { sourceId }),
    updateAngle: (input) => invokeChannel(ipcRenderer, channels.sourceUpdateAngle, input),
    setPrimary: (sourceId) => invokeChannel(ipcRenderer, channels.sourceSetPrimary, { sourceId }),
    setRemoteMeta: (input) => invokeChannel(ipcRenderer, channels.sourceSetRemoteMeta, input),
  },
  live: {
    start: (input) => invokeChannel(ipcRenderer, channels.liveStart, input),
    stop: (sourceId) => invokeChannel(ipcRenderer, channels.liveStop, { sourceId }),
    status: () => invokeChannel(ipcRenderer, channels.liveStatus, undefined),
    recover: (input) => invokeChannel(ipcRenderer, channels.liveRecover, input),
    deleteSegments: (sourceId) =>
      invokeChannel(ipcRenderer, channels.liveDeleteSegments, { sourceId }),
  },
  webstream: {
    open: (url) => invokeChannel(ipcRenderer, channels.webstreamOpen, { url }),
    status: () => invokeChannel(ipcRenderer, channels.webstreamStatus, undefined),
    record: (streamIds) => invokeChannel(ipcRenderer, channels.webstreamRecord, { streamIds }),
    close: async () => {
      await invokeChannel(ipcRenderer, channels.webstreamClose, undefined);
    },
    clearLogins: async () => {
      await invokeChannel(ipcRenderer, channels.webstreamClearLogins, undefined);
    },
  },
  windowCapture: {
    list: () => invokeChannel(ipcRenderer, channels.windowCaptureList, undefined),
    start: (request) => invokeChannel(ipcRenderer, channels.windowCaptureStart, request),
  },
  youtube: {
    add: (videoId) => invokeChannel(ipcRenderer, channels.youtubeAdd, { videoId }),
    rightsSkip: () => invokeChannel(ipcRenderer, channels.youtubeRightsSkip, undefined),
    setRightsSkip: (skip) => invokeChannel(ipcRenderer, channels.youtubeSetRightsSkip, { skip }),
  },
  drive: {
    status: () => invokeChannel(ipcRenderer, channels.driveStatus, undefined),
    pick: () => invokeChannel(ipcRenderer, channels.drivePick, undefined),
    cancelPick: async () => {
      await invokeChannel(ipcRenderer, channels.driveCancelPick, undefined);
    },
    signOut: () => invokeChannel(ipcRenderer, channels.driveSignOut, undefined),
    setClient: (client) => invokeChannel(ipcRenderer, channels.driveSetClient, client),
  },
  filters: {
    list: () => invokeChannel(ipcRenderer, channels.filterList, undefined),
    save: (input) => invokeChannel(ipcRenderer, channels.filterSave, input),
    delete: (id) => invokeChannel(ipcRenderer, channels.filterDelete, { id }),
  },
  stats: {
    exportCsv: (input) => invokeChannel(ipcRenderer, channels.statsExportCsv, input),
  },
  interop: {
    exportOfa: () => invokeChannel(ipcRenderer, channels.interopExportOfa, undefined),
    exportSportscode: (options) =>
      invokeChannel(ipcRenderer, channels.interopExportSportscode, { options }),
    importOfa: () => invokeChannel(ipcRenderer, channels.interopImportOfa, undefined),
    importSportscode: () => invokeChannel(ipcRenderer, channels.interopImportSportscode, undefined),
    exportTagsCsv: (options) =>
      invokeChannel(ipcRenderer, channels.interopExportTagsCsv, { options }),
  },
  template: {
    list: () => invokeChannel(ipcRenderer, channels.templateList, undefined),
    get: (id) => invokeChannel(ipcRenderer, channels.templateGet, { id }),
    create: (template) => invokeChannel(ipcRenderer, channels.templateCreate, template),
    update: (template) => invokeChannel(ipcRenderer, channels.templateUpdate, template),
    delete: (id) => invokeChannel(ipcRenderer, channels.templateDelete, { id }),
    import: (json) => invokeChannel(ipcRenderer, channels.templateImport, { json }),
    export: (id) => invokeChannel(ipcRenderer, channels.templateExport, { id }),
    getActive: () => invokeChannel(ipcRenderer, channels.templateGetActive, undefined),
    setActive: (input) => invokeChannel(ipcRenderer, channels.templateSetActive, input),
  },
  jobs: {
    cancel: (jobId) => invokeChannel(ipcRenderer, channels.jobCancel, { jobId }),
    onProgress: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, raw: unknown): void => {
        const parsed = jobProgressPushSchema.safeParse(raw);
        if (!parsed.success) return;
        listener(parsed.data);
      };
      ipcRenderer.on(JOB_PROGRESS_EVENT, handler);
      return () => {
        ipcRenderer.removeListener(JOB_PROGRESS_EVENT, handler);
      };
    },
  },
  tags: {
    list: () => invokeChannel(ipcRenderer, channels.tagList, undefined),
    create: (input) => invokeChannel(ipcRenderer, channels.tagCreate, input),
    update: (input) => invokeChannel(ipcRenderer, channels.tagUpdate, input),
    delete: (id) => invokeChannel(ipcRenderer, channels.tagDelete, { id }),
    links: {
      list: () => invokeChannel(ipcRenderer, channels.tagLinkList, undefined),
      create: (input) => invokeChannel(ipcRenderer, channels.tagLinkCreate, input),
      delete: (id) => invokeChannel(ipcRenderer, channels.tagLinkDelete, { id }),
    },
  },
  milestones: {
    state: () => invokeChannel(ipcRenderer, channels.milestoneState, undefined),
    create: (input) => invokeChannel(ipcRenderer, channels.milestoneCreate, input),
    update: (input) => invokeChannel(ipcRenderer, channels.milestoneUpdate, input),
    setPeriodMinutes: (minutes) =>
      invokeChannel(ipcRenderer, channels.milestoneSetPeriodMinutes, { minutes }),
    delete: (id) => invokeChannel(ipcRenderer, channels.milestoneDelete, { id }),
  },
  edit: {
    undo: () => invokeChannel(ipcRenderer, channels.editUndo, undefined),
    redo: () => invokeChannel(ipcRenderer, channels.editRedo, undefined),
    historyState: () => invokeChannel(ipcRenderer, channels.editHistoryState, undefined),
    onHistoryChange: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, raw: unknown): void => {
        const parsed = editHistoryPushSchema.safeParse(raw);
        if (!parsed.success) return;
        listener(parsed.data);
      };
      ipcRenderer.on(EDIT_HISTORY_EVENT, handler);
      return () => {
        ipcRenderer.removeListener(EDIT_HISTORY_EVENT, handler);
      };
    },
  },
};

contextBridge.exposeInMainWorld('ofa', api);
