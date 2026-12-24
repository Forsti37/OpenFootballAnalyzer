// SPDX-License-Identifier: GPL-3.0-only
// SYS-4/5: crash report of the last run and the diagnostics export.
import { z } from 'zod';

/** `text` is exactly what the user would share; private data is already removed. */
export const crashReportSchema = z.object({ at: z.string(), text: z.string() });
export type CrashReport = z.infer<typeof crashReportSchema>;

export const diagnosticsExportResultSchema = z.enum(['saved', 'cancelled', 'failed']);
export type DiagnosticsExportResult = z.infer<typeof diagnosticsExportResultSchema>;
