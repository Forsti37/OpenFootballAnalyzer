// SPDX-License-Identifier: GPL-3.0-only
// TAG-1 domain model: TagTemplate / Category / LabelGroup / Label (docs/SPEC.md §0).
import { z } from 'zod';

/** Display name with both UI languages (starter category names live here, not only in i18n). */
export const localizedNameSchema = z
  .object({
    de: z.string().trim().min(1).max(80),
    en: z.string().trim().min(1).max(80),
  })
  .strict();
export type LocalizedName = z.infer<typeof localizedNameSchema>;

/** Default colour for new categories and teams (user data, not a design token). */
export const DEFAULT_TAG_COLOR = '#3D8BFD';

/** Category / label colour as #RRGGBB (user data, not a design token). */
export const tagColorSchema = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'expected #RRGGBB');

export const categoryModeSchema = z.enum(['fixed', 'startstop']);
export type CategoryMode = z.infer<typeof categoryModeSchema>;

/** Single letter A–Z for category hotkeys (digits reserved for TAG-3 player quick-assign). */
export const categoryHotkeySchema = z
  .string()
  .length(1)
  .regex(/^[A-Za-z]$/, 'category hotkey must be a single letter');

/** Optional single key for label quick-assign (letter or digit). */
export const labelHotkeySchema = z
  .string()
  .length(1)
  .regex(/^[A-Za-z0-9]$/, 'label hotkey must be a single letter or digit');

export const labelSchema = z
  .object({
    id: z.string().min(1).max(64),
    name: localizedNameSchema,
    hotkey: labelHotkeySchema.nullable().optional(),
  })
  .strict();
export type Label = z.infer<typeof labelSchema>;

export const labelGroupSchema = z
  .object({
    id: z.string().min(1).max(64),
    name: localizedNameSchema,
    exclusive: z.boolean(),
    labels: z.array(labelSchema).min(1),
  })
  .strict();
export type LabelGroup = z.infer<typeof labelGroupSchema>;

export const categorySchema = z
  .object({
    id: z.string().min(1).max(64),
    name: localizedNameSchema,
    color: tagColorSchema,
    /** null = no hotkey (imports with many categories). */
    hotkey: categoryHotkeySchema.nullable(),
    mode: categoryModeSchema,
    leadMs: z.number().int().min(0).max(60_000),
    lagMs: z.number().int().min(0).max(60_000),
    defaultLabels: z.array(z.string().min(1)).default([]),
    askPlayer: z.boolean(),
    askRating: z.boolean(),
  })
  .strict();
export type Category = z.infer<typeof categorySchema>;

/** Current on-disk / export document version for TagTemplate JSON. */
export const TAG_TEMPLATE_DOCUMENT_VERSION = 1 as const;

export const tagTemplateSchema = z
  .object({
    id: z.string().min(1).max(64),
    version: z.literal(TAG_TEMPLATE_DOCUMENT_VERSION),
    name: localizedNameSchema,
    categories: z.array(categorySchema).min(1),
    labelGroups: z.array(labelGroupSchema).default([]),
  })
  .strict();
export type TagTemplate = z.infer<typeof tagTemplateSchema>;

/** Wire / import envelope: document plus optional metadata ignored by the domain. */
export const tagTemplateDocumentSchema = tagTemplateSchema;
