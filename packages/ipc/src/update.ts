// SPDX-License-Identifier: GPL-3.0-only
// SYS-3: what the settings show about updates. The renderer never learns a path or an address.
import { z } from 'zod';

export const updateStatusSchema = z.object({
  /** `unsupported`: not an installed app (development). `ready`: installs when OFA quits. */
  phase: z.enum(['unsupported', 'idle', 'checking', 'upToDate', 'downloading', 'ready', 'failed']),
  currentVersion: z.string(),
  newVersion: z.string().nullable(),
  /** Plain text of the release; shown as text only. */
  notes: z.string().nullable(),
  /** Only with `failed`. `recording`: refused, a recording is running. */
  error: z.enum(['offline', 'recording', 'damaged', 'install', 'failed']).nullable(),
});
export type UpdateStatus = z.infer<typeof updateStatusSchema>;
export type UpdateError = NonNullable<UpdateStatus['error']>;

export const UPDATE_STATUS_EVENT = 'update:status';
