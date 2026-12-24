// SPDX-License-Identifier: GPL-3.0-only
import { appSettingsSchema, DEFAULT_APP_SETTINGS, type AppSettings } from '@ofa/ipc';
import { sql } from 'drizzle-orm';
import { mergeSettings, type SettingsStore } from '../settings-store';
import type { AppDatabase } from './open-database';
import { appSettings } from './schema';

/** Each settings key is one row with a JSON value; unknown or invalid rows fall back to defaults. */
export function createSqliteSettingsStore(db: AppDatabase, now = Date.now): SettingsStore {
  const read = (): AppSettings => {
    const rows = db.select().from(appSettings).all();
    const stored: Record<string, unknown> = {};
    for (const row of rows) {
      try {
        stored[row.key] = JSON.parse(row.value);
      } catch {
        // A corrupt value must not brick the app; the default is used instead.
      }
    }
    const parsed = appSettingsSchema.safeParse({ ...DEFAULT_APP_SETTINGS, ...stored });
    return parsed.success ? parsed.data : { ...DEFAULT_APP_SETTINGS };
  };

  return {
    get: read,
    update: (patch) => {
      const next = mergeSettings(read(), patch);
      const updatedAt = now();
      db.transaction((tx) => {
        for (const [key, value] of Object.entries(next)) {
          tx.insert(appSettings)
            .values({ key, value: JSON.stringify(value), updatedAt })
            .onConflictDoUpdate({
              target: appSettings.key,
              set: { value: sql`excluded.value`, updatedAt: sql`excluded.updated_at` },
            })
            .run();
        }
      });
      return next;
    },
  };
}
