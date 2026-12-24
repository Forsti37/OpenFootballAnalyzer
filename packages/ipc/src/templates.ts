// SPDX-License-Identifier: GPL-3.0-only
// TAG-1 template library DTOs + project active snapshot (PRJ-6/7 undo/autosave).
import { tagTemplateSchema, type LocalizedName, type TagTemplate } from '@ofa/core';
import { z } from 'zod';

export { tagTemplateSchema };
export type { LocalizedName, TagTemplate };

/**
 * Project snapshot document. TAG-1 writes a full TagTemplate; older PRJ-6/7 tests may use
 * a thinner stub. The tag panel validates with `@ofa/core` validateTemplate before display.
 */
export const templateDocumentSchema = z.record(z.string(), z.unknown());
export type TemplateDocument = z.infer<typeof templateDocumentSchema>;

export const TEMPLATE_ERRORS = [
  'invalid',
  'not_found',
  'builtin_delete',
  'no_project',
  'read_only',
  'failed',
] as const;
export const templateErrorSchema = z.enum(TEMPLATE_ERRORS);
export type TemplateError = z.infer<typeof templateErrorSchema>;

export const templateSummarySchema = z.object({
  id: z.string().min(1),
  name: z.object({ de: z.string().min(1), en: z.string().min(1) }).strict(),
  builtin: z.boolean(),
  updatedAt: z.number().int(),
});
export type TemplateSummary = z.infer<typeof templateSummarySchema>;

export const templateResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), template: tagTemplateSchema }),
  z.object({
    ok: z.literal(false),
    error: templateErrorSchema,
    issues: z.array(z.string()).optional(),
  }),
]);
export type TemplateResult = z.infer<typeof templateResultSchema>;

export const templateDeleteResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), error: templateErrorSchema }),
]);
export type TemplateDeleteResult = z.infer<typeof templateDeleteResultSchema>;

export const templateExportResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), json: z.string() }),
  z.object({ ok: z.literal(false), error: templateErrorSchema }),
]);
export type TemplateExportResult = z.infer<typeof templateExportResultSchema>;

export const templateUpsertSchema = tagTemplateSchema;
export type TemplateUpsert = z.infer<typeof templateUpsertSchema>;

export const templateImportSchema = z.object({ json: z.string().min(2) }).strict();
export type TemplateImport = z.infer<typeof templateImportSchema>;

export const activeTemplateSnapshotSchema = z
  .object({
    templateId: z.string().min(1),
    document: templateDocumentSchema,
    updatedAt: z.number().int(),
  })
  .strict();
export type ActiveTemplateSnapshot = z.infer<typeof activeTemplateSnapshotSchema>;

export const activeTemplateSetSchema = z
  .object({
    templateId: z.string().min(1),
    document: templateDocumentSchema,
    /**
     * When false, persist without pushing onto the session undo stack.
     * Used for the first-open starter seed (not a user edit).
     */
    history: z.boolean().optional(),
  })
  .strict();
export type ActiveTemplateSet = z.infer<typeof activeTemplateSetSchema>;

export const activeTemplateResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), snapshot: activeTemplateSnapshotSchema }),
  z.object({ ok: z.literal(false), error: templateErrorSchema }),
]);
export type ActiveTemplateResult = z.infer<typeof activeTemplateResultSchema>;
