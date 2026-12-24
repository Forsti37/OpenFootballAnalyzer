// SPDX-License-Identifier: GPL-3.0-only
// M5 LIVE-1: ties the web-stream window, the stream detector and the live recorder together.
// The renderer only ever passes a page URL and opaque stream ids through here.
import { mediaPlaylistUris, parseHlsPlaylist, type HlsPlaylist } from '@ofa/core';
import type {
  LiveStartResult,
  WebstreamOpenResult,
  WebstreamRecordResult,
  WebstreamStatus,
} from '@ofa/ipc';
import type { ProjectService } from '../project/project-service';
import type { LiveService } from './live-service';
import type { DetectedStream, FetchPlaylistText, WebstreamDetector } from './webstream-detector';
import { validateWebstreamUrl, type WebstreamWindowManager } from './webstream-window';

export interface WebstreamService {
  open(url: string): Promise<WebstreamOpenResult>;
  status(): WebstreamStatus;
  record(streamIds: string[]): Promise<WebstreamRecordResult>;
  close(): void;
  /** Forgets every web login (cookies, storage, cache) of the web-stream partition. */
  clearLogins(): Promise<void>;
}

export interface WebstreamServiceOptions {
  projects: Pick<ProjectService, 'current'>;
  live: Pick<LiveService, 'startFromWebstream'>;
  window: WebstreamWindowManager;
  detector: WebstreamDetector;
  clearSession: () => Promise<void>;
  /** Bounded playlist fetch with the partition's cookies (the detector's). */
  fetchText: FetchPlaylistText;
  parse?: (text: string, baseUrl: string) => HlsPlaylist | null;
  /**
   * `Cookie` header value the partition would send to `url`. Chromium adds cookies after
   * `webRequest.onSendHeaders`, so the detector never sees them; ffmpeg needs them.
   */
  cookieHeader?: (url: string) => Promise<string | null>;
}

type RecordError = Extract<WebstreamRecordResult, { ok: false }>['error'];

const SECRET_HEADERS = new Set(['cookie', 'authorization']);

function originOf(url: string): string | null {
  try {
    return new URL(url).origin.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * ffmpeg sends `-headers` with every request (segments, keys, maps, redirects). Cookie and
 * Authorization may therefore only go along when the playlist and everything it references
 * live on one origin; otherwise a hostile playlist could harvest the session.
 */
function allSameOrigin(playlistUrl: string, uris: readonly string[]): boolean {
  const origin = originOf(playlistUrl);
  return origin !== null && uris.every((u) => originOf(u) === origin);
}

function withoutSecretHeaders(headers: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).filter(([n]) => !SECRET_HEADERS.has(n.toLowerCase())),
  );
}

const toRecordError = (
  error: Extract<LiveStartResult, { ok: false }>['error'] | RecordError,
): RecordError =>
  // `invalid` = the recorder refused the URL (e.g. no .m3u8 path): not reachable for us.
  error === 'invalid' ? 'unreachable' : error;

export function createWebstreamService(options: WebstreamServiceOptions): WebstreamService {
  const { projects, live, detector } = options;
  const parse = options.parse ?? parseHlsPlaylist;

  const gate = (): { ok: true } | { ok: false; error: 'no_project' | 'read_only' } => {
    const project = projects.current();
    if (!project) return { ok: false, error: 'no_project' };
    return project.readOnly ? { ok: false, error: 'read_only' } : { ok: true };
  };

  return {
    open: async (rawUrl) => {
      const url = validateWebstreamUrl(rawUrl);
      if (url === null) return { ok: false, error: 'invalid' };
      const g = gate();
      if (!g.ok) return g;
      detector.reset();
      await options.window.open(url);
      return { ok: true };
    },
    status: () => ({
      open: options.window.isOpen(),
      host: options.window.host(),
      streams: detector.list(),
    }),
    record: async (streamIds) => {
      const g = gate();
      if (!g.ok) return g;
      const ids = [...new Set(streamIds)];
      const picked = ids.map((id) => detector.resolve(id));
      if (picked.some((p) => p === null)) return { ok: false, error: 'not_found' };
      const streams = picked.filter((p) => p !== null);
      if (streams.some((s) => s.drm)) return { ok: false, error: 'drm' };
      const host = options.window.host();

      // The detector's drm flag only knows playlists the page's player already loaded. Re-check
      // the media playlist of every chosen stream right before recording (never circumvent DRM).
      type Prepared =
        | { ok: true; stream: DetectedStream; headers: Record<string, string> }
        | { ok: false; error: RecordError };
      const prepared: Prepared[] = await Promise.all(
        streams.map(async (s): Promise<Prepared> => {
          const text = await options.fetchText(s.url, s.headers).catch(() => null);
          const playlist = text === null ? null : parse(text, s.url);
          if (text === null || playlist?.kind !== 'media') {
            return { ok: false, error: 'unreachable' };
          }
          if (playlist.drm) return { ok: false, error: 'drm' };
          // Cookies from the jar are added only after the same-origin check.
          let headers: Record<string, string> = s.headers;
          if (allSameOrigin(s.url, mediaPlaylistUris(text, s.url))) {
            const hasCookie = Object.keys(headers).some((n) => n.toLowerCase() === 'cookie');
            const cookie = hasCookie ? null : await options.cookieHeader?.(s.url).catch(() => null);
            if (cookie) headers = { ...headers, Cookie: cookie };
          } else {
            headers = withoutSecretHeaders(headers);
          }
          return { ok: true, stream: s, headers };
        }),
      );
      if (prepared.some((p) => !p.ok && p.error === 'drm')) return { ok: false, error: 'drm' };

      // One recording per stream, started in parallel (probe of each can take seconds).
      const results = await Promise.all(
        prepared.map((p): Promise<LiveStartResult | { ok: false; error: RecordError }> =>
          p.ok
            ? live.startFromWebstream({
                url: p.stream.url,
                headers: p.headers,
                label: (host ? `${host} · ${p.stream.label}` : p.stream.label).slice(0, 120),
              })
            : Promise.resolve(p),
        ),
      );
      const sources = results.flatMap((r) => (r.ok ? [r.source] : []));
      if (sources.length > 0) return { ok: true, sources, failed: results.length - sources.length };
      for (const r of results) {
        if (!r.ok) return { ok: false, error: toRecordError(r.error) };
      }
      return { ok: false, error: 'unreachable' };
    },
    close: () => {
      options.window.close();
      detector.reset();
    },
    clearLogins: async () => {
      options.window.close();
      detector.reset();
      await options.clearSession();
    },
  };
}
