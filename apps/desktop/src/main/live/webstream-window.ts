// SPDX-License-Identifier: GPL-3.0-only
// M5 LIVE-1: the isolated browser window in which the user opens the club's stream page and logs
// in himself. Everything Electron-specific is behind small interfaces so the policy (what may be
// opened, navigated, requested, downloaded) is unit-testable without a real window.
//
// Security: no preload (no `window.ofa` for web pages), sandbox + contextIsolation, a separate
// persistent partition whose cookies never leave this PC, every permission denied, downloads
// cancelled, only http(s) pages and popups.

export const WEBSTREAM_PARTITION = 'persist:webstream';
export const WEBSTREAM_MAX_URL_LENGTH = 4096;

/** `webPreferences` of the web-stream window and of every popup it opens. */
export const WEBSTREAM_WEB_PREFERENCES = {
  partition: WEBSTREAM_PARTITION,
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  webSecurity: true,
  // Keeps painting while covered by the app window, so it can be recorded (SRC-5).
  backgroundThrottling: false,
  // No preload on purpose.
} as const;

/**
 * The page URL the user typed: http(s) only, ≤ 4096 chars, no embedded credentials, no control
 * characters. Returns the normalised URL or null.
 */
export function validateWebstreamUrl(raw: string): string | null {
  const text = raw.trim();
  // eslint-disable-next-line no-control-regex
  if (text === '' || text.length > WEBSTREAM_MAX_URL_LENGTH || /[\u0000-\u001f\u007f\s]/.test(text))
    return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username !== '' || url.password !== '' || url.hostname === '') return null;
  return url.href.length <= WEBSTREAM_MAX_URL_LENGTH ? url.href : null;
}

/** Host (with port) shown as the window title and reported to the renderer; no path/query. */
export function webstreamHost(url: string): string | null {
  try {
    return new URL(url).host || null;
  } catch {
    return null;
  }
}

const isHttpUrl = (url: string): boolean => {
  try {
    const protocol = new URL(url).protocol;
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
};

/** Popups (login / OAuth flows) are allowed for http(s) only; they get the same hardening. */
export function decideWindowOpen(url: string): 'allow' | 'deny' {
  return isHttpUrl(url) ? 'allow' : 'deny';
}

/** Top-level navigations (also redirects) stay on http(s): no file:, ofa-media:, javascript:. */
export function isAllowedNavigation(url: string): boolean {
  return isHttpUrl(url);
}

// ---- session hardening ---------------------------------------------------------------------

export interface HardenableSession {
  setPermissionRequestHandler(
    handler: (
      webContents: unknown,
      permission: string,
      callback: (granted: boolean) => void,
    ) => void,
  ): void;
  setPermissionCheckHandler(handler: () => boolean): void;
  onWillDownload(
    listener: (event: { preventDefault(): void }, item: { cancel(): void }) => void,
  ): void;
}

/** Idempotent per session object: deny every permission and cancel every download. */
const hardened = new WeakSet<object>();
export function hardenWebstreamSession(ses: HardenableSession): void {
  if (hardened.has(ses)) return;
  hardened.add(ses);
  // Camera, microphone, notifications, geolocation, midi, hid, serial, usb, clipboard, … all off.
  ses.setPermissionRequestHandler((_contents, _permission, callback) => {
    callback(false);
  });
  ses.setPermissionCheckHandler(() => false);
  ses.onWillDownload((event, item) => {
    event.preventDefault();
    item.cancel();
  });
}

// ---- window manager ------------------------------------------------------------------------

export interface WebWindowLike {
  loadURL(url: string): Promise<unknown>;
  close(): void;
  isDestroyed(): boolean;
  setTitle(title: string): void;
  focus(): void;
  onClosed(listener: () => void): void;
  /** Cancels title changes by the page so the title keeps showing the host. */
  lockTitle(): void;
  onWillNavigate(listener: (event: { preventDefault(): void }, url: string) => void): void;
  onDidNavigate(listener: (url: string) => void): void;
  /** Installs the popup policy; allowed popups get `WEBSTREAM_WEB_PREFERENCES`. */
  setPopupPolicy(decide: (url: string) => 'allow' | 'deny'): void;
  onChildCreated(listener: (child: WebWindowLike) => void): void;
}

export interface WebstreamWindowManager {
  /** Opens (or re-uses) the window and loads `url`. Throws only for an unusable window. */
  open(url: string): Promise<void>;
  close(): void;
  isOpen(): boolean;
  /** Host of the page currently shown. */
  host(): string | null;
}

export interface WebstreamWindowOptions {
  createWindow: () => WebWindowLike;
  onClosed?: () => void;
}

export function createWebstreamWindowManager(
  options: WebstreamWindowOptions,
): WebstreamWindowManager {
  let main: WebWindowLike | null = null;
  let host: string | null = null;
  const children = new Set<WebWindowLike>();

  /** The main window is gone (user closed it or close()): forget it exactly once. */
  const release = (win: WebWindowLike): void => {
    if (main !== win) return; // already released, or a newer window replaced it
    main = null;
    host = null;
    options.onClosed?.();
  };

  const guard = (win: WebWindowLike, isMain: boolean): void => {
    win.lockTitle();
    win.setPopupPolicy(decideWindowOpen);
    win.onWillNavigate((event, url) => {
      if (!isAllowedNavigation(url)) event.preventDefault();
    });
    win.onDidNavigate((url) => {
      if (isMain) {
        host = webstreamHost(url) ?? host;
        if (host !== null && !win.isDestroyed()) win.setTitle(host);
      }
    });
    win.onChildCreated((child) => {
      children.add(child);
      child.onClosed(() => {
        children.delete(child);
      });
      guard(child, false);
    });
  };

  return {
    isOpen: () => main !== null && !main.isDestroyed(),
    host: () => host,
    open: async (url) => {
      if (main !== null && !main.isDestroyed()) {
        main.focus();
      } else {
        const win = options.createWindow();
        main = win;
        guard(win, true);
        win.onClosed(() => {
          release(win);
        });
      }
      host = webstreamHost(url);
      if (host !== null) main.setTitle(host);
      // Navigation errors (offline, 404) show as the browser's own error page; not fatal.
      await main.loadURL(url).catch(() => undefined);
    },
    close: () => {
      for (const child of [...children]) if (!child.isDestroyed()) child.close();
      children.clear();
      const win = main;
      if (win !== null && !win.isDestroyed()) win.close();
      if (win !== null) release(win);
    },
  };
}
