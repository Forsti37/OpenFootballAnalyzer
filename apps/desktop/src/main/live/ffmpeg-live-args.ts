// SPDX-License-Identifier: GPL-3.0-only
// Pure argument builders for the live recorder (M5 LIVE-3). Always an argv array, never a shell.
// The stream URL is a secret: it appears only as the `-i` argument and in no logged string —
// callers log `display` (see core `parseLiveUrl`) and never the argv.
import { join } from 'node:path';

export type LiveKind = 'hls' | 'rtsp';

export interface RecordArgsInput {
  kind: LiveKind;
  url: string;
  /** Absolute recording directory; receives `index.m3u8` and `seg_%06d.ts`. */
  dir: string;
  /** Captured web-stream request headers (secrets: Cookie, Authorization). Only for `hls`. */
  headers?: LiveRequestHeaders | undefined;
}

/** Header name → value, as captured from the user's own browser session. */
export type LiveRequestHeaders = Readonly<Record<string, string>>;

export const HLS_INPUT_PROTOCOLS = 'https,http,tls,tcp,crypto';
/** Without plain `http`: used when Cookie/Authorization travel with the request. */
export const HLS_SECURE_INPUT_PROTOCOLS = 'https,tls,tcp,crypto';
const SECRET_HEADERS = new Set(['cookie', 'authorization']);
export const RTSP_INPUT_PROTOCOLS = 'rtsp,rtsps,tcp,udp,tls';

const HEADER_NAME = /^[A-Za-z0-9-]{1,64}$/;
// No control characters at all: a CR/LF would inject further headers into the request.
// eslint-disable-next-line no-control-regex
const HEADER_VALUE = /^[^\u0000-\u001f\u007f]{1,8192}$/;

// Cookie name/value: no control chars, `;`, spaces or `=` in the name (Set-Cookie line syntax).
// eslint-disable-next-line no-control-regex
const COOKIE_NAME = /^[^\u0000-\u0020\u007f;=,"]{1,256}$/;
// eslint-disable-next-line no-control-regex
const COOKIE_VALUE = /^[^\u0000-\u001f\u007f;]{0,4096}$/;

/**
 * Turns a `Cookie` request header into ffmpeg `-cookies` lines (`name=value; path=/; domain=<host>`,
 * newline-separated). Invalid pairs (CR/LF, `;`) are dropped. Returns null if nothing is left.
 *
 * Why not `-headers`: that string goes with EVERY request, so a later playlist reload (TOCTOU) or
 * a redirect could hand the session to a foreign host. ffmpeg's http protocol only sends a cookie
 * to hosts matching its `domain`, and the hls demuxer forwards the option to segment/key requests.
 * Residual edge: libavformat matches the domain as a host *suffix*, so a host such as
 * `evil<host>` would still match; the same-origin precheck in the web-stream service covers it.
 */
export function liveCookiesValue(cookieHeader: string, url: string | undefined): string | null {
  if (url === undefined) return null;
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, '');
  } catch {
    return null;
  }
  if (host === '' || !/^[a-z0-9.:-]+$/.test(host)) return null;
  const lines: string[] = [];
  for (const pair of cookieHeader.split('; ')) {
    const eq = pair.indexOf('=');
    if (eq <= 0) continue;
    const name = pair.slice(0, eq);
    const value = pair.slice(eq + 1);
    if (!COOKIE_NAME.test(name) || !COOKIE_VALUE.test(value)) continue;
    lines.push(`${name}=${value}; path=/; domain=${host}`);
  }
  return lines.length === 0 ? null : lines.join('\n') + '\n';
}

/**
 * ffmpeg input options (before `-i`) carrying request headers. `User-Agent` goes through
 * `-user_agent`, `Cookie` through domain-scoped `-cookies` (see `liveCookiesValue`), everything
 * else through one CRLF-joined `-headers` string. Cookie is NEVER part of `-headers`. Invalid
 * names or values (e.g. containing CR/LF) are dropped. The values are secrets: argv only.
 * Authorization stays in `-headers` (only sent under the service's same-origin precheck; a later
 * playlist reload could still leak it until the loopback proxy of LIVE-5).
 */
export function liveHeaderArgs(headers: LiveRequestHeaders | undefined, url?: string): string[] {
  if (!headers) return [];
  let userAgent: string | null = null;
  let cookies: string | null = null;
  let block = '';
  for (const [name, value] of Object.entries(headers)) {
    if (!HEADER_NAME.test(name) || !HEADER_VALUE.test(value)) continue;
    const lower = name.toLowerCase();
    if (lower === 'user-agent') userAgent = value;
    else if (lower === 'cookie') cookies = liveCookiesValue(value, url);
    else block += `${name}: ${value}\r\n`;
  }
  return [
    ...(userAgent === null ? [] : ['-user_agent', userAgent]),
    ...(cookies === null ? [] : ['-cookies', cookies]),
    ...(block === '' ? [] : ['-headers', block]),
  ];
}

function isLoopbackUrl(url: string | undefined): boolean {
  if (url === undefined) return false;
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
  } catch {
    return false;
  }
}

/**
 * HLS protocol whitelist. When Cookie/Authorization are sent, plain `http` is dropped (the
 * secret would travel in clear text) unless the playlist host is loopback (e2e fake site).
 */
export function hlsProtocolWhitelist(
  headers: LiveRequestHeaders | undefined,
  url: string | undefined,
): string {
  const secret = Object.keys(headers ?? {}).some((n) => SECRET_HEADERS.has(n.toLowerCase()));
  return secret && !isLoopbackUrl(url) ? HLS_SECURE_INPUT_PROTOCOLS : HLS_INPUT_PROTOCOLS;
}

/** Input options (before `-i`) for the given protocol; shared by the recorder and the probe. */
export function liveInputArgs(
  kind: LiveKind,
  headers?: LiveRequestHeaders,
  url?: string,
): string[] {
  return kind === 'hls'
    ? [
        ...liveHeaderArgs(headers, url),
        '-protocol_whitelist',
        hlsProtocolWhitelist(headers, url),
        '-reconnect',
        '1',
        '-reconnect_streamed',
        '1',
        '-reconnect_delay_max',
        '10',
      ]
    : ['-rtsp_transport', 'tcp', '-protocol_whitelist', RTSP_INPUT_PROTOCOLS];
}

/** ffprobe has no `-reconnect*` for rtsp and rejects unknown options; keep it to the whitelist. */
export function liveProbeInputArgs(
  kind: LiveKind,
  headers?: LiveRequestHeaders,
  url?: string,
): string[] {
  return kind === 'hls'
    ? [...liveHeaderArgs(headers, url), '-protocol_whitelist', hlsProtocolWhitelist(headers, url)]
    : ['-rtsp_transport', 'tcp', '-protocol_whitelist', RTSP_INPUT_PROTOCOLS];
}

const PROGRESS_ARGS = [
  '-hide_banner',
  '-loglevel',
  'warning',
  '-nostats',
  '-progress',
  'pipe:1',
  '-y',
];

/** The growing local EVENT playlist every live recording ends up in. */
const hlsOutputArgs = (dir: string, extraFlags = ''): string[] => [
  '-f',
  'hls',
  '-hls_time',
  '2',
  '-hls_list_size',
  '0',
  '-hls_playlist_type',
  'event',
  '-hls_flags',
  `independent_segments+temp_file${extraFlags}`,
  '-hls_segment_filename',
  join(dir, 'seg_%06d.ts'),
  join(dir, 'index.m3u8'),
];

/**
 * `resume` continues an existing playlist after a lost connection (LIVE-5). ENDLIST is never
 * written by ffmpeg: a player that sees it stops reloading for good, although a reconnect may
 * follow. The live service adds it before finalising.
 */
export function buildRecordArgs(input: RecordArgsInput, resume = false): string[] {
  return [
    ...PROGRESS_ARGS,
    ...liveInputArgs(input.kind, input.headers, input.url),
    // At the live edge: the default starts three segments back and would repeat old play.
    ...(resume && input.kind === 'hls' ? ['-live_start_index', '-1'] : []),
    '-i',
    input.url,
    '-map',
    '0:v:0',
    '-map',
    '0:a:0?',
    '-c',
    'copy',
    ...hlsOutputArgs(
      input.dir,
      resume ? '+omit_endlist+append_list+discont_start' : '+omit_endlist',
    ),
  ];
}

/**
 * Window recording (SRC-5): Matroska (H.264 + Opus) arrives on stdin. Video is only remuxed;
 * the sound becomes AAC because MPEG-TS/MP4 players do not reliably take Opus.
 */
export function buildWindowRecordArgs(dir: string): string[] {
  return [
    ...PROGRESS_ARGS,
    '-f',
    'matroska',
    '-i',
    'pipe:0',
    '-map',
    '0:v:0',
    '-map',
    '0:a:0?',
    '-c:v',
    'copy',
    '-c:a',
    'aac',
    '-b:a',
    '160k',
    ...hlsOutputArgs(dir),
  ];
}

export interface FinaliseArgsInput {
  playlist: string;
  output: string;
}

/** Lossless remux of the finished local playlist into one MP4 (segments stay on disk). */
export function buildFinaliseArgs(input: FinaliseArgsInput): string[] {
  return [
    '-hide_banner',
    '-loglevel',
    'warning',
    '-y',
    '-protocol_whitelist',
    'file,crypto',
    '-i',
    input.playlist,
    '-c',
    'copy',
    '-f',
    'mp4',
    '-movflags',
    '+faststart',
    input.output,
  ];
}

export interface FfmpegProgress {
  outTimeMs: number | null;
  totalSize: number | null;
}

/** Reads `out_time_us=` / `out_time_ms=` (both microseconds in ffmpeg) and `total_size=`. */
export function parseFfmpegProgress(chunk: string): FfmpegProgress {
  let outTimeMs: number | null = null;
  let totalSize: number | null = null;
  for (const line of chunk.split(/\r?\n/)) {
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim();
    if (!/^\d+$/.test(value)) continue;
    if (key === 'out_time_us' || key === 'out_time_ms')
      outTimeMs = Math.round(Number(value) / 1000);
    else if (key === 'total_size') totalSize = Number(value);
  }
  return { outTimeMs, totalSize };
}
