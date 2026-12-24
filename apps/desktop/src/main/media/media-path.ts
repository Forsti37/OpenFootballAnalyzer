// SPDX-License-Identifier: GPL-3.0-only
// ofa-media://<rootId>/<relative/path> → absolute file path, confined to registered roots
// (CONTRIBUTING.md: path whitelisting, project folder only). Pure, so it is fully unit-tested.
// Lexical only: media-protocol.ts re-checks the real path to catch symlinks and junctions.
import { isAbsolute, relative, resolve, sep } from 'node:path';

export const MEDIA_SCHEME = 'ofa-media';

/**
 * Chromium lowercases the host of standard schemes, while root ids are ULIDs (uppercase).
 * All lookups therefore go through this normalisation.
 */
export function normalizeRootId(rootId: string): string {
  return rootId.toLowerCase();
}

/** normalised rootId (e.g. a project id) → absolute folder that may be served. */
export type MediaRoots = ReadonlyMap<string, string>;

/** True if `target` is strictly inside `root` (both absolute). */
export function isInsideRoot(root: string, target: string): boolean {
  const fromRoot = relative(resolve(root), resolve(target));
  return (
    fromRoot !== '' &&
    fromRoot !== '..' &&
    !fromRoot.startsWith(`..${sep}`) &&
    !isAbsolute(fromRoot)
  );
}

export function resolveMediaPath(url: string, roots: MediaRoots): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== `${MEDIA_SCHEME}:`) return null;

  const root = roots.get(normalizeRootId(parsed.hostname));
  if (root === undefined) return null;

  let relativePath: string;
  try {
    relativePath = decodeURIComponent(parsed.pathname).replace(/^\/+/, '');
  } catch {
    return null;
  }
  // Reject anything that could escape the root before resolving: absolute paths, drive letters,
  // NTFS alternate data streams (":"), UNC paths, backslash tricks and NUL bytes.
  if (
    relativePath === '' ||
    relativePath.includes('\0') ||
    relativePath.includes('\\') ||
    relativePath.includes(':') ||
    isAbsolute(relativePath)
  ) {
    return null;
  }

  const target = resolve(root, relativePath);
  return isInsideRoot(root, target) ? target : null;
}

export function mediaUrl(rootId: string, relativePath: string): string {
  const encoded = relativePath.split('/').map(encodeURIComponent).join('/');
  return `${MEDIA_SCHEME}://${normalizeRootId(rootId)}/${encoded}`;
}

/** Virtual path prefix for linked (non-copied) sources; resolved via an exact-file allowlist. */
export const EXTERNAL_MEDIA_PREFIX = 'external';

export function externalMediaUrl(rootId: string, sourceId: string): string {
  return mediaUrl(rootId, `${EXTERNAL_MEDIA_PREFIX}/${sourceId}`);
}

/** Returns the source id when the relative path is `external/<id>`, else null. */
export function parseExternalMediaPath(relativePath: string): string | null {
  const parts = relativePath.split('/');
  if (parts.length !== 2 || parts[0] !== EXTERNAL_MEDIA_PREFIX) return null;
  const id = parts[1];
  return id !== undefined && id !== '' ? id : null;
}

/** Virtual path prefix for Google Drive sources streamed through the main process (SRC-3). */
export const DRIVE_MEDIA_PREFIX = 'drive';

export function driveMediaUrl(rootId: string, sourceId: string): string {
  return mediaUrl(rootId, `${DRIVE_MEDIA_PREFIX}/${sourceId}`);
}

/** Returns the source id when the relative path is `drive/<id>`, else null. */
export function parseDriveMediaPath(relativePath: string): string | null {
  const parts = relativePath.split('/');
  if (parts.length !== 2 || parts[0] !== DRIVE_MEDIA_PREFIX) return null;
  const id = parts[1];
  return id !== undefined && id !== '' ? id : null;
}
