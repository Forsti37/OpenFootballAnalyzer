// SPDX-License-Identifier: GPL-3.0-only
// SYNC-1/2: names, offsets and the main video of the angles, as undoable edits.
import type { AngleError, AngleResult, AngleUpdate } from '@ofa/ipc';
import { eq } from 'drizzle-orm';
import type { HistoryService } from '../edit/history-service';
import { milestones, tags, videoSources } from './project-schema';
import type { ProjectService } from './project-service';
import type { SourceService } from './source-service';

export interface AngleServiceOptions {
  projects: ProjectService;
  history: HistoryService;
  sources: Pick<SourceService, 'list'>;
}

export interface AngleService {
  update(input: AngleUpdate): AngleResult;
  setPrimary(sourceId: string): AngleResult;
}

type ProjectDb = NonNullable<ReturnType<ProjectService['database']>>;
type AngleFields = Pick<
  typeof videoSources.$inferSelect,
  'id' | 'label' | 'offsetMs' | 'isPrimary' | 'synced'
>;

const fail = (error: AngleError): AngleResult => ({ ok: false, error });

export function createAngleService(options: AngleServiceOptions): AngleService {
  const { projects, history, sources } = options;

  const gate = (): { ok: true; db: ProjectDb } | { ok: false; error: AngleError } => {
    const db = projects.database();
    if (!db) return { ok: false, error: 'no_project' };
    if (projects.current()?.readOnly) return { ok: false, error: 'read_only' };
    return { ok: true, db };
  };

  const write = (rows: readonly AngleFields[]): void => {
    const g = gate();
    // Undo/redo after the project was closed or locked by another PC: nothing to do.
    if (!g.ok) return;
    g.db.transaction((tx) => {
      for (const { id, ...fields } of rows) {
        tx.update(videoSources).set(fields).where(eq(videoSources.id, id)).run();
      }
    });
  };

  /** Applies the change and records it as one undo step. */
  const commit = (before: readonly AngleFields[], after: readonly AngleFields[]): AngleResult => {
    write(after);
    history.push({
      undo: () => {
        write(before);
      },
      redo: () => {
        write(after);
      },
    });
    return { ok: true, sources: sources.list() };
  };

  const fieldsOf = (db: ProjectDb): AngleFields[] =>
    db
      .select({
        id: videoSources.id,
        label: videoSources.label,
        offsetMs: videoSources.offsetMs,
        isPrimary: videoSources.isPrimary,
        synced: videoSources.synced,
      })
      .from(videoSources)
      .all();

  return {
    update: ({ sourceId, label, offsetMs }) => {
      const g = gate();
      if (!g.ok) return g;
      const row = fieldsOf(g.db).find((r) => r.id === sourceId);
      if (!row) return fail('not_found');
      if (offsetMs !== undefined && sources.list()[0]?.id === sourceId) return fail('is_primary');
      const next: AngleFields = {
        ...row,
        ...(label === undefined ? {} : { label }),
        ...(offsetMs === undefined ? {} : { offsetMs, synced: true }),
      };
      if (
        next.label === row.label &&
        next.offsetMs === row.offsetMs &&
        next.synced === row.synced
      ) {
        return { ok: true, sources: sources.list() };
      }
      return commit([row], [next]);
    },

    setPrimary: (sourceId) => {
      const g = gate();
      if (!g.ok) return g;
      const before = fieldsOf(g.db);
      const chosen = before.find((r) => r.id === sourceId);
      if (!chosen) return fail('not_found');
      const current = sources.list()[0];
      if (current?.id === sourceId) return { ok: true, sources: sources.list() };
      const placed =
        g.db.select({ id: tags.id }).from(tags).limit(1).get() ??
        g.db.select({ id: milestones.id }).from(milestones).limit(1).get();
      if (placed) return fail('has_tags');
      // Time 0 moves to the new main video; all angles stay aligned to each other. Whoever was
      // never aligned to the old main video is not aligned to the new one either.
      const shift = chosen.offsetMs;
      const after = before.map((r): AngleFields => {
        if (r.id === sourceId) return { ...r, offsetMs: 0, isPrimary: true, synced: true };
        const wasPrimary = r.id === current?.id;
        return {
          ...r,
          offsetMs: (wasPrimary ? 0 : r.offsetMs) - shift,
          isPrimary: false,
          synced: chosen.synced && (wasPrimary || r.synced),
        };
      });
      return commit(before, after);
    },
  };
}
