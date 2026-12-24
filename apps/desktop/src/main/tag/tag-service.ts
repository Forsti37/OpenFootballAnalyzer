// SPDX-License-Identifier: GPL-3.0-only
// Tag persistence with immediate SQLite transactions + undo commands (PRJ-6/7).
import { normaliseTagBounds } from '@ofa/core';
import type { TagCreate, TagDeleteResult, TagDto, TagError, TagResult, TagUpdate } from '@ofa/ipc';
import { asc, eq, or } from 'drizzle-orm';
import { ulid } from 'ulid';
import type { HistoryService } from '../edit/history-service';
import { matchSnapshot, tagLinks, tags } from '../project/project-schema';
import type { ProjectService } from '../project/project-service';
import { linkRowToDto } from './link-service';

export interface TagServiceOptions {
  projects: ProjectService;
  history: HistoryService;
  now?: () => number;
  /** Default author for local tagging until multi-analyst merge exists. */
  authorId?: string;
  newId?: () => string;
}

export interface TagService {
  list(): TagDto[];
  create(input: TagCreate): TagResult;
  update(input: TagUpdate): TagResult;
  delete(id: string): TagDeleteResult;
}

const fail = (error: TagError): TagResult => ({ ok: false, error });
const failDelete = (error: TagError): TagDeleteResult => ({ ok: false, error });

type TagRow = typeof tags.$inferSelect;

function parseStringArray(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
}

function parsePitchPos(raw: string | null): TagDto['pitchPos'] {
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed !== null &&
      typeof parsed === 'object' &&
      typeof (parsed as { x?: unknown }).x === 'number' &&
      typeof (parsed as { y?: unknown }).y === 'number'
    ) {
      return { x: (parsed as { x: number }).x, y: (parsed as { y: number }).y };
    }
  } catch {
    // Corrupt pitch JSON must not break list/read.
  }
  return null;
}

function toDto(row: TagRow): TagDto {
  return {
    id: row.id,
    matchId: row.matchId,
    categoryId: row.categoryId,
    startMs: row.startMs,
    endMs: row.endMs,
    playerIds: parseStringArray(row.playerIds),
    labelIds: parseStringArray(row.labelIds),
    rating: (row.rating as TagDto['rating']) ?? null,
    pitchPos: parsePitchPos(row.pitchPos),
    note: row.note,
    open: row.open,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    authorId: row.authorId,
  };
}

function rowValues(tag: TagDto): typeof tags.$inferInsert {
  return {
    id: tag.id,
    matchId: tag.matchId,
    categoryId: tag.categoryId,
    startMs: tag.startMs,
    endMs: tag.endMs,
    playerIds: JSON.stringify(tag.playerIds),
    labelIds: JSON.stringify(tag.labelIds),
    rating: tag.rating,
    pitchPos: tag.pitchPos === null ? null : JSON.stringify(tag.pitchPos),
    note: tag.note,
    open: tag.open,
    createdAt: tag.createdAt,
    updatedAt: tag.updatedAt,
    authorId: tag.authorId,
  };
}

export function createTagService(options: TagServiceOptions): TagService {
  const now = options.now ?? Date.now;
  const authorId = options.authorId ?? 'local';
  const newId = options.newId ?? ulid;

  const requireWritable = ():
    | { ok: true; db: NonNullable<ReturnType<ProjectService['database']>>; matchId: string }
    | { ok: false; error: TagError } => {
    const state = options.projects.current();
    const db = options.projects.database();
    if (!state || !db) return { ok: false, error: 'no_project' };
    if (state.readOnly) return { ok: false, error: 'read_only' };
    const snapshot = db.select().from(matchSnapshot).all()[0];
    const matchId = snapshot?.matchId ?? state.id;
    return { ok: true, db, matchId };
  };

  const insertTag = (
    db: NonNullable<ReturnType<ProjectService['database']>>,
    tag: TagDto,
  ): void => {
    db.transaction((tx) => {
      tx.insert(tags).values(rowValues(tag)).run();
    });
  };

  const replaceTag = (
    db: NonNullable<ReturnType<ProjectService['database']>>,
    tag: TagDto,
  ): void => {
    db.transaction((tx) => {
      tx.update(tags).set(rowValues(tag)).where(eq(tags.id, tag.id)).run();
    });
  };

  /** Deletes the tag and every link touching it (both directions) in one transaction. */
  const removeTag = (db: NonNullable<ReturnType<ProjectService['database']>>, id: string): void => {
    db.transaction((tx) => {
      tx.delete(tagLinks)
        .where(or(eq(tagLinks.fromTagId, id), eq(tagLinks.toTagId, id)))
        .run();
      tx.delete(tags).where(eq(tags.id, id)).run();
    });
  };

  /** Undo of a delete: tag first, then its links, atomically. */
  const restoreTag = (
    db: NonNullable<ReturnType<ProjectService['database']>>,
    tag: TagDto,
    links: ReturnType<typeof linkRowToDto>[],
  ): void => {
    db.transaction((tx) => {
      tx.insert(tags).values(rowValues(tag)).run();
      for (const link of links) tx.insert(tagLinks).values(link).run();
    });
  };

  return {
    list() {
      const db = options.projects.database();
      if (!db) return [];
      return db
        .select()
        .from(tags)
        .orderBy(asc(tags.startMs), asc(tags.createdAt))
        .all()
        .map(toDto);
    },

    create(input) {
      const gate = requireWritable();
      if (!gate.ok) return fail(gate.error);
      const { db, matchId } = gate;
      const bounds = normaliseTagBounds(input.startMs, input.endMs);
      const createdAt = now();
      const tag: TagDto = {
        id: input.id ?? newId(),
        matchId,
        categoryId: input.categoryId,
        startMs: bounds.startMs,
        endMs: bounds.endMs,
        playerIds: input.playerIds ?? [],
        labelIds: input.labelIds ?? [],
        rating: input.rating ?? null,
        pitchPos: input.pitchPos ?? null,
        note: input.note ?? '',
        open: input.open ?? false,
        createdAt,
        updatedAt: createdAt,
        authorId,
      };
      try {
        insertTag(db, tag);
      } catch {
        return fail('failed');
      }
      options.history.push({
        undo: () => {
          const open = options.projects.database();
          if (!open || options.projects.current()?.readOnly) return;
          removeTag(open, tag.id);
        },
        redo: () => {
          const open = options.projects.database();
          if (!open || options.projects.current()?.readOnly) return;
          insertTag(open, tag);
        },
      });
      return { ok: true, tag };
    },

    update(input) {
      const gate = requireWritable();
      if (!gate.ok) return fail(gate.error);
      const { db } = gate;
      const existing = db.select().from(tags).where(eq(tags.id, input.id)).get();
      if (!existing) return fail('not_found');
      const before = toDto(existing);
      const startMs = input.startMs ?? before.startMs;
      const endMs = input.endMs ?? before.endMs;
      const bounds = normaliseTagBounds(startMs, endMs);
      const after: TagDto = {
        ...before,
        categoryId: input.categoryId ?? before.categoryId,
        startMs: bounds.startMs,
        endMs: bounds.endMs,
        playerIds: input.playerIds ?? before.playerIds,
        labelIds: input.labelIds ?? before.labelIds,
        rating: input.rating !== undefined ? input.rating : before.rating,
        pitchPos: input.pitchPos !== undefined ? input.pitchPos : before.pitchPos,
        note: input.note ?? before.note,
        open: input.open ?? before.open,
        updatedAt: now(),
      };
      try {
        replaceTag(db, after);
      } catch {
        return fail('failed');
      }
      options.history.push({
        undo: () => {
          const open = options.projects.database();
          if (!open || options.projects.current()?.readOnly) return;
          replaceTag(open, before);
        },
        redo: () => {
          const open = options.projects.database();
          if (!open || options.projects.current()?.readOnly) return;
          replaceTag(open, after);
        },
      });
      return { ok: true, tag: after };
    },

    delete(id) {
      const gate = requireWritable();
      if (!gate.ok) return failDelete(gate.error);
      const { db } = gate;
      const existing = db.select().from(tags).where(eq(tags.id, id)).get();
      if (!existing) return failDelete('not_found');
      const before = toDto(existing);
      const removedLinks = db
        .select()
        .from(tagLinks)
        .where(or(eq(tagLinks.fromTagId, id), eq(tagLinks.toTagId, id)))
        .all()
        .map(linkRowToDto);
      try {
        removeTag(db, id);
      } catch {
        return failDelete('failed');
      }
      options.history.push({
        undo: () => {
          const open = options.projects.database();
          if (!open || options.projects.current()?.readOnly) return;
          restoreTag(open, before, removedLinks);
        },
        redo: () => {
          const open = options.projects.database();
          if (!open || options.projects.current()?.readOnly) return;
          removeTag(open, id);
        },
      });
      return { ok: true };
    },
  };
}
