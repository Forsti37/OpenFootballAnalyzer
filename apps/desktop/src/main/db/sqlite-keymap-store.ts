// SPDX-License-Identifier: GPL-3.0-only
// Keymap overrides live in app_settings under key "keymap" (JSON object, overrides only).
import {
  parseKeymapFile,
  resetActions,
  sanitizeOverrides,
  serializeKeymapFile,
  type KeymapOverrides,
} from '@ofa/core';
import { eq, sql } from 'drizzle-orm';
import { toKeymapDto, type KeymapStore } from '../keymap-store';
import type { AppDatabase } from './open-database';
import { appSettings } from './schema';

export const KEYMAP_SETTING_KEY = 'keymap';

export function createSqliteKeymapStore(db: AppDatabase, now = Date.now): KeymapStore {
  const readRaw = (): unknown => {
    const row = db.select().from(appSettings).where(eq(appSettings.key, KEYMAP_SETTING_KEY)).get();
    if (!row) return {};
    try {
      return JSON.parse(row.value) as unknown;
    } catch {
      return {};
    }
  };

  const read = (): KeymapOverrides => sanitizeOverrides(readRaw()).overrides;

  const write = (overrides: KeymapOverrides): KeymapOverrides => {
    const sanitized = sanitizeOverrides(overrides).overrides;
    const updatedAt = now();
    db.insert(appSettings)
      .values({ key: KEYMAP_SETTING_KEY, value: JSON.stringify(sanitized), updatedAt })
      .onConflictDoUpdate({
        target: appSettings.key,
        set: { value: sql`excluded.value`, updatedAt: sql`excluded.updated_at` },
      })
      .run();
    return sanitized;
  };

  return {
    get: () => toKeymapDto(read()),
    set: (overrides) => toKeymapDto(write(overrides)),
    reset: (actionIds) => toKeymapDto(write(resetActions(read(), actionIds))),
    exportFile: () => serializeKeymapFile(read()),
    importFile: (text) => {
      const parsed = parseKeymapFile(text);
      if (!parsed.ok) return parsed;
      return { ok: true, overrides: toKeymapDto(write(parsed.overrides)), dropped: parsed.dropped };
    },
  };
}
