// SPDX-License-Identifier: GPL-3.0-only
import type { SettingsStore } from '../settings-store';

export interface CrashConsent {
  /** Use this store for every change, so that the answer below is never out of date. */
  settings: SettingsStore;
  /** Needs no database: a crash while quitting happens after it was closed. */
  enabled: () => boolean;
}

export function trackCrashConsent(store: SettingsStore): CrashConsent {
  let consent = store.get().crashReports;
  return {
    settings: {
      get: () => store.get(),
      update: (patch) => {
        // Withdrawn consent counts even if saving it fails.
        if (patch.crashReports === false) consent = false;
        const next = store.update(patch);
        consent = next.crashReports;
        return next;
      },
    },
    enabled: () => consent,
  };
}
