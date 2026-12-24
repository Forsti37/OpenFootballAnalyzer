// SPDX-License-Identifier: GPL-3.0-only
// Project-local active template snapshot with immediate commit + undo (PRJ-6/7).
// TAG-1 owns the template library UI; it should call setActive for the project copy.
import type {
  ActiveTemplateResult,
  ActiveTemplateSet,
  ActiveTemplateSnapshot,
  TemplateError,
} from '@ofa/ipc';
import { eq } from 'drizzle-orm';
import type { HistoryService } from '../edit/history-service';
import { activeTemplateSnapshot } from '../project/project-schema';
import type { ProjectService } from '../project/project-service';

const ACTIVE_ROW_ID = 'active';

export interface TemplateSnapshotServiceOptions {
  projects: ProjectService;
  history: HistoryService;
  now?: () => number;
}

export interface TemplateSnapshotService {
  getActive(): ActiveTemplateSnapshot | null;
  setActive(input: ActiveTemplateSet): ActiveTemplateResult;
}

const fail = (error: TemplateError): ActiveTemplateResult => ({ ok: false, error });

export function createTemplateSnapshotService(
  options: TemplateSnapshotServiceOptions,
): TemplateSnapshotService {
  const now = options.now ?? Date.now;

  const readRow = (): ActiveTemplateSnapshot | null => {
    const db = options.projects.database();
    if (!db) return null;
    const row = db
      .select()
      .from(activeTemplateSnapshot)
      .where(eq(activeTemplateSnapshot.id, ACTIVE_ROW_ID))
      .get();
    if (!row) return null;
    try {
      const parsed: unknown = JSON.parse(row.document);
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
      return {
        templateId: row.templateId,
        document: parsed as ActiveTemplateSnapshot['document'],
        updatedAt: row.updatedAt,
      };
    } catch {
      return null;
    }
  };

  const writeRow = (snapshot: ActiveTemplateSnapshot): void => {
    const db = options.projects.database();
    if (!db) throw new Error('no_project');
    const values = {
      id: ACTIVE_ROW_ID,
      templateId: snapshot.templateId,
      document: JSON.stringify(snapshot.document),
      updatedAt: snapshot.updatedAt,
    };
    db.transaction((tx) => {
      tx.insert(activeTemplateSnapshot)
        .values(values)
        .onConflictDoUpdate({
          target: activeTemplateSnapshot.id,
          set: {
            templateId: values.templateId,
            document: values.document,
            updatedAt: values.updatedAt,
          },
        })
        .run();
    });
  };

  const clearRow = (): void => {
    const db = options.projects.database();
    if (!db) return;
    db.transaction((tx) => {
      tx.delete(activeTemplateSnapshot).where(eq(activeTemplateSnapshot.id, ACTIVE_ROW_ID)).run();
    });
  };

  return {
    getActive: readRow,

    setActive(input) {
      const state = options.projects.current();
      const db = options.projects.database();
      if (!state || !db) return fail('no_project');
      if (state.readOnly) return fail('read_only');

      const previous = readRow();
      const next: ActiveTemplateSnapshot = {
        templateId: input.templateId,
        document: input.document,
        updatedAt: now(),
      };
      try {
        writeRow(next);
      } catch {
        return fail('failed');
      }

      // First-open starter seed is not a user edit — keep it off the undo stack.
      if (input.history !== false) {
        options.history.push({
          coalesceKey: 'template:active',
          undo: () => {
            if (!options.projects.database() || options.projects.current()?.readOnly) return;
            if (previous === null) clearRow();
            else writeRow(previous);
          },
          redo: () => {
            if (!options.projects.database() || options.projects.current()?.readOnly) return;
            writeRow(next);
          },
        });
      }

      return { ok: true, snapshot: next };
    },
  };
}
