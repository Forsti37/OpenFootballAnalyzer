// SPDX-License-Identifier: GPL-3.0-only
// SRC-3 Google Drive: connection status, Picker import, sign-out, custom OAuth client, and the
// "download a streamed source" action. Tokens never cross IPC; main owns them (CONTRIBUTING.md).
import { z } from 'zod';
import { videoSourceSchema } from './sources';

/** Mirror of `DriveErrorCode` in `apps/desktop/src/main/google`. */
export const DRIVE_ERROR_CODES = [
  'not_configured',
  'not_connected',
  'auth_failed',
  'offline',
  'not_found',
  'cancelled',
  'timeout',
  'failed',
] as const;
export type DriveErrorCode = (typeof DRIVE_ERROR_CODES)[number];

/** Import-side reasons on top of the Drive ones (project state, probing a remote file). */
export const DRIVE_PICK_ERRORS = [
  ...DRIVE_ERROR_CODES,
  'no_project',
  'read_only',
  'not_video',
  'probe_failed',
] as const;
export const drivePickErrorSchema = z.enum(DRIVE_PICK_ERRORS);
export type DrivePickError = z.infer<typeof drivePickErrorSchema>;

export const driveStatusSchema = z.object({
  /** A client id/secret is available (bundled with the build or the user's own). */
  configured: z.boolean(),
  connected: z.boolean(),
  /** E-mail (or display name) of the connected Google account. */
  account: z.string().max(320).nullable(),
  /** True when the user's own OAuth client is in use instead of the bundled one. */
  customClient: z.boolean(),
  /** False when the OS cannot encrypt secrets: sign-in lasts for this session only. */
  persistent: z.boolean(),
});
export type DriveStatus = z.infer<typeof driveStatusSchema>;

export const DRIVE_MAX_PICKED_FILES = 50;

export const drivePickResultSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    sources: z.array(videoSourceSchema).max(DRIVE_MAX_PICKED_FILES),
    failed: z
      .array(z.object({ name: z.string().max(200), error: drivePickErrorSchema }))
      .max(DRIVE_MAX_PICKED_FILES),
  }),
  z.object({ ok: z.literal(false), error: drivePickErrorSchema }),
]);
export type DrivePickResult = z.infer<typeof drivePickResultSchema>;

export const GOOGLE_CLIENT_ID_PATTERN = /^[\w-]+\.apps\.googleusercontent\.com$/;

/** The user's own Google OAuth client; null resets to the bundled one. */
export const driveSetClientSchema = z
  .object({
    clientId: z.string().max(200).regex(GOOGLE_CLIENT_ID_PATTERN),
    clientSecret: z.string().min(1).max(200),
  })
  .strict()
  .nullable();
export type DriveSetClient = z.infer<typeof driveSetClientSchema>;

export const SOURCE_DOWNLOAD_ERRORS = [
  'no_project',
  'read_only',
  'not_found',
  'not_drive',
  'not_remote',
  'already_local',
  'busy',
  'unavailable',
  'private',
  'offline',
  'failed',
] as const;
export const sourceDownloadErrorSchema = z.enum(SOURCE_DOWNLOAD_ERRORS);
export type SourceDownloadError = z.infer<typeof sourceDownloadErrorSchema>;

export const sourceDownloadRequestSchema = z
  .object({ sourceId: z.string().min(1).max(64) })
  .strict();
export type SourceDownloadRequest = z.infer<typeof sourceDownloadRequestSchema>;

/** The download runs as a job; listen to job progress, then refresh source:list. */
export const sourceDownloadResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), jobId: z.string().min(1) }),
  z.object({ ok: z.literal(false), error: sourceDownloadErrorSchema }),
]);
export type SourceDownloadResult = z.infer<typeof sourceDownloadResultSchema>;
