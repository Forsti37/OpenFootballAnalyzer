// SPDX-License-Identifier: GPL-3.0-only
// TAG-8: saved tag filters in the app DB, so a filter like "Pressing by #7, rated ▼" is
// available in every match.
import { parseStoredFilter, tagFilterSchema } from '@ofa/core';
import type { SavedFilterDto, SavedFilterSave } from '@ofa/ipc';
import { asc, eq } from 'drizzle-orm';
import { ulid } from 'ulid';
import type { AppDatabase } from '../db/open-database';
import { savedFilters } from '../db/schema';

export interface FilterService {
  list(): SavedFilterDto[];
  save(input: SavedFilterSave): SavedFilterDto | null;
  delete(id: string): SavedFilterDto[];
}

export function createFilterService(options: {
  db: AppDatabase;
  now?: () => number;
}): FilterService {
  const { db } = options;
  const now = options.now ?? Date.now;

  const list = (): SavedFilterDto[] =>
    db
      .select()
      .from(savedFilters)
      .orderBy(asc(savedFilters.name))
      .all()
      .map((row) => ({
        id: row.id,
        name: row.name,
        filter: parseStoredFilter(row.filter),
        updatedAt: row.updatedAt,
      }));

  return {
    list,
    save: (input) => {
      const filter = tagFilterSchema.parse(input.filter);
      const stamp = now();
      const json = JSON.stringify(filter);
      try {
        const existing = input.id
          ? db.select().from(savedFilters).where(eq(savedFilters.id, input.id)).get()
          : undefined;
        if (existing) {
          db.update(savedFilters)
            .set({ name: input.name, filter: json, updatedAt: stamp })
            .where(eq(savedFilters.id, existing.id))
            .run();
          return { id: existing.id, name: input.name, filter, updatedAt: stamp };
        }
        const id = ulid();
        db.insert(savedFilters)
          .values({ id, name: input.name, filter: json, createdAt: stamp, updatedAt: stamp })
          .run();
        return { id, name: input.name, filter, updatedAt: stamp };
      } catch (error) {
        console.error('Saving filter failed', error);
        return null;
      }
    },
    delete: (id) => {
      db.delete(savedFilters).where(eq(savedFilters.id, id)).run();
      return list();
    },
  };
}
