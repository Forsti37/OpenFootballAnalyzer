// SPDX-License-Identifier: GPL-3.0-only
// Tags live here, so durability beats speed: synchronous=FULL survives power loss during a
// live match (CONTRIBUTING.md), at a cost that is invisible for single-row tagging writes.
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import * as schema from './project-schema';

export type ProjectDatabase = BetterSQLite3Database<typeof schema> & {
  $client: Database.Database;
};

export function openProjectDatabase(
  filePath: string,
  options: { migrationsFolder: string; readOnly: boolean; create?: boolean },
): ProjectDatabase {
  const sqlite = new Database(filePath, {
    readonly: options.readOnly,
    fileMustExist: options.create !== true,
  });
  try {
    sqlite.pragma('busy_timeout = 5000');
    if (!options.readOnly) {
      sqlite.pragma('journal_mode = WAL');
      sqlite.pragma('synchronous = FULL');
      sqlite.pragma('foreign_keys = ON');
    }
    const db = drizzle(sqlite, { schema });
    // A read-only viewer cannot migrate; the lock holder does that on its side.
    if (!options.readOnly) migrate(db, { migrationsFolder: options.migrationsFolder });
    return db;
  } catch (error) {
    sqlite.close();
    throw error;
  }
}

/** Folds the WAL into project.sqlite so a synced copy (Google Drive) is complete on its own. */
export function closeProjectDatabase(db: ProjectDatabase): void {
  if (!db.$client.readonly) db.$client.pragma('wal_checkpoint(TRUNCATE)');
  db.$client.close();
}
