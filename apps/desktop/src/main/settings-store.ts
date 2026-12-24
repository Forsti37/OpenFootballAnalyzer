// SPDX-License-Identifier: GPL-3.0-only
import { appSettingsSchema, DEFAULT_APP_SETTINGS, type AppSettings } from '@ofa/ipc';

/**
 * Main-side update: may touch every key. The renderer's narrower AppSettingsPatch (no paths) is
 * enforced by the IPC schema, not here.
 */
export type SettingsUpdate = { [K in keyof AppSettings]?: AppSettings[K] | undefined };

export interface SettingsStore {
  get(): AppSettings;
  update(patch: SettingsUpdate): AppSettings;
}

/** Applies a partial update; keys explicitly set to `undefined` keep their current value. */
export function mergeSettings(current: AppSettings, patch: SettingsUpdate): AppSettings {
  const defined = Object.fromEntries(
    Object.entries(patch).filter(([, value]) => value !== undefined),
  );
  return appSettingsSchema.parse({ ...current, ...defined });
}

/** Non-persistent store; replaced by the SQLite-backed store in M0-5. */
export function createMemorySettingsStore(
  initial: AppSettings = DEFAULT_APP_SETTINGS,
): SettingsStore {
  let current = { ...initial };
  return {
    get: () => ({ ...current }),
    update: (patch) => {
      current = mergeSettings(current, patch);
      return { ...current };
    },
  };
}
