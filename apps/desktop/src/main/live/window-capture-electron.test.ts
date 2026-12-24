// SPDX-License-Identifier: GPL-3.0-only
import { EventEmitter } from 'node:events';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type MediaHandler = (request: { frame: unknown }, callback: (grant: object) => void) => void;
type PermissionHandler = (
  requester: unknown,
  permission: string,
  callback: (allowed: boolean) => void,
) => void;

interface ElectronStub {
  windows: { options: unknown; webContents: { mainFrame: object } }[];
  media: unknown;
  permission: unknown;
}
const electron = vi.hoisted((): ElectronStub => ({ windows: [], media: null, permission: null }));

vi.mock('electron', () => ({
  BrowserWindow: class {
    webContents: object;
    constructor(public options: unknown) {
      const ipc = new EventEmitter();
      this.webContents = {
        mainFrame: {},
        ipc,
        on: () => undefined,
        executeJavaScript: () => Promise.resolve(),
        send: (name: string) => {
          if (name === 'capture:open')
            queueMicrotask(() =>
              ipc.emit('capture:ready', {}, { width: 1920, height: 1080, audio: true }),
            );
        },
      };
      electron.windows.push(this as never);
    }
    loadFile = () => Promise.resolve();
    on = () => undefined;
    isDestroyed = () => false;
    destroy = () => undefined;
  },
  desktopCapturer: {},
  session: {
    fromPartition: () => ({
      setPermissionRequestHandler: (handler: unknown) => (electron.permission = handler),
      setDisplayMediaRequestHandler: (handler: unknown) => (electron.media = handler),
    }),
  },
}));

const { openElectronCapture } = await import('./window-capture-electron');

function requestMedia(frame: unknown): object {
  let result: object = {};
  (electron.media as MediaHandler)({ frame }, (grant) => {
    result = grant;
  });
  return result;
}

describe('openElectronCapture', () => {
  beforeEach(() => {
    electron.windows.length = 0;
  });

  it('grants the picked window exactly once, to its own main frame only', async () => {
    await openElectronCapture('window:42:0', { fps: 30, audio: true });
    const contents = electron.windows[0]?.webContents;
    expect(requestMedia({})).toEqual({});
    expect(requestMedia(contents?.mainFrame)).toEqual({
      video: { id: 'window:42:0', name: '' },
      audio: 'loopback',
    });
    expect(requestMedia(contents?.mainFrame)).toEqual({});
  });

  it('allows no other permission and no other page; the window is hidden and sandboxed', async () => {
    await openElectronCapture('window:42:0', { fps: 30, audio: false });
    const contents = electron.windows[0]?.webContents;
    const allowed = (requester: unknown, permission: string): boolean => {
      let result = false;
      (electron.permission as PermissionHandler)(requester, permission, (value) => {
        result = value;
      });
      return result;
    };
    expect(allowed(contents, 'display-capture')).toBe(true);
    expect(allowed(contents, 'media')).toBe(false);
    expect(allowed({}, 'display-capture')).toBe(false);
    expect(requestMedia(contents?.mainFrame)).not.toHaveProperty('audio');
    expect(electron.windows[0]?.options).toMatchObject({
      show: false,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
  });
});
