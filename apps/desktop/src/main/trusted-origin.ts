// SPDX-License-Identifier: GPL-3.0-only
// Which URLs count as "the app UI". Only that UI may navigate the window or call IPC.
// A file:// scheme alone is NOT enough: a dropped or linked local .html file would otherwise get
// window.ofa with no CSP. So the packaged/built app trusts exactly its own index.html.

export interface AppTrust {
  /** file:// URL of the bundled renderer index.html. */
  appIndexUrl: string;
  /** Vite dev server origin in development, otherwise null. */
  devOrigin: string | null;
}

export function isTrustedAppUrl(url: string, trust: AppTrust): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol === 'file:') {
    parsed.hash = '';
    parsed.search = '';
    return parsed.href === new URL(trust.appIndexUrl).href;
  }
  return trust.devOrigin !== null && parsed.origin === trust.devOrigin;
}

/** Minimal shape of Electron's IpcMainInvokeEvent that authorization needs. */
export interface SenderEvent {
  senderFrame: { url: string; parent: unknown } | null;
}

/** IPC is allowed only from the app's own top-level frame (no iframes, no foreign pages). */
export function createSenderAuthorizer(trust: AppTrust): (event: unknown) => boolean {
  return (event) => {
    const frame = (event as SenderEvent).senderFrame;
    // `?.parent === null` is false for a missing frame (undefined), so it is rejected too.
    return frame?.parent === null && isTrustedAppUrl(frame.url, trust);
  };
}
