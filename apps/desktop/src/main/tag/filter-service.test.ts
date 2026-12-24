// SPDX-License-Identifier: GPL-3.0-only
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EMPTY_TAG_FILTER } from '@ofa/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeAppDatabase, openAppDatabase, type AppDatabase } from '../db/open-database';
import { savedFilters } from '../db/schema';
import { createFilterService } from './filter-service';

const MIGRATIONS = join(__dirname, '..', 'db', 'migrations');

describe('filter service', () => {
  let dir: string;
  let db: AppDatabase;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ofa-filters-'));
    db = openAppDatabase(join(dir, 'ofa.sqlite'), MIGRATIONS);
  });
  afterEach(() => {
    closeAppDatabase(db);
    rmSync(dir, { recursive: true, force: true });
  });

  it('creates, overwrites, lists by name and deletes', () => {
    let clock = 1000;
    const filters = createFilterService({ db, now: () => clock });
    const pressing = filters.save({
      name: 'Pressing #7',
      filter: { ...EMPTY_TAG_FILTER, categoryIds: ['pressing'], playerIds: ['p7'] },
    });
    if (!pressing) throw new Error('not saved');
    filters.save({ name: 'Abschlüsse', filter: { ...EMPTY_TAG_FILTER, categoryIds: ['shot'] } });
    expect(filters.list().map((item) => item.name)).toEqual(['Abschlüsse', 'Pressing #7']);

    clock = 2000;
    const updated = filters.save({
      id: pressing.id,
      name: 'Pressing #7 schlecht',
      filter: { ...pressing.filter, ratings: ['bad'] },
    });
    expect(updated).toMatchObject({ id: pressing.id, updatedAt: 2000 });
    expect(filters.list().find((item) => item.id === pressing.id)?.filter.ratings).toEqual(['bad']);

    expect(filters.delete(pressing.id).map((item) => item.name)).toEqual(['Abschlüsse']);
  });

  it('reads a corrupted row as the empty filter instead of failing the list', () => {
    db.insert(savedFilters)
      .values({ id: 'x', name: 'Broken', filter: '{oops', createdAt: 1, updatedAt: 1 })
      .run();
    expect(createFilterService({ db }).list()).toEqual([
      { id: 'x', name: 'Broken', filter: EMPTY_TAG_FILTER, updatedAt: 1 },
    ]);
  });
});
