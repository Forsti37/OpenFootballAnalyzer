// SPDX-License-Identifier: GPL-3.0-only
// Maps a Drive `alt=media` response (or failure) to the ofa-media://…/drive/<id> response.
// Only range-relevant headers are passed through so Google headers/cookies never reach the
// renderer; Content-Length/Content-Range keep <video> seekable (see media-range.ts).
import { driveErrorCode, type DriveMediaFetcher } from './drive-types';

const PASSTHROUGH = ['Content-Range', 'Content-Length'] as const;

/** HTTP status the renderer sees for a Drive failure. */
export function driveErrorStatus(error: unknown): number {
  switch (driveErrorCode(error)) {
    case 'not_configured':
    case 'not_connected':
    case 'auth_failed':
      return 401;
    case 'not_found':
      return 404;
    case 'offline':
    case 'timeout':
      return 503;
    case 'cancelled':
      return 499;
    default:
      return 502;
  }
}

export function driveErrorResponse(error: unknown): Response {
  return new Response(null, { status: driveErrorStatus(error) });
}

function upstreamStatus(status: number): number {
  if (status === 200 || status === 206 || status === 416) return status;
  if (status === 401 || status === 403) return 401;
  if (status === 404) return 404;
  return status >= 500 ? 503 : 502;
}

/** Pure mapping of an upstream Drive response. `head` drops the body. */
export function driveMediaResponse(upstream: Response, head = false): Response {
  const status = upstreamStatus(upstream.status);
  if (status !== upstream.status || status === 416) {
    void upstream.body?.cancel().catch(() => undefined);
    const headers = new Headers();
    const range = upstream.headers.get('Content-Range');
    if (status === 416 && range !== null) headers.set('Content-Range', range);
    return new Response(null, { status, headers });
  }
  const headers = new Headers();
  for (const name of PASSTHROUGH) {
    const value = upstream.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  headers.set('Accept-Ranges', upstream.headers.get('Accept-Ranges') ?? 'bytes');
  headers.set('Content-Type', upstream.headers.get('Content-Type') ?? 'video/mp4');
  if (head) {
    void upstream.body?.cancel().catch(() => undefined);
    return new Response(null, { status, headers });
  }
  return new Response(upstream.body, { status, headers });
}

export interface DriveMediaRequestLike {
  method: string;
  headers: Headers;
  signal?: AbortSignal;
}

/** Serves one drive route request; `fetchMedia` null means no Drive client is wired. */
export async function serveDriveMedia(
  fetchMedia: DriveMediaFetcher | null,
  fileId: string | undefined,
  request: DriveMediaRequestLike,
): Promise<Response> {
  if (fileId === undefined) return new Response(null, { status: 404 });
  if (fetchMedia === null) return new Response(null, { status: 401 });
  try {
    const upstream = await fetchMedia(fileId, request.headers.get('range'), request.signal);
    return driveMediaResponse(upstream, request.method === 'HEAD');
  } catch (error) {
    return driveErrorResponse(error);
  }
}
