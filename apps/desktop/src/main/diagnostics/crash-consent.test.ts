// SPDX-License-Identifier: GPL-3.0-only
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_APP_SETTINGS } from '@ofa/ipc';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createMemorySettingsStore, type SettingsStore } from '../settings-store';
import { trackCrashConsent } from './crash-consent';
import { createDiagnosticsService } from './diagnostics-service';
import { createLogFile } from './log-file';

let dir: string;
let closed: boolean;
/** Like the SQLite store: unusable once the database is closed. */
function closableStore(crashReports: boolean): SettingsStore {
  const store = createMemorySettingsStore({ ...DEFAULT_APP_SETTINGS, crashReports });
  const open = (): SettingsStore => {
    if (closed) throw new Error('database is closed');
    return store;
  };
  return { get: () => open().get(), update: (patch) => open().update(patch) };
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ofa-consent-'));
  closed = false;
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

it.each([true, false])('a crash after closing the database follows the last answer: %s', (last) => {
  const { settings, enabled } = trackCrashConsent(closableStore(!last));
  const crashFile = join(dir, 'crash.json');
  const diagnostics = createDiagnosticsService({
    logFile: createLogFile({ dir }),
    crashFile,
    redact: (text) => text,
    systemInfo: () => ({}),
    crashReportsEnabled: enabled,
  });
  settings.update({ crashReports: last });
  closed = true;
  diagnostics.recordCrash('main', new Error('while quitting'));
  expect(existsSync(crashFile)).toBe(last);
});

it('counts a withdrawal even when it could not be saved', () => {
  const { settings, enabled } = trackCrashConsent(closableStore(true));
  closed = true;
  expect(() => settings.update({ crashReports: false })).toThrow();
  expect(enabled()).toBe(false);
});
