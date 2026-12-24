// SPDX-License-Identifier: GPL-3.0-only
// Electron glue for window capture (M5 SRC-5): the only file that touches desktopCapturer and
// the hidden capture window.
import { join } from 'node:path';
import { BrowserWindow, desktopCapturer, session } from 'electron';
import {
  openCaptureSession,
  type CaptureChannel,
  type CaptureSession,
} from './window-capture-host';
import type { CapturerSource } from './window-capture-service';

/** In-memory partition: shares nothing with the app or the web-stream logins. */
const CAPTURE_PARTITION = 'ofa-capture';
const THUMBNAIL = { width: 320, height: 180 };

export async function getCaptureWindows(withThumbnails: boolean): Promise<CapturerSource[]> {
  const sources = await desktopCapturer.getSources({
    types: ['window'],
    thumbnailSize: withThumbnails ? THUMBNAIL : { width: 0, height: 0 },
    fetchWindowIcons: false,
  });
  return sources.map((source) => ({
    id: source.id,
    name: source.name,
    thumbnail: withThumbnails && !source.thumbnail.isEmpty() ? source.thumbnail.toDataURL() : null,
  }));
}

export const ownWindowIds = (): string[] =>
  BrowserWindow.getAllWindows()
    .filter((win) => !win.isDestroyed())
    .map((win) => win.getMediaSourceId());

/** Opens the hidden window that captures exactly `sourceId`. */
export async function openElectronCapture(
  sourceId: string,
  options: { fps: number; audio: boolean },
): Promise<CaptureSession> {
  const ses = session.fromPartition(CAPTURE_PARTITION);
  const win = new BrowserWindow({
    show: false,
    skipTaskbar: true,
    webPreferences: {
      partition: CAPTURE_PARTITION,
      preload: join(__dirname, '../preload/capture.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      // Hidden windows are throttled by default, which would starve the encoder.
      backgroundThrottling: false,
    },
  });
  const contents = win.webContents;
  contents.on('will-navigate', (event) => {
    event.preventDefault();
  });
  ses.setPermissionRequestHandler((requester, permission, callback) => {
    callback(requester === contents && permission === 'display-capture');
  });
  // Exactly one grant, for this frame and the window main picked. The page cannot choose.
  let granted = false;
  ses.setDisplayMediaRequestHandler((request, callback) => {
    if (granted || request.frame !== contents.mainFrame) {
      callback({});
      return;
    }
    granted = true;
    callback({
      video: { id: sourceId, name: '' },
      ...(options.audio ? { audio: 'loopback' as const } : {}),
    });
  });

  const channel: CaptureChannel = {
    send: (name, payload) => {
      if (!win.isDestroyed()) contents.send(name, payload);
    },
    on: (name, listener) => {
      // Scoped to this window: no other renderer can reach these channels.
      contents.ipc.on(name, (_event, payload: unknown) => {
        listener(payload);
      });
    },
    onGone: (listener) => {
      contents.on('render-process-gone', listener);
      win.on('closed', listener);
    },
    destroy: () => {
      if (!win.isDestroyed()) win.destroy();
    },
  };
  try {
    await win.loadFile(join(__dirname, 'capture.html'));
    // getDisplayMedia needs a user activation; the user clicked "start" in the app window.
    await contents.executeJavaScript('0', true);
  } catch (error) {
    channel.destroy();
    throw error;
  }
  return openCaptureSession(channel, options);
}
