// SPDX-License-Identifier: GPL-3.0-only
import type { DriveErrorCode } from '@ofa/ipc';

export type { DriveErrorCode };

/** Everything the Google/Drive layer throws; `code` is what the UI maps to a message. */
export class DriveError extends Error {
  readonly code: DriveErrorCode;

  constructor(code: DriveErrorCode, message?: string, options?: { cause?: unknown }) {
    super(message ?? code, options);
    this.name = 'DriveError';
    this.code = code;
  }
}

/** Drive file ids are URL-safe base64-ish; anything else never reaches a URL. */
export const DRIVE_FILE_ID_PATTERN = /^[A-Za-z0-9_-]{10,128}$/;

export function isDriveFileId(value: string): boolean {
  return DRIVE_FILE_ID_PATTERN.test(value);
}
