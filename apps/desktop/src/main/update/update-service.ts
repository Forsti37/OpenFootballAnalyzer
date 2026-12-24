// SPDX-License-Identifier: GPL-3.0-only
// SYS-3: looks for a newer release, downloads it and hands it over when OFA quits. Never while a
// recording runs, and never in the way: every error ends as a status in the settings.
import { readFileSync } from 'node:fs';
import { mkdir, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { UpdateError, UpdateStatus } from '@ofa/ipc';
import {
  DamagedDownloadError,
  downloadRelease,
  isIntact,
  isIntactSync,
  type Fetch,
} from './download';
import { isNewer, parseRelease, type Release, type UpdateSource } from './release-feed';

const HOUR = 3_600_000;
const CHECK_EVERY = 24 * HOUR;
const RETRY_AFTER = HOUR;
const REQUEST_TIMEOUT = 20_000;
/** Without new data for this long a download is given up; otherwise it could hang forever. */
const STALL_TIMEOUT = 60_000;
/** Reason for stopping a download because a recording runs. */
const INTERRUPTED = new Error('A recording runs');
/** An installer that fails this often is not started again; the user installs it by hand. */
const MAX_FAILURES = 3;

export interface ReadyInstaller {
  msi: string;
  /** Whoever runs the installer adds a line here when it fails. */
  failuresFile: string;
}

export interface UpdateServiceOptions {
  currentVersion: string;
  /** null: this is not an installed app. */
  source: UpdateSource | null;
  dir: string;
  fetch: Fetch;
  isRecording: () => boolean;
  /** The "automatic updates" setting. */
  isAutomatic: () => boolean;
  onStatus: (status: UpdateStatus) => void;
  now?: () => number;
}

export interface UpdateService {
  status(): UpdateStatus;
  /** Asked for by the user; also works with automatic updates off. */
  checkNow(): Promise<UpdateStatus>;
  /** Call often; it decides itself whether it is time. */
  tick(): Promise<void>;
  /** After the "automatic updates" setting was changed. */
  automaticChanged(): void;
  /** Installer to start after quitting, or null. Checks the file once more. */
  readyInstaller(): ReadyInstaller | null;
}

export function createUpdateService({
  currentVersion,
  source,
  dir,
  fetch,
  isRecording,
  isAutomatic,
  onStatus,
  now = Date.now,
}: UpdateServiceOptions): UpdateService {
  let status: UpdateStatus = {
    phase: source ? 'idle' : 'unsupported',
    currentVersion,
    newVersion: null,
    notes: null,
    error: null,
  };
  let ready: Release | null = null;
  let requested = false;
  let nextCheck = 0;
  let running: Promise<void> | null = null;
  let abort = new AbortController();

  const msiPath = (version: string): string => join(dir, `OpenFootballAnalyzer-${version}.msi`);
  const failuresFile = (version: string): string => join(dir, `failed-${version}.txt`);
  const failures = (version: string): number => {
    try {
      return readFileSync(failuresFile(version), 'utf8').trim().split(/\s+/).length;
    } catch {
      return 0;
    }
  };
  const willInstall = (): boolean => ready !== null && (isAutomatic() || requested);
  const set = (patch: Partial<UpdateStatus>): void => {
    status = { ...status, error: null, ...patch };
    onStatus(status);
  };
  /** End of a check. A download that is ready stays the news, whatever a later check says. */
  const settle = (otherwise: Partial<UpdateStatus>): void => {
    if (ready && willInstall()) {
      set({ phase: 'ready', newVersion: ready.version, notes: ready.notes });
    } else {
      set({ newVersion: null, notes: null, ...otherwise });
    }
  };
  const fail = (error: UpdateError): void => {
    settle({ phase: 'failed', error });
  };

  const fetchLatest = async (from: UpdateSource): Promise<Release | null> => {
    const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(REQUEST_TIMEOUT)]);
    const headers = { Accept: 'application/vnd.github+json' };
    const response = await fetch(from.latestUrl, { signal, headers });
    // No release published yet.
    if (response.status === 404) return null;
    if (!response.ok || !from.isTrustedUrl(response.url)) {
      throw new Error(`Release request failed (${String(response.status)})`);
    }
    return parseRelease(await response.json(), from);
  };

  const download = async (from: UpdateSource, release: Release, path: string): Promise<void> => {
    const controller = abort;
    const stop = (): void => {
      controller.abort(new Error('No data for a minute'));
    };
    if (isRecording()) controller.abort(INTERRUPTED);
    let stalled = setTimeout(stop, STALL_TIMEOUT);
    const onChunk = (): void => {
      clearTimeout(stalled);
      stalled = setTimeout(stop, STALL_TIMEOUT);
      // The recording needs the line and the disk more than we do.
      if (isRecording()) controller.abort(INTERRUPTED);
    };
    const { signal } = controller;
    try {
      await downloadRelease(release, path, { source: from, fetch, signal, onChunk });
    } finally {
      clearTimeout(stalled);
    }
  };

  const removeOthers = async (keep: string | null): Promise<void> => {
    await mkdir(dir, { recursive: true });
    for (const name of await readdir(dir)) {
      const ours = /\.msi(\.part)?$|^failed-.*\.txt$/.test(name);
      if (ours && (keep === null || !name.includes(`-${keep}.`))) {
        await rm(join(dir, name), { force: true });
      }
    }
  };

  const run = async (from: UpdateSource): Promise<void> => {
    set({ phase: 'checking' });
    let online = false;
    try {
      const release = await fetchLatest(from);
      online = true;
      if (!release || !isNewer(release.version, currentVersion)) {
        ready = null;
        await removeOthers(null);
        settle({ phase: 'upToDate' });
      } else {
        const { version, notes } = release;
        const path = msiPath(version);
        await removeOthers(version);
        // Often still there from the last run, for example when Windows was shut down.
        if (!(await isIntact(path, release))) {
          ready = null;
          set({ phase: 'downloading', newVersion: version, notes });
          await download(from, release, path);
        }
        ready = failures(version) < MAX_FAILURES ? release : null;
        settle(ready ? { phase: 'idle' } : { phase: 'failed', error: 'install' });
      }
      nextCheck = now() + CHECK_EVERY;
    } catch (error) {
      if (abort.signal.reason === INTERRUPTED) {
        // Simply start again after the recording.
        settle({ phase: 'idle' });
        return;
      }
      nextCheck = now() + RETRY_AFTER;
      console.warn('Update failed', error);
      if (error instanceof DamagedDownloadError) fail('damaged');
      else fail(online && !abort.signal.aborted ? 'failed' : 'offline');
    }
  };

  const start = (): Promise<void> => {
    if (!source) return Promise.resolve();
    if (!running) {
      abort = new AbortController();
      running = run(source).finally(() => {
        running = null;
      });
    }
    return running;
  };

  return {
    status: () => status,
    checkNow: async () => {
      if (!source) return status;
      if (isRecording()) {
        // A finished download stays ready; only the answer to this click is "not now".
        return { ...status, phase: 'failed', error: 'recording' };
      }
      requested = true;
      await start();
      return status;
    },
    tick: async () => {
      if (!isAutomatic() || isRecording() || now() < nextCheck) return;
      await start();
    },
    automaticChanged: () => {
      // "Off" is the last word, also after an earlier "Check now".
      if (!isAutomatic()) requested = false;
      if (!running) settle({ phase: 'idle' });
    },
    readyInstaller: () => {
      if (!ready || !willInstall()) return null;
      const msi = msiPath(ready.version);
      return isIntactSync(msi, ready) ? { msi, failuresFile: failuresFile(ready.version) } : null;
    },
  };
}
