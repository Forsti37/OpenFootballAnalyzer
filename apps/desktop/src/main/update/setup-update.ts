// SPDX-License-Identifier: GPL-3.0-only
// The Electron side of SYS-3: when to look, and what happens on quit.
import { join } from 'node:path';
import type { UpdateStatus } from '@ofa/ipc';
import { app, type BrowserWindow } from 'electron';
import { launchInstallerAfterExit } from './launch-installer';
import { GITHUB_SOURCE, type UpdateSource } from './release-feed';
import { createUpdateService, type UpdateService } from './update-service';

/** Starting up and opening a match come first. */
const FIRST_CHECK_MS = 10_000;
const TICK_MS = 15 * 60_000;

export interface Updates extends UpdateService {
  /** Windows is shutting down: that is no moment to start an installer. */
  watchWindow(window: BrowserWindow): void;
  /** Last step of quitting, after recordings and databases are closed. */
  installOnQuit(): void;
}

/** e2e (never the packaged app) talks to a server on this PC instead of GitHub. */
function updateSource(): UpdateSource | null {
  if (app.isPackaged) return GITHUB_SOURCE;
  const feed = process.env.OFA_E2E_UPDATE_FEED;
  if (!feed) return null;
  return {
    latestUrl: `${feed}/latest`,
    downloadPrefix: `${feed}/download/`,
    isTrustedUrl: (url) => url.startsWith(`${feed}/`),
  };
}

export function setupUpdates(options: {
  isRecording: () => boolean;
  isAutomatic: () => boolean;
  onStatus: (status: UpdateStatus) => void;
}): Updates {
  let shuttingDown = false;
  const service = createUpdateService({
    ...options,
    currentVersion: app.getVersion(),
    source: updateSource(),
    dir: join(app.getPath('userData'), 'updates'),
    // Node's fetch, not Electron's: only this one tells the address after redirects.
    fetch: (url, init) => fetch(url, init),
  });
  const tick = (): void => {
    service.tick().catch((error: unknown) => {
      console.error('Update check failed', error);
    });
  };
  if (app.isPackaged) {
    setTimeout(tick, FIRST_CHECK_MS);
    setInterval(tick, TICK_MS);
  }

  return {
    ...service,
    watchWindow: (window) => {
      window.on('session-end', () => {
        shuttingDown = true;
      });
    },
    installOnQuit: () => {
      if (shuttingDown) return;
      // The databases are closed after this: nothing may be thrown here.
      try {
        const installer = service.readyInstaller();
        if (installer && app.isPackaged) {
          launchInstallerAfterExit({ ...installer, exe: app.getPath('exe') });
        }
      } catch (error) {
        console.error('Starting the update failed', error);
      }
    },
  };
}
