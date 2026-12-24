// SPDX-License-Identifier: GPL-3.0-only
// "Never lose a tag" (CONTRIBUTING.md): WAL + small per-action transactions; NORMAL sync is
// durable across app crashes and loses at most the last transaction on power loss.
import { existsSync, renameSync } from 'node:fs';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import * as schema from './schema';

export type AppDatabase = BetterSQLite3Database<typeof schema> & { $client: Database.Database };

export function openAppDatabase(filePath: string, migrationsFolder: string): AppDatabase {
  const sqlite = new Database(filePath);
  try {
    sqlite.pragma('journal_mode = WAL');
    sqlite.pragma('synchronous = NORMAL');
    sqlite.pragma('foreign_keys = ON');
    sqlite.pragma('busy_timeout = 5000');
    const db = drizzle(sqlite, { schema });
    migrate(db, { migrationsFolder });
    return db;
  } catch (error) {
    sqlite.close();
    throw error;
  }
}

/** Folds the WAL back into the main file so the .sqlite is self-contained (e.g. for sync/copy). */
export function closeAppDatabase(db: AppDatabase): void {
  db.$client.pragma('wal_checkpoint(TRUNCATE)');
  db.$client.close();
}

const CORRUPTION_CODES = new Set(['SQLITE_CORRUPT', 'SQLITE_NOTADB']);

export function isCorruptionError(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && CORRUPTION_CODES.has(code);
}

export interface OpenResult {
  db: AppDatabase;
  /** Where the unreadable file was moved to, if a fresh database had to be created. */
  quarantinedTo?: string;
}

/**
 * The app database only holds preferences, so a corrupt file is moved aside (kept for
 * diagnostics, never deleted) and a fresh one is created instead of blocking startup.
 * Any other error (locked file, missing migrations) is rethrown for the caller to report.
 */
export function openAppDatabaseWithRecovery(
  filePath: string,
  migrationsFolder: string,
  now: () => number = Date.now,
): OpenResult {
  try {
    return { db: openAppDatabase(filePath, migrationsFolder) };
  } catch (error) {
    if (!isCorruptionError(error)) throw error;
    const quarantinedTo = `${filePath}.corrupt-${String(now())}`;
    for (const suffix of ['', '-wal', '-shm']) {
      if (existsSync(filePath + suffix)) renameSync(filePath + suffix, quarantinedTo + suffix);
    }
    return { db: openAppDatabase(filePath, migrationsFolder), quarantinedTo };
  }
}
