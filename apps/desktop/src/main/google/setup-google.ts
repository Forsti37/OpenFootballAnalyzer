// SPDX-License-Identifier: GPL-3.0-only
// Wires the Google layer to Electron: token file in userData encrypted with safeStorage, the
// system browser as the Picker opener, and the Drive client behind the ofa-media drive route.
import { join } from 'node:path';
import { app, safeStorage, shell } from 'electron';
import { setDriveMediaFetcher } from '../media/media-protocol';
import { createRemoteProbe, type ProbeRemoteMediaFn } from '../media/probe-remote-media';
import { createDriveClient, type DriveClient } from './drive-client';
import { bundledClientFromEnv, googleEndpoints, isE2eGoogle } from './google-config';
import { createGoogleAuth, type GoogleAuth } from './google-auth';
import { createTokenStore } from './token-store';

export interface GoogleServices {
  auth: GoogleAuth;
  drive: DriveClient;
  /** Set only for the e2e fake Google (plain http on 127.0.0.1); undefined = production probe. */
  e2eRemoteProbe: ProbeRemoteMediaFn | undefined;
}

/** Only https URLs reach the system browser; the e2e override talks to its own http fake. */
export function assertOpenableUrl(url: string, e2e: boolean): URL {
  const parsed = new URL(url);
  if (parsed.protocol === 'https:') return parsed;
  if (e2e && parsed.protocol === 'http:') return parsed;
  throw new Error('Refusing to open a non-https URL');
}

export function setupGoogle(): GoogleServices {
  const options = { isPackaged: app.isPackaged, e2eBase: process.env.OFA_E2E_GOOGLE_BASE };
  const endpoints = googleEndpoints(options);
  const e2e = isE2eGoogle(options);
  const auth = createGoogleAuth({
    tokenStore: createTokenStore({
      filePath: join(app.getPath('userData'), 'google-auth.bin'),
      cipher: safeStorage,
    }),
    endpoints,
    bundledClient: bundledClientFromEnv(),
    openUrl: async (url) => {
      const parsed = assertOpenableUrl(url, e2e);
      if (e2e) {
        // No browser in e2e: the fake Google server redirects straight to the loopback callback.
        await fetch(parsed, { redirect: 'follow' });
        return;
      }
      await shell.openExternal(parsed.href);
    },
  });
  const drive = createDriveClient({
    getAccessToken: () => auth.getAccessToken(),
    invalidateAccessToken: () => {
      auth.invalidateAccessToken();
    },
    driveBase: endpoints.driveBase,
  });
  setDriveMediaFetcher((id, range, signal) => drive.fetchMedia(id, range, signal));
  // e2e: the real remote probe, only additionally allowed to reach the http fake on 127.0.0.1.
  // Needs the bundled BtbN ffprobe (`pnpm ffmpeg:fetch`, as in CI); it has https/http built in.
  const e2eRemoteProbe: ProbeRemoteMediaFn | undefined = e2e
    ? createRemoteProbe({ allowPlainHttp: true })
    : undefined;
  return { auth, drive, e2eRemoteProbe };
}
