// SPDX-License-Identifier: GPL-3.0-only
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { hostname, userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  app,
  BrowserWindow,
  dialog,
  powerSaveBlocker,
  safeStorage,
  session,
  shell,
} from 'electron';
import {
  closeAppDatabase,
  openAppDatabaseWithRecovery,
  type AppDatabase,
} from './db/open-database';
import { createSqliteKeymapStore } from './db/sqlite-keymap-store';
import { createSqliteSettingsStore } from './db/sqlite-settings-store';
import { trackCrashConsent } from './diagnostics/crash-consent';
import { setupDiagnostics, type Diagnostics } from './diagnostics/setup-diagnostics';
import { createHistoryService } from './edit/history-service';
import { createAngleService } from './project/angle-service';
import { createLayoutAwareSettings } from './edit/layout-history';
import { broadcastProjectState, broadcastUpdateStatus, registerIpcHandlers } from './ipc-handlers';
import { JobRunner } from './jobs/job-runner';
import { setupGoogle } from './google/setup-google';
import { createKeepAwake } from './live/keep-awake';
import { createLiveService, type LiveService } from './live/live-service';
import { createStreamSecretStore } from './live/stream-secret-store';
import { createElectronWebstream, type WebstreamRuntime } from './live/webstream-electron';
import {
  getCaptureWindows,
  openElectronCapture,
  ownWindowIds,
} from './live/window-capture-electron';
import { createWindowCaptureService } from './live/window-capture-service';
import { createLibraryService } from './library/library-service';
import { createOfaJsonService } from './interop/ofa-json-service';
import { resolveFfmpegDir, resolveFfmpegPath, resolveFfprobePath } from './media/ffmpeg-path';
import { resolveYtdlpPath } from './media/ytdlp-path';
import { YOUTUBE_EMBED_ORIGIN, youtubeEmbedFrameSrc } from './youtube/embed-url';
import {
  handleMediaProtocol,
  registerMediaRoot,
  registerMediaScheme,
  unregisterMediaRoot,
} from './media/media-protocol';
import { createProjectService, type ProjectService } from './project/project-service';
import { createRecentProjects } from './project/recent-projects';
import { createSourceService } from './project/source-service';
import { createMilestoneService } from './project/milestone-service';
import { createTagLinkService } from './tag/link-service';
import { createTagService } from './tag/tag-service';
import { createFilterService } from './tag/filter-service';
import { createTemplateService } from './tag/template-service';
import { createTemplateSnapshotService } from './template/template-snapshot-service';
import { setMediaDevOrigin } from './media/media-cors';
import { setupUpdates, type Updates } from './update/setup-update';
import { isTrustedAppUrl, type AppTrust } from './trusted-origin';

const APP_TITLE = 'OpenFootballAnalyzer';
// Matches DESIGN.md --bg so the window never flashes white before React paints.
const WINDOW_BACKGROUND = '#0D1012';

const devServerUrl = process.env.ELECTRON_RENDERER_URL;
const useDevServer = !app.isPackaged && devServerUrl !== undefined;
const rendererIndexPath = join(__dirname, '../renderer/index.html');
const trust: AppTrust = {
  appIndexUrl: pathToFileURL(rendererIndexPath).href,
  devOrigin: useDevServer ? new URL(devServerUrl).origin : null,
};

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    title: APP_TITLE,
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    backgroundColor: WINDOW_BACKGROUND,
    autoHideMenuBar: true,
    webPreferences: {
      // Sandboxed preloads must be CommonJS, hence the package is not "type": "module".
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webviewTag: false,
      spellcheck: false,
    },
  });

  mainWindow = win;
  // The hidden capture window (SRC-5) would keep `window-all-closed` from firing and leave a
  // recording running without any UI. Quitting stops and saves it (see `before-quit`).
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = undefined;
    if (process.platform !== 'darwin') app.quit();
  });
  win.once('ready-to-show', () => {
    win.show();
  });
  lockNavigation(win);
  // A crashed renderer (e.g. a video decoder failure) otherwise vanishes silently; print why so
  // "page closed" in e2e/CI can be diagnosed too.
  win.webContents.on('render-process-gone', (_event, details) => {
    console.error('Renderer process gone', details);
  });
  diagnostics?.watchWindow(win.webContents);
  updates?.watchWindow(win);

  if (useDevServer) {
    void win.loadURL(devServerUrl);
  } else {
    void win.loadFile(rendererIndexToLoad());
  }
  return win;
}

/**
 * Production CSP only frames youtube-nocookie. Unpackaged e2e may also frame the local fake
 * embed origin from OFA_E2E_YOUTUBE_EMBED_BASE; the patched HTML sits next to the real one so
 * relative asset URLs keep working.
 */
function rendererIndexToLoad(): string {
  if (app.isPackaged) return rendererIndexPath;
  const extra = youtubeEmbedFrameSrc({
    isPackaged: false,
    e2eEmbedBase: process.env.OFA_E2E_YOUTUBE_EMBED_BASE,
  }).filter((origin) => origin !== 'https://www.youtube-nocookie.com');
  if (extra.length === 0) return rendererIndexPath;
  const html = readFileSync(rendererIndexPath, 'utf8');
  const patched = html.replace(
    'frame-src https://www.youtube-nocookie.com',
    `frame-src https://www.youtube-nocookie.com ${extra.join(' ')}`,
  );
  const dest = join(dirname(rendererIndexPath), 'e2e-index.html');
  writeFileSync(dest, patched, 'utf8');
  return dest;
}

// No remote code (CONTRIBUTING.md): the app window never opens popups and never navigates away
// from its own index.html or, in development, the local Vite dev server.
function lockNavigation(win: BrowserWindow): void {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isYoutubeBrowseUrl(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!isTrustedAppUrl(url, trust)) event.preventDefault();
  });
}

function isYoutubeBrowseUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'www.youtube.com' ||
        parsed.hostname === 'youtube.com' ||
        parsed.hostname === 'www.youtube-nocookie.com')
    );
  } catch {
    return false;
  }
}

// Tests (e2e) run against a throwaway profile; never honoured in the packaged app.
const testUserDataDir = process.env.OFA_USER_DATA_DIR;
if (!app.isPackaged && testUserDataDir) app.setPath('userData', testUserDataDir);
const testProjectsDir = !app.isPackaged ? process.env.OFA_PROJECTS_DIR : undefined;

function isProcessAlive(pid: number): boolean {
  try {
    // Signal 0 checks existence only. EPERM means it exists but belongs to someone else.
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

registerMediaScheme();

let database: AppDatabase | undefined;
let projects: ProjectService | undefined;
let live: LiveService | undefined;
let webstream: WebstreamRuntime | undefined;
let mainWindow: BrowserWindow | undefined;
let diagnostics: Diagnostics | undefined;
let updates: Updates | undefined;
let quitAfterLive = false;

// A second start shows the open window: two instances would write to the same app database.
const isFirstInstance = app.requestSingleInstanceLock();
if (!isFirstInstance) app.quit();
let crashReportsEnabled = (): boolean => false;
if (isFirstInstance) diagnostics = setupDiagnostics(() => crashReportsEnabled());
app.on('second-instance', () => {
  if (!mainWindow || mainWindow.isDestroyed()) {
    // The window is closed but a recording is still being saved: say so instead of doing nothing.
    if (quitAfterLive) {
      void dialog.showMessageBox({
        message:
          'OFA speichert noch die Aufnahme. Bitte gleich noch einmal starten.\n\n' +
          'OFA is still saving the recording. Please start it again in a moment.',
      });
    }
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

void app.whenReady().then(() => {
  if (!diagnostics) return;
  app.setAppUserModelId('org.openfootballanalyzer.app');
  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(({ url }) => {
      if (isYoutubeBrowseUrl(url)) void shell.openExternal(url);
      return { action: 'deny' };
    });
  });
  // The app UI needs no browser permissions (camera, notifications, …). Window capture (SRC-5)
  // is granted only to its own hidden window on a separate partition.
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false);
  });
  // Migrations are copied next to the main bundle at build time (see electron.vite.config.ts).
  const databasePath = join(app.getPath('userData'), 'ofa.sqlite');
  try {
    const opened = openAppDatabaseWithRecovery(databasePath, join(__dirname, 'migrations'));
    database = opened.db;
    if (opened.quarantinedTo) {
      console.warn(`App database was unreadable and was moved to ${opened.quarantinedTo}`);
    }
  } catch (error) {
    // Main has no i18n yet, and the UI is not up: show a bilingual message and exit cleanly
    // instead of hanging without a window.
    const detail = error instanceof Error ? error.message : String(error);
    dialog.showErrorBox(
      'OpenFootballAnalyzer',
      `Die App-Datenbank konnte nicht geöffnet werden (${databasePath}). Läuft die App bereits?\n` +
        `The app database could not be opened. Is the app already running?\n\n${detail}`,
    );
    app.exit(1);
    return;
  }
  setMediaDevOrigin(trust.devOrigin);
  handleMediaProtocol();
  const recent = createRecentProjects(database);
  const jobs = new JobRunner();
  // electron-vite main bundle lives at apps/desktop/out/main → four levels up is the repo root.
  const projectRoot = join(__dirname, '../../../..');
  const ffprobePath = (): string => {
    const bundled = resolveFfprobePath({
      isPackaged: app.isPackaged,
      resourcesPath: process.resourcesPath,
      projectRoot,
    });
    // BtbN pin is win64; Linux/macOS CI/dev fall back to a system ffprobe on PATH.
    if (existsSync(bundled)) return bundled;
    return process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe';
  };
  const history = createHistoryService();
  projects = createProjectService({
    migrationsFolder: join(__dirname, 'project-migrations'),
    recent,
    instance: {
      instanceId: randomUUID(),
      host: hostname(),
      user: userInfo().username,
      pid: process.pid,
      appVersion: app.getVersion(),
    },
    isProcessAlive,
    onOpened: (id, root) => {
      // Project-session undo stack: opening another match starts a fresh history.
      history.clear();
      registerMediaRoot(id, root);
      // Linked sources are re-registered when the renderer calls source:list.
    },
    onClosed: (id) => {
      history.clear();
      live?.onProjectClosed(id);
      unregisterMediaRoot(id);
    },
    onLockLost: (state) => {
      // Undo would try to write into a project this instance no longer owns.
      history.clear();
      broadcastProjectState(state);
    },
  });
  const google = setupGoogle();
  const youtubeEmbed = {
    isPackaged: app.isPackaged,
    e2eEmbedBase: process.env.OFA_E2E_YOUTUBE_EMBED_BASE,
  };
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['https://www.youtube-nocookie.com/*'] },
    (details, callback) => {
      details.requestHeaders.Referer = `${YOUTUBE_EMBED_ORIGIN}/`;
      callback({ requestHeaders: details.requestHeaders });
    },
  );
  const ytdlpPath = (): string => {
    const stub = !app.isPackaged ? process.env.OFA_E2E_YTDLP?.trim() : undefined;
    if (stub) return stub;
    const bundled = resolveYtdlpPath({
      isPackaged: app.isPackaged,
      resourcesPath: process.resourcesPath,
      projectRoot,
    });
    if (existsSync(bundled)) return bundled;
    return process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
  };
  const ffmpegDir = (): string => {
    const bundled = resolveFfmpegDir({
      isPackaged: app.isPackaged,
      resourcesPath: process.resourcesPath,
      projectRoot,
    });
    if (existsSync(bundled)) return bundled;
    return bundled;
  };
  const sources = createSourceService({
    projects,
    jobs,
    resolveFfprobePath: ffprobePath,
    youtubeEmbed,
    resolveYtdlpPath: ytdlpPath,
    resolveFfmpegDir: ffmpegDir,
    ...(google.e2eRemoteProbe ? { probeRemoteMedia: google.e2eRemoteProbe } : {}),
  });
  const ffmpegPath = (): string => {
    const bundled = resolveFfmpegPath({
      isPackaged: app.isPackaged,
      resourcesPath: process.resourcesPath,
      projectRoot,
    });
    if (existsSync(bundled)) return bundled;
    return process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  };
  const secretStore = createStreamSecretStore({
    filePath: join(app.getPath('userData'), 'live-urls.bin'),
    cipher: safeStorage,
  });
  // A crashed recording can be continued for a day (LIVE-5); older secrets are dropped.
  void secretStore.dropExpired().catch(() => undefined);
  live = createLiveService({
    projects,
    jobs,
    sources,
    resolveFfmpegPath: ffmpegPath,
    resolveFfprobePath: ffprobePath,
    // Full stream URLs may carry tokens: encrypted in userData, never in the project folder.
    secretStore,
    // PC sound is recorded: mute the app, or rewinding would be recorded a second time.
    onSoundCapture: (active) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.setAudioMuted(active);
    },
    onActiveChange: createKeepAwake(powerSaveBlocker),
  });
  webstream = createElectronWebstream({
    projects,
    live,
    onLoginsCleared: () => secretStore.dropWithHeaders(),
  });
  const windowCapture = createWindowCaptureService({
    live,
    getWindows: getCaptureWindows,
    ownWindowIds,
    webstreamWindowIds: () => webstream?.windowIds() ?? [],
    openCapture: openElectronCapture,
  });
  const consent = trackCrashConsent(createSqliteSettingsStore(database));
  const settings = createLayoutAwareSettings(consent.settings, history);
  // Before this point (database, migrations) consent is unknown: a crash there only gets a log line.
  crashReportsEnabled = consent.enabled;
  const tags = createTagService({ projects, history });
  const tagLinks = createTagLinkService({ projects, history });
  const milestones = createMilestoneService({ projects, history });
  const angles = createAngleService({ projects, history, sources });
  const templates = createTemplateSnapshotService({ projects, history });
  const templateLibrary = createTemplateService({ db: database });
  templateLibrary.seedBuiltins();
  const filters = createFilterService({ db: database });
  const defaultProjectsFolder =
    testProjectsDir ?? join(app.getPath('documents'), 'OpenFootballAnalyzer');
  const library = createLibraryService({
    db: database,
    projects,
    projectsFolder: () => settings.get().projectsFolder ?? defaultProjectsFolder,
  });
  const ofaJson = createOfaJsonService({
    projects,
    templates: templateLibrary,
    recent,
    appInfo: () => ({ name: app.getName(), version: app.getVersion() }),
    projectsFolder: () => settings.get().projectsFolder ?? defaultProjectsFolder,
  });
  // e2e may load a patched index so CSP can frame the local fake YouTube embed.
  if (!useDevServer) trust.appIndexUrl = pathToFileURL(rendererIndexToLoad()).href;
  updates = setupUpdates({
    isRecording: () => live?.hasActive() ?? false,
    isAutomatic: () => settings.get().autoUpdate,
    onStatus: broadcastUpdateStatus,
  });
  registerIpcHandlers(
    {
      settings,
      googleAuth: google.auth,
      driveClient: google.drive,
      keymap: createSqliteKeymapStore(database),
      projects,
      recent,
      library,
      sources,
      live,
      webstream: webstream.service,
      windowCapture,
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
      angles,
      ofaJson,
      defaultProjectsFolder,
    },
    trust,
  );
  createMainWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

// Running recordings are stopped cleanly (ENDLIST) and remuxed before the app exits.
app.on('before-quit', (event) => {
  if (quitAfterLive || !live?.hasActive()) return;
  event.preventDefault();
  quitAfterLive = true;
  void live.stopAll().finally(() => {
    app.quit();
  });
});

app.on('will-quit', () => {
  // Closing the web-stream window never stops recordings; on quit they were stopped above.
  webstream?.dispose();
  webstream = undefined;
  // Release the project lock first so the other PC does not see this instance as live.
  projects?.close();
  projects = undefined;
  // Asked before the settings are closed; the installer itself waits until OFA has ended.
  // Not after quitting during a recording: the user may want to start again and go on recording.
  if (!quitAfterLive) updates?.installOnQuit();
  updates = undefined;
  if (database) closeAppDatabase(database);
  database = undefined;
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
