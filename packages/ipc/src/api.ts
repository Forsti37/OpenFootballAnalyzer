// SPDX-License-Identifier: GPL-3.0-only
// Shape of `window.ofa`, the only door from the renderer to the main process.
import type { UpdateStatus } from './update';
import type { CrashReport, DiagnosticsExportResult } from './diagnostics';
import type {
  AppInfo,
  AppSettings,
  AppSettingsPatch,
  InteropImportOfaResult,
  InteropImportSportscodeResult,
  KeymapImportResult,
  KeymapOverridesDto,
  Language,
  KeymapResetRequest,
  ProjectResult,
  ProjectState,
  RecentProject,
} from './channels';
import type { EditHistoryState, EditRedoResult, EditUndoResult } from './edit';
import type { SavedFilterDto, SavedFilterSave } from './filters';
import type {
  InteropExportOfaResult,
  SportscodeExportOptions,
  TagsCsvExportOptions,
} from './interop';
import type { StatsExportCsv, StatsExportCsvResult } from './stats';
import type { JobProgressEvent } from './jobs';
import type {
  DeleteResult,
  MatchCreate,
  MatchCreateResult,
  MatchListItem,
  MatchSearch,
  Player,
  PlayerCreate,
  PlayerResult,
  PlayerSnapshot,
  PlayersResult,
  PlayerUpdate,
  Season,
  SeasonCreate,
  SeasonResult,
  SeasonUpdate,
  SquadReplace,
  Team,
  TeamCreate,
  TeamResult,
  TeamUpdate,
} from './library';
import type { DrivePickResult, DriveSetClient, DriveStatus, SourceDownloadResult } from './drive';
import type { AngleResult, AngleUpdate, SourceImportResult, VideoSourceDto } from './sources';
import type {
  YoutubeAddResult,
  YoutubeRemoteMeta,
  YoutubeRemoteMetaResult,
  YoutubeRightsSkip,
} from './youtube';
import type {
  LiveDeleteSegmentsResult,
  LiveRecoverRequest,
  LiveRecoverResult,
  LiveStartRequest,
  LiveStartResult,
  LiveStatus,
  LiveStopResult,
} from './live';
import type { WebstreamOpenResult, WebstreamRecordResult, WebstreamStatus } from './webstream';
import type {
  WindowCaptureList,
  WindowCaptureStartRequest,
  WindowCaptureStartResult,
} from './window-capture';
import type {
  MilestoneCreate,
  MilestoneResult,
  MilestoneState,
  MilestoneUpdate,
} from './milestones';
import type { TagLinkCreate, TagLinkDeleteResult, TagLinkDto, TagLinkResult } from './tag-links';
import type { TagCreate, TagDeleteResult, TagDto, TagResult, TagUpdate } from './tags';
import type {
  ActiveTemplateResult,
  ActiveTemplateSet,
  ActiveTemplateSnapshot,
  TagTemplate,
  TemplateDeleteResult,
  TemplateExportResult,
  TemplateResult,
  TemplateSummary,
} from './templates';

export interface OfaApi {
  app: {
    getInfo(): Promise<AppInfo>;
    /** The guide on GitHub, in the browser. */
    openHelp(language: Language): Promise<null>;
  };
  /** SYS-3. */
  updates: {
    status(): Promise<UpdateStatus>;
    checkNow(): Promise<UpdateStatus>;
    onStatus(listener: (status: UpdateStatus) => void): () => void;
  };
  /** SYS-4/5. Nothing here sends data anywhere. */
  diagnostics: {
    exportFile(): Promise<DiagnosticsExportResult>;
    crashReport(): Promise<CrashReport | null>;
    dismissCrash(): Promise<null>;
    /** Report into the clipboard, empty issue in the browser: the user pastes and sends. */
    reportOnGithub(): Promise<null>;
  };
  settings: {
    get(): Promise<AppSettings>;
    update(patch: AppSettingsPatch): Promise<AppSettings>;
    chooseProjectsFolder(): Promise<AppSettings>;
  };
  project: {
    current(): Promise<ProjectState | null>;
    create(name: string): Promise<ProjectResult>;
    openRecent(path: string): Promise<ProjectResult>;
    pickAndOpen(): Promise<ProjectResult | null>;
    takeOver(): Promise<ProjectResult>;
    close(): Promise<null>;
    recent(): Promise<RecentProject[]>;
    forgetRecent(path: string): Promise<RecentProject[]>;
    /** Own squad from the project match snapshot (empty when none). */
    ownSquad(): Promise<PlayerSnapshot[]>;
    /** Main changed the open project on its own, e.g. read-only after another PC took over. */
    onStateChange(listener: (state: ProjectState | null) => void): () => void;
  };
  keymap: {
    get(): Promise<KeymapOverridesDto>;
    set(overrides: KeymapOverridesDto): Promise<KeymapOverridesDto>;
    reset(request?: KeymapResetRequest): Promise<KeymapOverridesDto>;
    export(): Promise<string>;
    import(text: string): Promise<KeymapImportResult>;
  };
  library: {
    listTeams(): Promise<Team[]>;
    createTeam(input: TeamCreate): Promise<TeamResult>;
    updateTeam(input: TeamUpdate): Promise<TeamResult>;
    deleteTeam(id: string): Promise<DeleteResult>;
    listSeasons(teamId: string): Promise<Season[]>;
    createSeason(input: SeasonCreate): Promise<SeasonResult>;
    updateSeason(input: SeasonUpdate): Promise<SeasonResult>;
    deleteSeason(id: string): Promise<DeleteResult>;
    listPlayers(seasonId: string): Promise<Player[]>;
    createPlayer(input: PlayerCreate): Promise<PlayerResult>;
    updatePlayer(input: PlayerUpdate): Promise<PlayerResult>;
    deletePlayer(id: string): Promise<DeleteResult>;
    replaceSquad(input: SquadReplace): Promise<PlayersResult>;
    listMatches(filter?: MatchSearch): Promise<MatchListItem[]>;
    createMatch(input: MatchCreate): Promise<MatchCreateResult>;
    openMatch(id: string): Promise<ProjectResult>;
    deleteMatch(id: string): Promise<DeleteResult>;
  };
  source: {
    list(): Promise<VideoSourceDto[]>;
    pickAndImport(copyIntoProject: boolean): Promise<SourceImportResult | null>;
    /**
     * Imports a File the user dropped or picked (drag & drop, <input type=file>). The path is
     * resolved in preload via Electron webUtils, so the renderer can never name an arbitrary
     * path itself (CONTRIBUTING.md). A File built in JS has no path and yields `not_found`.
     * Typed as `object` so `@ofa/ipc` stays free of DOM lib types.
     */
    importFile(file: object, copyIntoProject: boolean): Promise<SourceImportResult>;
    /** Download a streamed Drive or YouTube source into the project (job); the source becomes local. */
    download(sourceId: string): Promise<SourceDownloadResult>;
    /** SYNC-1/2: label and offset of an angle (undoable). */
    updateAngle(input: AngleUpdate): Promise<AngleResult>;
    /** Makes another angle the main video; only while the project has no tags (undoable). */
    setPrimary(sourceId: string): Promise<AngleResult>;
    /** Store duration (and optional size) reported by the YouTube player, once. */
    setRemoteMeta(input: YoutubeRemoteMeta): Promise<YoutubeRemoteMetaResult>;
  };
  youtube: {
    /** Adds a public/unlisted YouTube video by validated 11-char id. Main builds every URL. */
    add(videoId: string): Promise<YoutubeAddResult>;
    rightsSkip(): Promise<YoutubeRightsSkip>;
    setRightsSkip(skip: boolean): Promise<YoutubeRightsSkip>;
  };
  live: {
    /** Validates the URL in main, probes it once, starts the local HLS recording (job). */
    start(input: LiveStartRequest): Promise<LiveStartResult>;
    /** Stops cleanly and starts the MP4 finalise job (segments are kept). */
    stop(sourceId: string): Promise<LiveStopResult>;
    status(): Promise<LiveStatus>;
    /** After a crash: continue a `recoverable` recording into the same video, or only save it. */
    recover(input: LiveRecoverRequest): Promise<LiveRecoverResult>;
    /** Frees disk space after finalising; asks nothing — the renderer confirms first. */
    deleteSegments(sourceId: string): Promise<LiveDeleteSegmentsResult>;
  };
  webstream: {
    /** Opens the page in the isolated window; the user logs in there himself. */
    open(url: string): Promise<WebstreamOpenResult>;
    status(): Promise<WebstreamStatus>;
    /** Records the picked streams (parallel); headers/cookies stay in main. */
    record(streamIds: string[]): Promise<WebstreamRecordResult>;
    close(): Promise<void>;
    clearLogins(): Promise<void>;
  };
  windowCapture: {
    /** Windows that can be recorded; every call replaces the ids of the previous one. */
    list(): Promise<WindowCaptureList>;
    start(request: WindowCaptureStartRequest): Promise<WindowCaptureStartResult>;
  };
  drive: {
    status(): Promise<DriveStatus>;
    /** Browser Picker → streamed sources. Resolves when the user finished, cancelled or timed out. */
    pick(): Promise<DrivePickResult>;
    cancelPick(): Promise<void>;
    signOut(): Promise<DriveStatus>;
    /** Own OAuth client (SRC-3); null = back to the bundled one. Signs out. */
    setClient(client: DriveSetClient): Promise<DriveStatus>;
  };
  jobs: {
    cancel(jobId: string): Promise<boolean>;
    onProgress(listener: (event: JobProgressEvent) => void): () => void;
  };
  filters: {
    list(): Promise<SavedFilterDto[]>;
    /** Null when the stored filter could not be written. */
    save(input: SavedFilterSave): Promise<SavedFilterDto | null>;
    delete(id: string): Promise<SavedFilterDto[]>;
  };
  stats: {
    /** Opens a save dialog (main) and writes the CSV; the renderer never supplies a path. */
    exportCsv(input: StatsExportCsv): Promise<StatsExportCsvResult>;
  };
  interop: {
    /** Save dialog + write of the project as OFA JSON (main picks the path). */
    exportOfa(): Promise<InteropExportOfaResult>;
    /** Save dialog + write of the Sportscode XML (IO-1); main picks the path. */
    exportSportscode(options: SportscodeExportOptions): Promise<InteropExportOfaResult>;
    /** Open dialog + import as a new standalone project (main opens it). */
    importOfa(): Promise<InteropImportOfaResult>;
    /** Open dialog + Sportscode XML import as a new standalone project (IO-2). */
    importSportscode(): Promise<InteropImportSportscodeResult>;
    /** Save dialog + tag-list CSV (IO-3); main picks the path. */
    exportTagsCsv(options: TagsCsvExportOptions): Promise<InteropExportOfaResult>;
  };
  template: {
    list(): Promise<TemplateSummary[]>;
    get(id: string): Promise<TagTemplate | null>;
    create(template: TagTemplate): Promise<TemplateResult>;
    update(template: TagTemplate): Promise<TemplateResult>;
    delete(id: string): Promise<TemplateDeleteResult>;
    import(json: string): Promise<TemplateResult>;
    export(id: string): Promise<TemplateExportResult>;
    /** Project snapshot (undoable). Prefer writing a full TagTemplate document. */
    getActive(): Promise<ActiveTemplateSnapshot | null>;
    setActive(input: ActiveTemplateSet): Promise<ActiveTemplateResult>;
  };
  tags: {
    list(): Promise<TagDto[]>;
    create(input: TagCreate): Promise<TagResult>;
    update(input: TagUpdate): Promise<TagResult>;
    delete(id: string): Promise<TagDeleteResult>;
    links: {
      list(): Promise<TagLinkDto[]>;
      create(input: TagLinkCreate): Promise<TagLinkResult>;
      delete(id: string): Promise<TagLinkDeleteResult>;
    };
  };
  /** SYNC-4. */
  milestones: {
    state(): Promise<MilestoneState>;
    create(input: MilestoneCreate): Promise<MilestoneResult>;
    update(input: MilestoneUpdate): Promise<MilestoneResult>;
    setPeriodMinutes(minutes: number): Promise<{ ok: boolean }>;
    delete(id: string): Promise<{ ok: boolean }>;
  };
  edit: {
    undo(): Promise<EditUndoResult>;
    redo(): Promise<EditRedoResult>;
    historyState(): Promise<EditHistoryState>;
    onHistoryChange(listener: (state: EditHistoryState) => void): () => void;
  };
}
