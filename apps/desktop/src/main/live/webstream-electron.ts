// SPDX-License-Identifier: GPL-3.0-only
// Electron glue for the web-stream source (M5 LIVE-1): the only file that touches
// BrowserWindow / session. Policy lives in webstream-window.ts, detection in
// webstream-detector.ts — both unit-tested without Electron.
import { parseHlsPlaylist, parseLiveUrl } from '@ofa/core';
import { BrowserWindow, session, type BrowserWindowConstructorOptions } from 'electron';
import type { LiveService } from './live-service';
import type { ProjectService } from '../project/project-service';
import { createSessionFetchText, createWebstreamDetector } from './webstream-detector';
import { createWebstreamService, type WebstreamService } from './webstream-service';
import {
  createWebstreamWindowManager,
  hardenWebstreamSession,
  WEBSTREAM_PARTITION,
  WEBSTREAM_WEB_PREFERENCES,
  type WebWindowLike,
} from './webstream-window';

/** The web-stream window and its popups while they exist (offered for window capture). */
const openWindows = new Set<BrowserWindow>();

function wrapWindow(win: BrowserWindow): WebWindowLike {
  openWindows.add(win);
  win.once('closed', () => {
    openWindows.delete(win);
  });
  const contents = win.webContents;
  return {
    loadURL: (url) => win.loadURL(url),
    close: () => {
      win.close();
    },
    isDestroyed: () => win.isDestroyed(),
    setTitle: (title) => {
      win.setTitle(title);
    },
    focus: () => {
      win.focus();
    },
    onClosed: (listener) => {
      win.once('closed', listener);
    },
    lockTitle: () => {
      contents.on('page-title-updated', (event) => {
        event.preventDefault();
      });
    },
    onWillNavigate: (listener) => {
      // Redirects (server side) are checked too: they would bypass will-navigate.
      contents.on('will-navigate', (event, url) => {
        listener(event, url);
      });
      contents.on('will-redirect', (event, url) => {
        listener(event, url);
      });
    },
    onDidNavigate: (listener) => {
      contents.on('did-navigate', (_event, url) => {
        listener(url);
      });
    },
    setPopupPolicy: (decide) => {
      contents.setWindowOpenHandler(({ url }) =>
        decide(url) === 'allow'
          ? {
              action: 'allow',
              overrideBrowserWindowOptions: {
                autoHideMenuBar: true,
                webPreferences: { ...WEBSTREAM_WEB_PREFERENCES },
              },
            }
          : { action: 'deny' },
      );
    },
    onChildCreated: (listener) => {
      contents.on('did-create-window', (child) => {
        if (child instanceof BrowserWindow) listener(wrapWindow(child));
      });
    },
  };
}

export interface WebstreamRuntime {
  service: WebstreamService;
  /** desktopCapturer ids of the open web-stream windows (SRC-5). */
  windowIds(): string[];
  /** App quit: close the window and stop listening. */
  dispose(): void;
}

export function createElectronWebstream(deps: {
  projects: Pick<ProjectService, 'current'>;
  live: Pick<LiveService, 'startFromWebstream'>;
  /** Logins were cleared: other copies of the session (stored for LIVE-5) must go too. */
  onLoginsCleared: () => Promise<void>;
}): WebstreamRuntime {
  const ses = session.fromPartition(WEBSTREAM_PARTITION);
  hardenWebstreamSession({
    setPermissionRequestHandler: (handler) => {
      ses.setPermissionRequestHandler(handler);
    },
    setPermissionCheckHandler: (handler) => {
      ses.setPermissionCheckHandler(handler);
    },
    onWillDownload: (listener) => {
      ses.on('will-download', listener);
    },
  });

  const fetchText = createSessionFetchText((url, init) => ses.fetch(url, init));
  const detector = createWebstreamDetector({
    webRequest: ses.webRequest,
    fetchText,
    parse: parseHlsPlaylist,
    // The recorder only takes `…/name.m3u8` URLs (core parseLiveUrl): list nothing else.
    isRecordable: (url) => parseLiveUrl(url)?.kind === 'hls',
  });

  const options: BrowserWindowConstructorOptions = {
    width: 1100,
    height: 760,
    autoHideMenuBar: true,
    backgroundColor: '#0D1012',
    webPreferences: { ...WEBSTREAM_WEB_PREFERENCES },
  };
  const window = createWebstreamWindowManager({
    createWindow: () => wrapWindow(new BrowserWindow(options)),
    // The OS window was closed: forget streams and the captured Cookie/Authorization.
    onClosed: () => {
      detector.reset();
    },
  });
  const service = createWebstreamService({
    ...deps,
    window,
    detector,
    fetchText,
    cookieHeader: async (url) => {
      const cookies = await ses.cookies.get({ url });
      return cookies.length === 0 ? null : cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    },
    clearSession: async () => {
      await ses.clearStorageData();
      await ses.clearCache();
      await ses.clearAuthCache();
      await deps.onLoginsCleared();
    },
  });
  return {
    service,
    windowIds: () =>
      [...openWindows].filter((w) => !w.isDestroyed()).map((w) => w.getMediaSourceId()),
    dispose: () => {
      window.close();
      detector.dispose();
    },
  };
}
