// SPDX-License-Identifier: GPL-3.0-only
// IO-4 OFA JSON export/import. Main opens the dialogs; the renderer never supplies a path.
import { z } from 'zod';

export const interopExportOfaResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), path: z.string() }),
  z.object({
    ok: z.literal(false),
    error: z.enum(['no_project', 'no_template', 'cancelled', 'write_failed']),
  }),
]);
export type InteropExportOfaResult = z.infer<typeof interopExportOfaResultSchema>;

export const interopImportReportSchema = z.object({
  tags: z.number().int().nonnegative(),
  links: z.number().int().nonnegative(),
  templateAdded: z.boolean(),
  warnings: z.array(z.string().max(500)).max(200),
});
export type InteropImportReport = z.infer<typeof interopImportReportSchema>;

export const INTEROP_IMPORT_ERRORS = [
  'cancelled',
  'read_failed',
  'too_large',
  'invalid_json',
  'not_ofa',
  'newer_version',
  'invalid',
  'create_failed',
] as const;
export type InteropImportError = (typeof INTEROP_IMPORT_ERRORS)[number];

// interopImportOfaResultSchema lives in channels.ts (needs projectStateSchema; avoids an import cycle).

// --- IO-1 Sportscode XML export ---------------------------------------------------------------

export const SPORTSCODE_MAX_TAG_IDS = 100_000;

export const sportscodeGroupsSchema = z
  .object({
    players: z.boolean(),
    rating: z.boolean(),
    zone: z.boolean(),
    leadsTo: z.boolean(),
    note: z.boolean(),
  })
  .strict();
export type SportscodeGroups = z.infer<typeof sportscodeGroupsSchema>;

/** Mirror of `SportscodeExportOptions` in `@ofa/interop`. */
export const sportscodeExportOptionsSchema = z
  .object({
    language: z.enum(['de', 'en']),
    /** Set when the scope is the current filter; omitted = all tags. */
    tagIds: z.array(z.string().max(64)).max(SPORTSCODE_MAX_TAG_IDS).optional(),
    groups: sportscodeGroupsSchema,
    anonymise: z.boolean(),
    /** 0:00 is the start of the video or the kick-off. */
    timeBase: z.enum(['video', 'kickoff']).optional(),
  })
  .strict();
export type SportscodeExportOptions = z.infer<typeof sportscodeExportOptionsSchema>;

/** Remembered dialog choices (app settings). */
export const sportscodeExportSettingsSchema = z
  .object({
    language: z.enum(['de', 'en']).nullable(),
    scope: z.enum(['all', 'filter']),
    groups: sportscodeGroupsSchema,
    anonymise: z.boolean(),
    /** 0:00 is the start of the video or the kick-off. */
    timeBase: z.enum(['video', 'kickoff']).optional(),
  })
  .strict();
export type SportscodeExportSettings = z.infer<typeof sportscodeExportSettingsSchema>;

export const interopExportSportscodeSchema = z
  .object({ options: sportscodeExportOptionsSchema })
  .strict();
export type InteropExportSportscode = z.infer<typeof interopExportSportscodeSchema>;

// --- IO-2 Sportscode XML import ---------------------------------------------------------------

export const interopSportscodeImportReportSchema = z.object({
  instances: z.number().int().nonnegative(),
  categories: z.number().int().nonnegative(),
  labelGroups: z.number().int().nonnegative(),
  players: z.number().int().nonnegative(),
  templateAdded: z.boolean(),
  warnings: z.array(z.string().max(500)).max(200),
});
export type InteropSportscodeImportReport = z.infer<typeof interopSportscodeImportReportSchema>;

export const INTEROP_IMPORT_SPORTSCODE_ERRORS = [
  'cancelled',
  'read_failed',
  'too_large',
  'invalid_xml',
  'not_sportscode',
  'invalid',
  'create_failed',
] as const;
export type InteropImportSportscodeError = (typeof INTEROP_IMPORT_SPORTSCODE_ERRORS)[number];

// --- IO-3 tag CSV export ----------------------------------------------------------------------

export const TAGS_CSV_MAX_TAG_IDS = SPORTSCODE_MAX_TAG_IDS;

/** Mirror of `TagsCsvOptions` in `@ofa/interop` (language + optional filter ids). */
export const tagsCsvExportOptionsSchema = z
  .object({
    language: z.enum(['de', 'en']),
    /** Set when the scope is the current filter; omitted = all tags. */
    tagIds: z.array(z.string().max(64)).max(TAGS_CSV_MAX_TAG_IDS).optional(),
    /** 0:00 is the start of the video or the kick-off. */
    timeBase: z.enum(['video', 'kickoff']).optional(),
  })
  .strict();
export type TagsCsvExportOptions = z.infer<typeof tagsCsvExportOptionsSchema>;

/** Remembered dialog choices (app settings). */
export const tagsCsvExportSettingsSchema = z
  .object({
    language: z.enum(['de', 'en']).nullable(),
    scope: z.enum(['all', 'filter']),
    /** 0:00 is the start of the video or the kick-off. */
    timeBase: z.enum(['video', 'kickoff']).optional(),
  })
  .strict();
export type TagsCsvExportSettings = z.infer<typeof tagsCsvExportSettingsSchema>;

export const interopExportTagsCsvSchema = z
  .object({ options: tagsCsvExportOptionsSchema })
  .strict();
export type InteropExportTagsCsv = z.infer<typeof interopExportTagsCsvSchema>;
