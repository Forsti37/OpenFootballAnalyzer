// SPDX-License-Identifier: GPL-3.0-only
// Builds the ofa-media:// response for a file that was already confined to an allowed root.
// We do not hand file:// URLs to net.fetch: it answers Range requests with 200 and neither
// Content-Length nor Content-Range, which makes Chromium treat videos as unseekable streams.
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname } from 'node:path';
import { Readable } from 'node:stream';
import { allowedMediaOrigin } from './media-cors';
import { mediaContentType, parseRangeHeader } from './media-range';

export interface MediaRequestLike {
  method: string;
  headers: Headers;
}

function bodyStream(filePath: string, start: number, end: number): ReadableStream<Uint8Array> {
  // Cancelling the web stream (seek, element removed) destroys the fs stream and its handle.
  return Readable.toWeb(createReadStream(filePath, { start, end })) as ReadableStream<Uint8Array>;
}

/** Serves `filePath` with byte-range support; returns 404 if it is not a readable file. */
/** A playlist or segment of a live recording (`<project>/recordings/<id>/…`). */
export function isLiveHlsFile(filePath: string): boolean {
  const ext = extname(filePath).toLowerCase();
  if (ext !== '.m3u8' && ext !== '.ts') return false;
  const parts = filePath.split(/[\\/]/);
  return parts.length >= 3 && parts.at(-3) === 'recordings';
}

export async function mediaFileResponse(
  filePath: string,
  request: MediaRequestLike,
): Promise<Response> {
  let size: number;
  try {
    const info = await stat(filePath);
    if (!info.isFile()) return new Response('Not found', { status: 404 });
    size = info.size;
  } catch {
    return new Response('Not found', { status: 404 });
  }

  const headers = new Headers({
    'Accept-Ranges': 'bytes',
    'Content-Type': mediaContentType(filePath),
    Vary: 'Origin',
  });
  // hls.js loads playlists/segments with XHR from the app origin; see media-cors.ts. Only live
  // HLS files get CORS at all (defence in depth: a nested opaque-origin frame also sends
  // `Origin: null`, so ordinary project videos are never readable cross-origin).
  const origin = isLiveHlsFile(filePath) ? allowedMediaOrigin(request.headers.get('origin')) : null;
  if (origin !== null) headers.set('Access-Control-Allow-Origin', origin);
  // A live recording's playlist grows while it is played: never let Chromium reuse a stale copy.
  if (extname(filePath).toLowerCase() === '.m3u8') headers.set('Cache-Control', 'no-store');
  const wantsBody = request.method !== 'HEAD';
  const range = parseRangeHeader(request.headers.get('range'), size);

  if (range.kind === 'unsatisfiable') {
    headers.set('Content-Range', `bytes */${size}`);
    return new Response(null, { status: 416, headers });
  }

  if (range.kind === 'partial') {
    const { start, end } = range.range;
    headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
    headers.set('Content-Length', String(end - start + 1));
    return new Response(wantsBody ? bodyStream(filePath, start, end) : null, {
      status: 206,
      headers,
    });
  }

  headers.set('Content-Length', String(size));
  const body = wantsBody && size > 0 ? bodyStream(filePath, 0, size - 1) : null;
  return new Response(body, { status: 200, headers });
}
