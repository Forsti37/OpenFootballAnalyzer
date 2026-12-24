// SPDX-License-Identifier: GPL-3.0-only
// CORS for ofa-media://. hls.js loads playlists/segments with XHR, so the app UI needs ACAO.
// Other web content in the same session (the YouTube embed iframe) must NOT be able to read
// local project media, so we never answer `*`: only the app's own renderer origin is echoed.
//  - packaged app: the renderer is file://…/index.html, whose CORS Origin is the opaque "null".
//    That is acceptable because no other opaque-origin content runs in the default session:
//    the only iframe (YouTube) has `allow-same-origin`, so it sends its real https origin.
//  - dev: the Vite dev server origin.

let devOrigin: string | null = null;

/** Called once at startup with the Vite dev origin (null when packaged). */
export function setMediaDevOrigin(origin: string | null): void {
  devOrigin = origin;
}

/** Returns the origin to echo in Access-Control-Allow-Origin, or null (no CORS access). */
export function allowedMediaOrigin(
  requestOrigin: string | null,
  dev: string | null = devOrigin,
): string | null {
  if (requestOrigin === null) return null;
  if (requestOrigin === 'null') return 'null';
  if (dev !== null && requestOrigin === dev) return requestOrigin;
  return null;
}
