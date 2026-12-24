// SPDX-License-Identifier: GPL-3.0-only
// M5 LIVE-2: validate a pasted live-stream link. Pure; main validates again before recording.
// Only direct HLS playlists (http/https … .m3u8) and RTSP(S) are accepted. Stream URLs often
// carry tokens or camera passwords, so `display` is the only form that may reach UI or logs.

export type LiveStreamKind = 'hls' | 'rtsp';

export interface ParsedLiveUrl {
  kind: LiveStreamKind;
  /** Full trimmed URL: secret, hand it only to the local recorder. */
  url: string;
  /**
   * scheme://[***@]host[:port] plus `/…` for any path (paths often carry tokens), keeping only a
   * trailing `*.m3u8` playlist name. Never contains credentials, path tokens or the query.
   */
  display: string;
}

const MAX_URL_LENGTH = 4096;
// Whitespace, ASCII/C1 control characters and backslashes (UNC / Windows path tricks).
// eslint-disable-next-line no-control-regex -- control characters are exactly what we reject
const FORBIDDEN_CHARS = /[\s\u0000-\u001f\u007f-\u009f\\]/;

// Core has no DOM `URL`, so the (deliberately strict) split is done by hand.
const URL_PARTS = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/i;
const HOST = /^(?:[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?|\[[0-9a-f:.]+\])$/i;

export function parseLiveUrl(text: string): ParsedLiveUrl | null {
  const url = text.trim();
  if (url === '' || url.length > MAX_URL_LENGTH || FORBIDDEN_CHARS.test(url)) return null;

  const match = URL_PARTS.exec(url);
  if (!match) return null;
  const scheme = (match[1] ?? '').toLowerCase();
  const authority = match[2] ?? '';
  const path = match[3] ?? '';

  const at = authority.lastIndexOf('@');
  const hasCredentials = at >= 0;
  if (hasCredentials && at === 0) return null;
  const hostPort = authority.slice(at + 1);
  const hostName = hostPort.replace(/:\d{1,5}$/, '');
  if (hostName === '' || !HOST.test(hostName)) return null;

  let kind: LiveStreamKind;
  if (scheme === 'http' || scheme === 'https') {
    if (!path.toLowerCase().endsWith('.m3u8')) return null;
    kind = 'hls';
  } else if (scheme === 'rtsp' || scheme === 'rtsps') {
    kind = 'rtsp';
  } else {
    return null;
  }

  const credentials = hasCredentials ? '***@' : '';
  return {
    kind,
    url,
    display: `${scheme}://${credentials}${hostPort.toLowerCase()}${displayPath(path)}`,
  };
}

/** Hides every path segment except a trailing playlist file name (e.g. `index.m3u8`). */
function displayPath(path: string): string {
  const segments = path.split('/').filter((segment) => segment !== '');
  if (segments.length === 0) return '';
  const last = segments[segments.length - 1] ?? '';
  if (!/^[\w.-]+\.m3u8$/i.test(last)) return '/…';
  return segments.length === 1 ? `/${last}` : `/…/${last}`;
}
