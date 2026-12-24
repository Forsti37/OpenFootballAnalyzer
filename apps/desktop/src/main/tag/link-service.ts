// SPDX-License-Identifier: GPL-3.0-only
// TAG-6 tag links: persistence + undoable commands. Links die with either endpoint tag
// (cascade lives in tag-service so delete + undo is one step).
import type {
  TagLinkCreate,
  TagLinkDeleteResult,
  TagLinkDto,
  TagLinkError,
  TagLinkResult,
} from '@ofa/ipc';
import { and, asc, eq } from 'drizzle-orm';
import { ulid } from 'ulid';
import type { HistoryService } from '../edit/history-service';
import { tagLinks, tags } from '../project/project-schema';
import type { ProjectService } from '../project/project-service';

export interface TagLinkServiceOptions {
  projects: ProjectService;
  history: HistoryService;
  now?: () => number;
  newId?: () => string;
}

export interface TagLinkService {
  list(): TagLinkDto[];
  create(input: TagLinkCreate): TagLinkResult;
  delete(id: string): TagLinkDeleteResult;
}

type ProjectDb = NonNullable<ReturnType<ProjectService['database']>>;
type LinkRow = typeof tagLinks.$inferSelect;

export function linkRowToDto(row: LinkRow): TagLinkDto {
  return {
    id: row.id,
    fromTagId: row.fromTagId,
    toTagId: row.toTagId,
    kind: row.kind as TagLinkDto['kind'],
    createdAt: row.createdAt,
  };
}

const fail = (error: TagLinkError): TagLinkResult => ({ ok: false, error });

export function createTagLinkService(options: TagLinkServiceOptions): TagLinkService {
  const now = options.now ?? Date.now;
  const newId = options.newId ?? ulid;

  const insert = (db: ProjectDb, link: TagLinkDto): void => {
    db.transaction((tx) => {
      tx.insert(tagLinks).values(link).run();
    });
  };
  const remove = (db: ProjectDb, id: string): void => {
    db.transaction((tx) => {
      tx.delete(tagLinks).where(eq(tagLinks.id, id)).run();
    });
  };
  const writableDb = (): ProjectDb | null => {
    const db = options.projects.database();
    if (!db || options.projects.current()?.readOnly) return null;
    return db;
  };

  return {
    list() {
      const db = options.projects.database();
      if (!db) return [];
      return db
        .select()
        .from(tagLinks)
        .orderBy(asc(tagLinks.createdAt), asc(tagLinks.id))
        .all()
        .map(linkRowToDto);
    },

    create(input) {
      const state = options.projects.current();
      const db = options.projects.database();
      if (!state || !db) return fail('no_project');
      if (state.readOnly) return fail('read_only');
      if (input.fromTagId === input.toTagId) return fail('self_link');
      const from = db.select({ id: tags.id }).from(tags).where(eq(tags.id, input.fromTagId)).get();
      const to = db.select({ id: tags.id }).from(tags).where(eq(tags.id, input.toTagId)).get();
      if (!from || !to) return fail('not_found');
      const dup = db
        .select({ id: tagLinks.id })
        .from(tagLinks)
        .where(
          and(
            eq(tagLinks.fromTagId, input.fromTagId),
            eq(tagLinks.toTagId, input.toTagId),
            eq(tagLinks.kind, input.kind),
          ),
        )
        .get();
      if (dup) return fail('duplicate');
      const link: TagLinkDto = {
        id: newId(),
        fromTagId: input.fromTagId,
        toTagId: input.toTagId,
        kind: input.kind,
        createdAt: now(),
      };
      insert(db, link);
      options.history.push({
        undo: () => {
          const open = writableDb();
          if (open) remove(open, link.id);
        },
        redo: () => {
          const open = writableDb();
          if (open) insert(open, link);
        },
      });
      return { ok: true, link };
    },

    delete(id) {
      const state = options.projects.current();
      const db = options.projects.database();
      if (!state || !db || state.readOnly) return { ok: false };
      const existing = db.select().from(tagLinks).where(eq(tagLinks.id, id)).get();
      if (!existing) return { ok: false };
      const before = linkRowToDto(existing);
      remove(db, id);
      options.history.push({
        undo: () => {
          const open = writableDb();
          if (open) insert(open, before);
        },
        redo: () => {
          const open = writableDb();
          if (open) remove(open, id);
        },
      });
      return { ok: true };
    },
  };
}
