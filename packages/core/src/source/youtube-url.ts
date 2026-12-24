// SPDX-License-Identifier: GPL-3.0-only
// Parse a pasted YouTube URL into an 11-char video id. Anything else is rejected so main
// never receives raw text (CONTRIBUTING.md). Core stays free of DOM `URL`.

export const YOUTUBE_VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
  'youtu.be',
  'www.youtu.be',
]);

export interface ParsedYouTubeUrl {
  videoId: string;
  startMs: number;
}

export function isYouTubeVideoId(value: string): boolean {
  return YOUTUBE_VIDEO_ID_PATTERN.test(value);
}

/** Seconds from `t=` / `start=` (`90`, `1h2m3s`, `1m30s`). Invalid → 0. */
export function parseYouTubeStartMs(raw: string | null): number {
  if (raw === null || raw.trim() === '') return 0;
  const text = raw.trim().toLowerCase();
  if (/^\d+$/.test(text)) return Number(text) * 1000;
  const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(text);
  if (!match || (match[1] === undefined && match[2] === undefined && match[3] === undefined)) {
    return 0;
  }
  const hours = match[1] === undefined ? 0 : Number(match[1]);
  const minutes = match[2] === undefined ? 0 : Number(match[2]);
  const seconds = match[3] === undefined ? 0 : Number(match[3]);
  return ((hours * 60 + minutes) * 60 + seconds) * 1000;
}

interface SplitUrl {
  protocol: string;
  host: string;
  path: string;
  query: string;
}

function splitUrl(text: string): SplitUrl | null {
  const withScheme = text.includes('://') ? text : `https://${text}`;
  const match = /^(https?):\/\/([^/?#]+)([^?#]*)(?:\?([^#]*))?(?:#.*)?$/i.exec(withScheme);
  if (!match?.[1] || !match[2]) return null;
  return {
    protocol: match[1].toLowerCase(),
    host: match[2].replace(/\.$/, '').toLowerCase(),
    path: match[3] === undefined || match[3] === '' ? '/' : match[3],
    query: match[4] ?? '',
  };
}

function queryParam(query: string, key: string): string | null {
  if (query === '') return null;
  for (const part of query.split('&')) {
    const eq = part.indexOf('=');
    const rawName = (eq === -1 ? part : part.slice(0, eq)).replaceAll('+', ' ');
    let name: string;
    try {
      name = decodeURIComponent(rawName);
    } catch {
      // Malformed escapes (e.g. a lone `%`) must not throw: paste handling calls this on any text.
      continue;
    }
    if (name !== key) continue;
    const value = eq === -1 ? '' : part.slice(eq + 1);
    try {
      return decodeURIComponent(value.replaceAll('+', ' '));
    } catch {
      return value;
    }
  }
  return null;
}

function idFromPath(pathname: string, prefix: string): string | null {
  if (!pathname.startsWith(prefix)) return null;
  const rest = pathname.slice(prefix.length);
  const id = rest.split('/')[0] ?? '';
  return isYouTubeVideoId(id) ? id : null;
}

/**
 * Accepts watch?v=, youtu.be/, shorts/, embed/, live/ on YouTube hosts.
 * Playlists without a video id, junk and non-YouTube hosts return null.
 */
export function parseYouTubeUrl(text: string): ParsedYouTubeUrl | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const url = splitUrl(trimmed);
  if (!url) return null;
  if (url.protocol !== 'http' && url.protocol !== 'https') return null;
  if (!YOUTUBE_HOSTS.has(url.host)) return null;

  let videoId: string | null;
  if (url.host === 'youtu.be' || url.host === 'www.youtu.be') {
    const id = url.path.replace(/^\//, '').split('/')[0] ?? '';
    videoId = isYouTubeVideoId(id) ? id : null;
  } else {
    const fromQuery = queryParam(url.query, 'v');
    videoId =
      (fromQuery !== null && isYouTubeVideoId(fromQuery) ? fromQuery : null) ??
      idFromPath(url.path, '/shorts/') ??
      idFromPath(url.path, '/embed/') ??
      idFromPath(url.path, '/live/') ??
      idFromPath(url.path, '/v/');
  }
  if (videoId === null) return null;
  const startMs = parseYouTubeStartMs(queryParam(url.query, 't') ?? queryParam(url.query, 'start'));
  return { videoId, startMs };
}
