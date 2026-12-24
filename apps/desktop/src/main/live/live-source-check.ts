// SPDX-License-Identifier: GPL-3.0-only
// M5 LIVE-5: looks at the source playlist before every reconnect. ffmpeg would record a stream
// that has ended again from its start, and it must not follow a stream that became protected.
import { mediaPlaylistUris, parseHlsPlaylist } from '@ofa/core';
import type { LiveRequestHeaders } from './ffmpeg-live-args';

export type LiveSourceState =
  | 'live'
  /** The playlist says the stream is over: save, do not record it again. */
  | 'ended'
  /** Not reachable (yet), or something else answers, e.g. a Wi-Fi login page. */
  | 'offline'
  /** DRM, or segments on another host than the one the login belongs to. */
  | 'blocked';

type FetchLike = (
  url: string,
  init: { headers: Record<string, string>; redirect: 'manual'; signal: AbortSignal },
) => Promise<Response>;

const TIMEOUT_MS = 8_000;
const MAX_REDIRECTS = 5;
/** A two-hour event playlist with long signed segment URLs stays well below this. */
const MAX_BYTES = 8 * 1024 ** 2;
const SECRET_HEADERS = new Set(['cookie', 'authorization']);
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

async function readCapped(response: Response): Promise<string | null> {
  const body = response.body as ReadableStream<Uint8Array> | null;
  const reader = body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks).toString('utf8');
    total += value.byteLength;
    if (total > MAX_BYTES) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
}

export async function checkLiveSource(
  sourceUrl: string,
  headers: LiveRequestHeaders | undefined,
  fetchLike: FetchLike = fetch,
): Promise<LiveSourceState> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let source: URL;
  try {
    source = new URL(sourceUrl);
  } catch {
    return 'offline';
  }
  // fetch rejects URLs with credentials; ffmpeg sends them as Basic auth to that host.
  const basic =
    source.username || source.password
      ? `Basic ${Buffer.from(
          `${decodeURIComponent(source.username)}:${decodeURIComponent(source.password)}`,
        ).toString('base64')}`
      : null;
  source.username = '';
  source.password = '';
  const entries = Object.entries(headers ?? {});
  const hasSecret = entries.some(([name]) => SECRET_HEADERS.has(name.toLowerCase()));
  const hasAuthorization = entries.some(([name]) => name.toLowerCase() === 'authorization');
  const secretsAllowed = source.protocol === 'https:' || LOOPBACK.has(source.hostname);

  const route = { leftHome: false, lookalike: false };
  // ffmpeg matches the cookie domain as a plain suffix, so `evilclub.example` would get the
  // cookies of `club.example`. Real subdomains are fine.
  const isLookalike = (host: string): boolean =>
    host !== source.hostname &&
    host.endsWith(source.hostname) &&
    !host.endsWith(`.${source.hostname}`);
  /** Redirects are followed by hand so secrets only ever reach the original origin. */
  const get = async (start: URL): Promise<{ url: URL; text: string } | null> => {
    let url = start;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
      const home = url.origin === source.origin;
      if (!home) route.leftHome = true;
      if (isLookalike(url.hostname)) route.lookalike = true;
      const send = Object.fromEntries(
        entries.filter(
          ([name]) => !SECRET_HEADERS.has(name.toLowerCase()) || (home && secretsAllowed),
        ),
      );
      if (basic !== null && home) send.Authorization = basic;
      const response = await fetchLike(url.href, { headers: send, redirect: 'manual', signal });
      const location = response.headers.get('location');
      if (response.status >= 300 && response.status < 400 && location !== null) {
        await response.body?.cancel().catch(() => undefined);
        url = new URL(location, url);
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        return null;
      }
      const text = await readCapped(response);
      return text === null ? null : { url, text };
    }
    return null;
  };

  try {
    let page = await get(source);
    let playlist = page && parseHlsPlaylist(page.text, page.url.href);
    if (playlist?.kind === 'master') {
      // Logins only ever go to a media playlist (as when the recording was started): ffmpeg would
      // send them to every variant and rendition, wherever those are.
      if (playlist.drm || hasSecret) return 'blocked';
      // All variants of a stream end together; any one of them answers the question.
      const variant = playlist.variants[0];
      if (!variant) return 'offline';
      page = await get(new URL(variant.uri));
      playlist = page && parseHlsPlaylist(page.text, page.url.href);
    }
    if (!page || playlist?.kind !== 'media') return 'offline';
    if (playlist.drm) return 'blocked';
    if (playlist.ended) return 'ended';
    const { url } = page;
    const uris = mediaPlaylistUris(page.text, url.href).map((uri) => new URL(uri));
    // ffmpeg repeats Authorization on every request, so one foreign hop or segment is enough.
    if (hasAuthorization && (route.leftHome || uris.some((u) => u.origin !== source.origin))) {
      return 'blocked';
    }
    // Cookies are bound to their host (`liveCookiesValue`) and stay behind when the site
    // redirects to its CDN. Segments on a third host are refused, as at the start.
    const foreign = uris.some((u) => u.origin !== source.origin && u.origin !== url.origin);
    const lookalike = route.lookalike || uris.some((u) => isLookalike(u.hostname));
    return hasSecret && (foreign || lookalike) ? 'blocked' : 'live';
  } catch {
    // Includes network errors and the timeout. Never log: the URL is a secret.
    return 'offline';
  }
}
