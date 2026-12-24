// SPDX-License-Identifier: GPL-3.0-only
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { PROJECT_DB_FILE } from '@ofa/core';
import type { RecentProject } from '@ofa/ipc';
import { desc, eq, notInArray, sql } from 'drizzle-orm';
import type { AppDatabase } from '../db/open-database';
import { recentProjects } from '../db/schema';

export const MAX_RECENT_PROJECTS = 12;

export interface RecentProjects {
  list(): RecentProject[];
  has(path: string): boolean;
  touch(path: string, name: string): void;
  forget(path: string): void;
}

export function createRecentProjects(db: AppDatabase, now = Date.now): RecentProjects {
  return {
    list: () =>
      db
        .select()
        .from(recentProjects)
        .orderBy(desc(recentProjects.openedAt))
        .all()
        .map((row) => ({ ...row, available: existsSync(join(row.path, PROJECT_DB_FILE)) })),
    has: (path) =>
      db.select().from(recentProjects).where(eq(recentProjects.path, path)).get() !== undefined,
    touch: (path, name) => {
      db.transaction((tx) => {
        tx.insert(recentProjects)
          .values({ path, name, openedAt: now() })
          .onConflictDoUpdate({
            target: recentProjects.path,
            set: { name: sql`excluded.name`, openedAt: sql`excluded.opened_at` },
          })
          .run();
        const keep = tx
          .select({ path: recentProjects.path })
          .from(recentProjects)
          .orderBy(desc(recentProjects.openedAt))
          .limit(MAX_RECENT_PROJECTS)
          .all()
          .map((row) => row.path);
        tx.delete(recentProjects).where(notInArray(recentProjects.path, keep)).run();
      });
    },
    forget: (path) => {
      db.delete(recentProjects).where(eq(recentProjects.path, path)).run();
    },
  };
}
