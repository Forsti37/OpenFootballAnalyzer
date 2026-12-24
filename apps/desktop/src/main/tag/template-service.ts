// SPDX-License-Identifier: GPL-3.0-only
// TAG-1: template library in the app DB. Active snapshot lives in the project via
// TemplateSnapshotService (PRJ-6/7) so undo/autosave stay wired.
import {
  isStarterTemplateId,
  STARTER_TEMPLATES,
  validateTemplate,
  type TagTemplate,
} from '@ofa/core';
import type {
  TemplateDeleteResult,
  TemplateError,
  TemplateExportResult,
  TemplateResult,
  TemplateSummary,
} from '@ofa/ipc';
import { eq } from 'drizzle-orm';
import { ulid } from 'ulid';
import type { AppDatabase } from '../db/open-database';
import { tagTemplates } from '../db/schema';

export interface TemplateServiceOptions {
  db: AppDatabase;
  now?: () => number;
}

export interface TemplateService {
  list(): TemplateSummary[];
  get(id: string): TagTemplate | null;
  create(input: TagTemplate): TemplateResult;
  update(input: TagTemplate): TemplateResult;
  delete(id: string): TemplateDeleteResult;
  importJson(json: string): TemplateResult;
  exportJson(id: string): TemplateExportResult;
  /** Ensure shipped starters exist (idempotent). */
  seedBuiltins(): void;
}

function fail(error: TemplateError, issues?: string[]): TemplateResult {
  return issues === undefined ? { ok: false, error } : { ok: false, error, issues };
}

function parseDocument(raw: string): TagTemplate | null {
  let data: unknown;
  try {
    data = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
  const result = validateTemplate(data);
  return result.ok ? result.template : null;
}

export function createTemplateService(options: TemplateServiceOptions): TemplateService {
  const now = options.now ?? Date.now;
  const { db } = options;

  const seedBuiltins = (): void => {
    const stamp = now();
    for (const starter of STARTER_TEMPLATES) {
      const existing = db.select().from(tagTemplates).where(eq(tagTemplates.id, starter.id)).get();
      if (existing) continue;
      db.insert(tagTemplates)
        .values({
          id: starter.id,
          document: JSON.stringify(starter),
          builtin: true,
          createdAt: stamp,
          updatedAt: stamp,
        })
        .run();
    }
  };

  const list = (): TemplateSummary[] => {
    seedBuiltins();
    return db
      .select()
      .from(tagTemplates)
      .all()
      .map((row) => {
        const template = parseDocument(row.document);
        return {
          id: row.id,
          name: template?.name ?? { de: row.id, en: row.id },
          builtin: row.builtin,
          updatedAt: row.updatedAt,
        };
      })
      .sort((a, b) => {
        const aStarter = isStarterTemplateId(a.id);
        const bStarter = isStarterTemplateId(b.id);
        if (aStarter && bStarter) {
          return (
            STARTER_TEMPLATES.findIndex((t) => t.id === a.id) -
            STARTER_TEMPLATES.findIndex((t) => t.id === b.id)
          );
        }
        if (aStarter !== bStarter) return aStarter ? -1 : 1;
        return a.name.de.localeCompare(b.name.de, 'de');
      });
  };

  const get = (id: string): TagTemplate | null => {
    seedBuiltins();
    const row = db.select().from(tagTemplates).where(eq(tagTemplates.id, id)).get();
    if (!row) return null;
    return parseDocument(row.document);
  };

  const persist = (template: TagTemplate, builtin: boolean, createdAt?: number): TemplateResult => {
    const validated = validateTemplate(template);
    if (!validated.ok || validated.template === null) {
      return fail(
        'invalid',
        validated.issues.map((issue) => `${issue.path}: ${issue.message}`),
      );
    }
    const stamp = now();
    const document = JSON.stringify(validated.template);
    const existing = db
      .select()
      .from(tagTemplates)
      .where(eq(tagTemplates.id, validated.template.id))
      .get();

    if (existing) {
      db.update(tagTemplates)
        .set({
          document,
          builtin: existing.builtin || builtin,
          updatedAt: stamp,
        })
        .where(eq(tagTemplates.id, validated.template.id))
        .run();
    } else {
      db.insert(tagTemplates)
        .values({
          id: validated.template.id,
          document,
          builtin,
          createdAt: createdAt ?? stamp,
          updatedAt: stamp,
        })
        .run();
    }
    return { ok: true, template: validated.template };
  };

  const create = (input: TagTemplate): TemplateResult => {
    seedBuiltins();
    if (db.select().from(tagTemplates).where(eq(tagTemplates.id, input.id)).get()) {
      return persist({ ...input, id: ulid() }, false);
    }
    if (isStarterTemplateId(input.id)) {
      return fail('invalid', ['cannot create over a starter id; use update or a new id']);
    }
    return persist(input, false);
  };

  const update = (input: TagTemplate): TemplateResult => {
    seedBuiltins();
    const existing = db.select().from(tagTemplates).where(eq(tagTemplates.id, input.id)).get();
    if (!existing) return fail('not_found');
    return persist({ ...input, id: existing.id }, existing.builtin);
  };

  const deleteTemplate = (id: string): TemplateDeleteResult => {
    seedBuiltins();
    const existing = db.select().from(tagTemplates).where(eq(tagTemplates.id, id)).get();
    if (!existing) return { ok: false, error: 'not_found' };
    if (existing.builtin || isStarterTemplateId(id)) {
      return { ok: false, error: 'builtin_delete' };
    }
    db.delete(tagTemplates).where(eq(tagTemplates.id, id)).run();
    return { ok: true };
  };

  const importJson = (json: string): TemplateResult => {
    seedBuiltins();
    let data: unknown;
    try {
      data = JSON.parse(json) as unknown;
    } catch {
      return fail('invalid', ['invalid JSON']);
    }
    const validated = validateTemplate(data);
    if (!validated.ok || validated.template === null) {
      return fail(
        'invalid',
        validated.issues.map((issue) => `${issue.path}: ${issue.message}`),
      );
    }
    return persist({ ...validated.template, id: ulid() }, false);
  };

  const exportJson = (id: string): TemplateExportResult => {
    const template = get(id);
    if (!template) return { ok: false, error: 'not_found' };
    return { ok: true, json: `${JSON.stringify(template, null, 2)}\n` };
  };

  return {
    list,
    get,
    create,
    update,
    delete: deleteTemplate,
    importJson,
    exportJson,
    seedBuiltins,
  };
}
