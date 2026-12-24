// SPDX-License-Identifier: GPL-3.0-only
// Minimal Drive v3 client over plain fetch (no googleapis package): file metadata, media bytes
// for the ofa-media streaming route, and the bearer URL for ffprobe.
import { z } from 'zod';
import { DriveError, isDriveFileId } from './drive-error';

export interface DriveFileMeta {
  id: string;
  name: string;
  mimeType: string;
  size: number | null;
}

export interface DriveClient {
  getFile(fileId: string): Promise<DriveFileMeta>;
  /** GET files/{id}?alt=media with the given Range header (null = whole file). */
  fetchMedia(fileId: string, range: string | null, signal?: AbortSignal): Promise<Response>;
  /** Absolute HTTPS URL for ffprobe + the bearer token to send with it. */
  mediaRequest(fileId: string): Promise<{ url: string; authorization: string }>;
  about(): Promise<{ displayName: string; email: string } | null>;
}

export interface DriveClientDeps {
  getAccessToken(): Promise<string>;
  /** Drop the cached access token so the next getAccessToken() refreshes (after a 401). */
  invalidateAccessToken?: () => void;
  driveBase: string;
  fetch?: typeof fetch;
}

const fileSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  mimeType: z.string(),
  // Drive sends int64 as a string and omits it for Google-native documents.
  size: z.union([z.string(), z.number()]).optional(),
});

const aboutSchema = z.object({
  user: z
    .object({ displayName: z.string().optional(), emailAddress: z.string().optional() })
    .optional(),
});

function checkId(fileId: string): string {
  if (!isDriveFileId(fileId)) throw new DriveError('not_found', 'Invalid Drive file id');
  return encodeURIComponent(fileId);
}

function toDriveError(status: number): DriveError {
  if (status === 401) return new DriveError('auth_failed', 'Drive rejected the access token');
  if (status === 404) return new DriveError('not_found', 'Drive file not found');
  return new DriveError('failed', `Drive answered ${status}`);
}

export function createDriveClient(deps: DriveClientDeps): DriveClient {
  const doFetch = deps.fetch ?? fetch;
  const base = deps.driveBase.replace(/\/+$/, '');

  /** One automatic refresh after a 401, then auth_failed. */
  async function authorized(url: string, init: RequestInit = {}): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      const token = await deps.getAccessToken();
      let response: Response;
      try {
        response = await doFetch(url, {
          ...init,
          headers: {
            ...(init.headers as Record<string, string> | undefined),
            Authorization: `Bearer ${token}`,
          },
        });
      } catch (error) {
        if (init.signal?.aborted)
          throw new DriveError('cancelled', 'Request aborted', { cause: error });
        throw new DriveError('offline', 'Network error', { cause: error });
      }
      if (response.status === 401 && attempt === 0) {
        await response.body?.cancel().catch(() => undefined);
        deps.invalidateAccessToken?.();
        continue;
      }
      return response;
    }
  }

  async function ok(response: Response): Promise<Response> {
    if (response.ok) return response;
    await response.body?.cancel().catch(() => undefined);
    throw toDriveError(response.status);
  }

  return {
    async getFile(fileId) {
      const id = checkId(fileId);
      const response = await ok(
        await authorized(`${base}/files/${id}?fields=id,name,mimeType,size`),
      );
      const parsed = fileSchema.safeParse(await response.json().catch(() => null));
      if (!parsed.success) throw new DriveError('failed', 'Unexpected Drive response');
      const size = parsed.data.size === undefined ? null : Number(parsed.data.size);
      return {
        id: parsed.data.id,
        name: parsed.data.name,
        mimeType: parsed.data.mimeType,
        size: size !== null && Number.isFinite(size) && size >= 0 ? size : null,
      };
    },

    async fetchMedia(fileId, range, signal) {
      const id = checkId(fileId);
      const response = await authorized(`${base}/files/${id}?alt=media`, {
        ...(range ? { headers: { Range: range } } : {}),
        ...(signal ? { signal } : {}),
      });
      // 416 is a valid answer for the media protocol to pass through (seek past the end).
      if (response.ok || response.status === 416) return response;
      return ok(response);
    },

    async mediaRequest(fileId) {
      const id = checkId(fileId);
      const token = await deps.getAccessToken();
      return { url: `${base}/files/${id}?alt=media`, authorization: `Bearer ${token}` };
    },

    async about() {
      const response = await ok(
        await authorized(`${base}/about?fields=user(displayName,emailAddress)`),
      );
      const parsed = aboutSchema.safeParse(await response.json().catch(() => null));
      if (!parsed.success || !parsed.data.user) return null;
      const { displayName, emailAddress } = parsed.data.user;
      if (!displayName && !emailAddress) return null;
      return { displayName: displayName ?? '', email: emailAddress ?? '' };
    },
  };
}
