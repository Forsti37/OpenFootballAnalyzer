// SPDX-License-Identifier: GPL-3.0-only
import {
  parseKeymapFile,
  resetActions,
  sanitizeOverrides,
  serializeKeymapFile,
  type KeymapOverrides,
} from '@ofa/core';
import type { KeymapImportResult, KeymapOverridesDto } from '@ofa/ipc';

export interface KeymapStore {
  get(): KeymapOverridesDto;
  /** Replaces the full override map after sanitising; returns what was stored. */
  set(overrides: KeymapOverrides): KeymapOverridesDto;
  reset(actionIds?: readonly string[]): KeymapOverridesDto;
  exportFile(): string;
  importFile(text: string): KeymapImportResult;
}

/** IPC zod schemas expect mutable string[]; core keeps overrides readonly. */
export function toKeymapDto(overrides: KeymapOverrides): KeymapOverridesDto {
  return Object.fromEntries(Object.entries(overrides).map(([id, bindings]) => [id, [...bindings]]));
}

export function createMemoryKeymapStore(initial: KeymapOverrides = {}): KeymapStore {
  let current: KeymapOverrides = sanitizeOverrides(initial).overrides;
  return {
    get: () => toKeymapDto(current),
    set: (overrides) => {
      current = sanitizeOverrides(overrides).overrides;
      return toKeymapDto(current);
    },
    reset: (actionIds) => {
      current = resetActions(current, actionIds);
      return toKeymapDto(current);
    },
    exportFile: () => serializeKeymapFile(current),
    importFile: (text) => {
      const parsed = parseKeymapFile(text);
      if (!parsed.ok) return parsed;
      current = parsed.overrides;
      return { ok: true, overrides: toKeymapDto(current), dropped: parsed.dropped };
    },
  };
}
