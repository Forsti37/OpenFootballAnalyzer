// SPDX-License-Identifier: GPL-3.0-only
import { realpath } from 'node:fs/promises';
import { protocol } from 'electron';
import { serveDriveMedia } from './drive-media-response';
import type { DriveMediaFetcher } from './drive-types';
import { mediaFileResponse } from './media-file-response';
import {
  isInsideRoot,
  MEDIA_SCHEME,
  normalizeRootId,
  parseDriveMediaPath,
  parseExternalMediaPath,
  resolveMediaPath,
} from './media-path';

const roots = new Map<string, string>();
/** projectRootId (normalised) → sourceId → absolute file path (linked imports). */
const externalFiles = new Map<string, Map<string, string>>();
/** projectRootId (normalised) → sourceId → Drive file id (streamed SRC-3 sources). */
const driveFiles = new Map<string, Map<string, string>>();
let driveFetcher: DriveMediaFetcher | null = null;

/** Must run before app 'ready'. `stream` lets <video> stream the response body progressively. */
export function registerMediaScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: MEDIA_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
        corsEnabled: true,
      },
    },
  ]);
}

const notFound = (): Response => new Response('Not found', { status: 404 });

function decodeRelativePath(url: URL): string | null {
  try {
    return decodeURIComponent(url.pathname).replace(/^\/+/, '');
  } catch {
    return null;
  }
}

export function handleMediaProtocol(): void {
  protocol.handle(MEDIA_SCHEME, async (request) => {
    let parsed: URL;
    try {
      parsed = new URL(request.url);
    } catch {
      return notFound();
    }
    const rootId = normalizeRootId(parsed.hostname);
    const relative = decodeRelativePath(parsed);
    if (relative === null) return notFound();

    const driveId = parseDriveMediaPath(relative);
    if (driveId !== null) {
      return serveDriveMedia(driveFetcher, driveFiles.get(rootId)?.get(driveId), request);
    }

    const externalId = parseExternalMediaPath(relative);
    if (externalId !== null) {
      const absolute = externalFiles.get(rootId)?.get(externalId);
      if (absolute === undefined) return notFound();
      let realExternal: string;
      try {
        realExternal = await realpath(absolute);
      } catch {
        return notFound();
      }
      return mediaFileResponse(realExternal, request);
    }

    const filePath = resolveMediaPath(request.url, roots);
    if (filePath === null) return notFound();
    const root = roots.get(rootId);
    if (root === undefined) return notFound();
    // Symlinks/junctions inside a project folder must not lead outside it.
    let realFile: string;
    let realRoot: string;
    try {
      [realFile, realRoot] = await Promise.all([realpath(filePath), realpath(root)]);
    } catch {
      return notFound(); // missing file or root
    }
    if (!isInsideRoot(realRoot, realFile)) return notFound();
    // Range support (206 + Content-Length) is what keeps <video> seekable; see media-range.ts.
    return mediaFileResponse(realFile, request);
  });
}

/** Called when a project is opened/closed (PRJ-1, M1). */
export function registerMediaRoot(rootId: string, absoluteFolder: string): void {
  roots.set(normalizeRootId(rootId), absoluteFolder);
}

export function unregisterMediaRoot(rootId: string): void {
  const id = normalizeRootId(rootId);
  roots.delete(id);
  externalFiles.delete(id);
  driveFiles.delete(id);
}

/** Allow a linked (non-copied) source to be served under ofa-media://…/external/<sourceId>. */
export function registerExternalMediaFile(
  rootId: string,
  sourceId: string,
  absoluteFile: string,
): void {
  const id = normalizeRootId(rootId);
  let map = externalFiles.get(id);
  if (!map) {
    map = new Map();
    externalFiles.set(id, map);
  }
  map.set(sourceId, absoluteFile);
}

export function unregisterExternalMediaFile(rootId: string, sourceId: string): void {
  externalFiles.get(normalizeRootId(rootId))?.delete(sourceId);
}

/** Allow a Drive source to be streamed under ofa-media://…/drive/<sourceId>. */
export function registerDriveMediaSource(rootId: string, sourceId: string, fileId: string): void {
  const id = normalizeRootId(rootId);
  let map = driveFiles.get(id);
  if (!map) {
    map = new Map();
    driveFiles.set(id, map);
  }
  map.set(sourceId, fileId);
}

export function unregisterDriveMediaSource(rootId: string, sourceId: string): void {
  driveFiles.get(normalizeRootId(rootId))?.delete(sourceId);
}

/** Wired once at startup with the Drive client's fetchMedia; null disables the route (401). */
export function setDriveMediaFetcher(fetchMedia: DriveMediaFetcher | null): void {
  driveFetcher = fetchMedia;
}
