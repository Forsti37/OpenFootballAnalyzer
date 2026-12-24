// SPDX-License-Identifier: GPL-3.0-only
// M5 LIVE-1: finds the HLS streams a club stream page plays. Listens to the web-stream
// partition's `webRequest` only (never the default session), fetches each new playlist with the
// partition's own cookies and lists the variants. Stream URLs and captured request headers
// (Cookie, Authorization, …) stay in this module and the recorder: the renderer gets opaque ids
// and labels. Nothing here logs a URL or a header.
import type { HlsPlaylist } from '@ofa/core';
import type { WebstreamStream } from '@ofa/ipc';
import { ulid } from 'ulid';
import { BoundedMap } from './bounded-map';

export const DETECTOR_MAX_STREAMS = 20;
const MAX_REMEMBERED_REQUESTS = 300;
const MAX_PLAYLIST_BYTES = 512 * 1024;
const FETCH_TIMEOUT_MS = 8_000;
const MAX_ATTEMPTS = 3;
/** Candidate playlists fetched at once; at most one per origin so a master precedes its variants. */
const MAX_CONCURRENT_FETCHES = 3;
/** Queued candidates: a flood of junk URLs is dropped, a real (live, re-requested) one returns. */
const MAX_PENDING = 50;
const MAX_PENDING_PER_ORIGIN = 10;
const MAX_REMEMBERED_KEYS = 500;

/** Request headers worth keeping; everything else is dropped on capture. */
const KEPT_HEADERS: ReadonlyMap<string, string> = new Map(
  ['Cookie', 'Referer', 'Origin', 'User-Agent', 'Authorization'].map((n) => [n.toLowerCase(), n]),
);
const HLS_CONTENT_TYPES = [
  'application/vnd.apple.mpegurl',
  'application/x-mpegurl',
  'audio/mpegurl',
  'audio/x-mpegurl',
];

export type CapturedHeaders = Record<string, string>;

export interface SendHeadersDetails {
  url: string;
  requestHeaders: Record<string, string>;
}
export interface CompletedDetails {
  url: string;
  statusCode: number;
  responseHeaders?: Record<string, string[] | string> | undefined;
}

/** The part of the partition's `session.webRequest` the detector needs. */
export interface DetectorWebRequest {
  onSendHeaders(listener: ((details: SendHeadersDetails) => void) | null): void;
  onCompleted(listener: ((details: CompletedDetails) => void) | null): void;
}

export type FetchPlaylistText = (url: string, headers: CapturedHeaders) => Promise<string | null>;
export type ParsePlaylist = (text: string, baseUrl: string) => HlsPlaylist | null;

export interface DetectedStream {
  /** Secret: playlist URL. */
  url: string;
  /** Secret: Cookie etc. captured from the page's own request. */
  headers: CapturedHeaders;
  label: string;
  drm: boolean;
}

export interface WebstreamDetector {
  /** Renderer-safe list (opaque ids, no URLs). */
  list(): WebstreamStream[];
  /** Main-only: what the recorder needs. */
  resolve(id: string): DetectedStream | null;
  /** New page: forget streams and captured headers. */
  reset(): void;
  dispose(): void;
}

export interface DetectorOptions {
  webRequest: DetectorWebRequest;
  fetchText: FetchPlaylistText;
  parse: ParsePlaylist;
  /** Streams the recorder cannot take (e.g. no `.m3u8` path) are not listed. Default: all. */
  isRecordable?: (url: string) => boolean;
  newId?: () => string;
  maxStreams?: number;
}

interface Entry {
  id: string;
  url: string;
  key: string;
  headers: CapturedHeaders;
  label: string;
  width: number | null;
  height: number | null;
  bandwidth: number | null;
  drm: boolean;
  /** Master playlist key, or the stream's own key when it came from a bare media playlist. */
  group: string;
}

/** Dedupe key: the playlist URL without the volatile query/hash. */
export function playlistKey(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return null;
  }
}

function pathEndsWithM3u8(url: string): boolean {
  try {
    return new URL(url).pathname.toLowerCase().endsWith('.m3u8');
  } catch {
    return false;
  }
}

function isHlsContentType(headers: CompletedDetails['responseHeaders']): boolean {
  if (!headers) return false;
  for (const [name, value] of Object.entries(headers)) {
    if (name.toLowerCase() !== 'content-type') continue;
    const text = (Array.isArray(value) ? value.join(',') : value).toLowerCase();
    return HLS_CONTENT_TYPES.some((type) => text.includes(type));
  }
  return false;
}

function pickHeaders(raw: Record<string, string>): CapturedHeaders {
  const kept: CapturedHeaders = {};
  for (const [name, value] of Object.entries(raw)) {
    const canonical = KEPT_HEADERS.get(name.toLowerCase());
    if (canonical !== undefined && value !== '') kept[canonical] = value;
  }
  return kept;
}

function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/**
 * Headers a variant may receive: its own captured request wins; the master's headers (Cookie,
 * Authorization) only go to the same origin so a hostile playlist cannot make us send the
 * session to another host. Cross-origin variants keep just the harmless context headers.
 */
function headersForVariant(
  variantUrl: string,
  own: CapturedHeaders | undefined,
  master: { url: string; headers: CapturedHeaders },
): CapturedHeaders {
  if (own) return own;
  if (originOf(variantUrl) === originOf(master.url)) return master.headers;
  const { Referer, Origin, 'User-Agent': userAgent } = master.headers;
  return {
    ...(Referer ? { Referer } : {}),
    ...(Origin ? { Origin } : {}),
    ...(userAgent ? { 'User-Agent': userAgent } : {}),
  };
}

function qualityLabel(
  height: number | null,
  bandwidth: number | null,
  name: string | null,
  index: number,
): string {
  const mbit = bandwidth === null ? null : `${(bandwidth / 1e6).toFixed(1)} Mbit/s`;
  if (height !== null && mbit !== null) return `${String(height)}p · ${mbit}`;
  if (name !== null && name.trim() !== '') return name.trim().slice(0, 100);
  if (height !== null) return `${String(height)}p`;
  if (mbit !== null) return mbit;
  return `Stream ${String(index)}`;
}

const positiveInt = (value: number | null): number | null =>
  value !== null && Number.isFinite(value) && value > 0 ? Math.round(value) : null;

export function createWebstreamDetector(options: DetectorOptions): WebstreamDetector {
  const { webRequest, fetchText, parse } = options;
  const isRecordable = options.isRecordable ?? (() => true);
  const newId = options.newId ?? ulid;
  const maxStreams = options.maxStreams ?? DETECTOR_MAX_STREAMS;

  let generation = 0;
  let streams: Entry[] = [];
  let counter = 0;
  /** url → captured headers, oldest first (Map keeps insertion order). */
  let requestHeaders = new Map<string, CapturedHeaders>();
  let done = new BoundedMap<string, true>(MAX_REMEMBERED_KEYS);
  let inFlight = new Set<string>();
  let attempts = new BoundedMap<string, number>(MAX_REMEMBERED_KEYS);
  /** Variant playlist key → master group key. */
  let variantOf = new Map<string, string>();
  /**
   * Candidates wait here; up to MAX_CONCURRENT_FETCHES run at once, never two of the same
   * origin (a master and its variants normally share one, so the master is parsed first).
   * Queue and per-origin backlog are capped: excess candidates are dropped, and a live
   * playlist the player keeps re-requesting is simply considered again later.
   */
  let pending: { url: string; key: string; origin: string; gen: number }[] = [];
  let running = 0;
  const runningOrigins = new Set<string>();

  const reset = (): void => {
    generation += 1;
    streams = [];
    counter = 0;
    requestHeaders = new Map();
    done = new BoundedMap(MAX_REMEMBERED_KEYS);
    inFlight = new Set();
    attempts = new BoundedMap(MAX_REMEMBERED_KEYS);
    variantOf = new Map();
    pending = [];
  };

  const add = (entry: Omit<Entry, 'id' | 'label'> & { name: string | null }): void => {
    if (streams.length >= maxStreams) return;
    if (streams.some((s) => s.key === entry.key)) return;
    counter += 1;
    const { name, ...rest } = entry;
    streams.push({
      id: newId(),
      label: qualityLabel(rest.height, rest.bandwidth, name, counter),
      ...rest,
    });
  };

  const handle = async (url: string, key: string, gen: number): Promise<void> => {
    const headers = requestHeaders.get(url) ?? {};
    const text = await fetchText(url, headers).catch(() => null);
    if (gen !== generation) return;
    const playlist = text === null ? null : parse(text, url);
    if (playlist === null) {
      const tries = (attempts.get(key) ?? 0) + 1;
      attempts.set(key, tries);
      if (tries >= MAX_ATTEMPTS) done.set(key, true);
      return;
    }
    done.set(key, true);

    if (playlist.kind === 'master') {
      for (const variant of playlist.variants) {
        const variantKey = playlistKey(variant.uri);
        if (variantKey === null || !isRecordable(variant.uri)) continue;
        variantOf.set(variantKey, key);
        add({
          url: variant.uri,
          key: variantKey,
          headers: headersForVariant(variant.uri, requestHeaders.get(variant.uri), {
            url,
            headers,
          }),
          name: variant.name,
          width: positiveInt(variant.width),
          height: positiveInt(variant.height),
          bandwidth: positiveInt(variant.bandwidth),
          drm: playlist.drm,
          group: key,
        });
      }
      return;
    }

    const master = variantOf.get(key);
    if (master !== undefined) {
      // A variant of a known master: no new entry, but its own #EXT-X-KEY can reveal DRM that
      // the master does not mention. DRM taints the whole group (same license/keys).
      if (playlist.drm) for (const s of streams) if (s.group === master) s.drm = true;
      return;
    }
    if (!isRecordable(url)) return;
    add({
      url,
      key,
      headers,
      name: null,
      width: null,
      height: null,
      bandwidth: null,
      drm: playlist.drm,
      group: key,
    });
  };

  const pump = (): void => {
    while (running < MAX_CONCURRENT_FETCHES) {
      const index = pending.findIndex((c) => !runningOrigins.has(c.origin));
      if (index < 0) return;
      const [next] = pending.splice(index, 1);
      if (next === undefined) return;
      running += 1;
      runningOrigins.add(next.origin);
      void handle(next.url, next.key, next.gen)
        .catch(() => undefined)
        .finally(() => {
          running -= 1;
          runningOrigins.delete(next.origin);
          if (next.gen === generation) inFlight.delete(next.key);
          pump();
        });
    }
  };

  const consider = (url: string): void => {
    const key = playlistKey(url);
    if (key === null || done.has(key) || inFlight.has(key)) return;
    if (streams.length >= maxStreams) return;
    const origin = originOf(url);
    if (origin === null) return;
    if (pending.length >= MAX_PENDING) return;
    if (pending.filter((c) => c.origin === origin).length >= MAX_PENDING_PER_ORIGIN) return;
    inFlight.add(key);
    pending.push({ url, key, origin, gen: generation });
    pump();
  };

  webRequest.onSendHeaders((details) => {
    const kept = pickHeaders(details.requestHeaders);
    if (Object.keys(kept).length === 0) return;
    requestHeaders.delete(details.url);
    requestHeaders.set(details.url, kept);
    if (requestHeaders.size > MAX_REMEMBERED_REQUESTS) {
      const oldest = requestHeaders.keys().next();
      if (!oldest.done) requestHeaders.delete(oldest.value);
    }
  });

  webRequest.onCompleted((details) => {
    if (details.statusCode < 200 || details.statusCode >= 300) return;
    if (pathEndsWithM3u8(details.url) || isHlsContentType(details.responseHeaders)) {
      consider(details.url);
    }
  });

  return {
    reset,
    dispose: () => {
      webRequest.onSendHeaders(null);
      webRequest.onCompleted(null);
      reset();
    },
    resolve: (id) => {
      const entry = streams.find((s) => s.id === id);
      return entry
        ? { url: entry.url, headers: { ...entry.headers }, label: entry.label, drm: entry.drm }
        : null;
    },
    list: () => {
      const bestByGroup = new Map<string, Entry>();
      for (const s of streams) {
        if (s.drm) continue;
        const current = bestByGroup.get(s.group);
        if (
          !current ||
          (s.bandwidth ?? 0) > (current.bandwidth ?? 0) ||
          ((s.bandwidth ?? 0) === (current.bandwidth ?? 0) &&
            (s.height ?? 0) > (current.height ?? 0))
        ) {
          bestByGroup.set(s.group, s);
        }
      }
      return streams.map((s) => ({
        id: s.id,
        label: s.label,
        width: s.width,
        height: s.height,
        bandwidth: s.bandwidth,
        drm: s.drm,
        best: bestByGroup.get(s.group) === s,
      }));
    },
  };
}

// ---- default playlist fetch through the partition's session ---------------------------------

export type SessionFetchLike = (
  url: string,
  init: { headers: Record<string, string>; signal: AbortSignal; credentials: 'include' },
) => Promise<{
  ok: boolean;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
  /** When present the body is read incrementally so the size limit holds without Content-Length. */
  body?: {
    getReader(): {
      read(): Promise<{ done: boolean; value?: Uint8Array | undefined }>;
      cancel(): Promise<void>;
    };
  } | null;
}>;

/**
 * Fetches a playlist like the page's own player would: same partition cookies (`Cookie` is
 * supplied by the session, not copied by hand). 8 s timeout, at most 512 KB.
 */
export function createSessionFetchText(sessionFetch: SessionFetchLike): FetchPlaylistText {
  return async (url, headers) => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, FETCH_TIMEOUT_MS);
    try {
      const withoutCookie = Object.fromEntries(
        Object.entries(headers).filter(([name]) => name.toLowerCase() !== 'cookie'),
      );
      const response = await sessionFetch(url, {
        headers: withoutCookie,
        signal: controller.signal,
        credentials: 'include',
      });
      if (!response.ok) return null;
      const length = Number(response.headers.get('content-length') ?? '0');
      if (Number.isFinite(length) && length > MAX_PLAYLIST_BYTES) return null;
      if (response.body) {
        const reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        let total = 0;
        for (;;) {
          const { done: finished, value } = await reader.read();
          if (finished) break;
          if (value === undefined) continue;
          total += value.byteLength;
          if (total > MAX_PLAYLIST_BYTES) {
            controller.abort();
            await reader.cancel().catch(() => undefined);
            return null;
          }
          chunks.push(value);
        }
        return new TextDecoder().decode(Buffer.concat(chunks));
      }
      const text = await response.text();
      return text.length > MAX_PLAYLIST_BYTES ? null : text;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };
}
