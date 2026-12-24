// SPDX-License-Identifier: GPL-3.0-only
// Structural copies of the Drive client contract.
// The real objects come from main/google; these interfaces keep sources/media decoupled from it.

export type DriveErrorCode =
  | 'not_configured'
  | 'not_connected'
  | 'auth_failed'
  | 'offline'
  | 'not_found'
  | 'cancelled'
  | 'timeout'
  | 'failed';

export interface DriveFileMeta {
  id: string;
  name: string;
  mimeType: string;
  size: number | null;
}

export interface DriveClient {
  getFile(fileId: string): Promise<DriveFileMeta>;
  fetchMedia(fileId: string, range: string | null, signal?: AbortSignal): Promise<Response>;
  mediaRequest(fileId: string): Promise<{ url: string; authorization: string }>;
}

/** Fetches Drive bytes for the ofa-media://…/drive/<id> route. */
export type DriveMediaFetcher = DriveClient['fetchMedia'];

/** DriveError is a class in main/google; only its `code` matters here. */
export function driveErrorCode(error: unknown): DriveErrorCode | null {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = error.code;
    if (typeof code === 'string') return code as DriveErrorCode;
  }
  return null;
}
