// SPDX-License-Identifier: GPL-3.0-only
// Full live-stream URLs (they carry tokens / camera passwords) per recording id. Kept in
// `userData/live-urls.bin`, encrypted with the OS keychain (Electron safeStorage) — never in
// the project folder, which may be shared via Drive. Without encryption the URLs live in memory
// only (this session); nothing is ever written in plain text.
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { z } from 'zod';
import type { SecretCipher } from '../google/token-store';

const headersSchema = z.record(z.string().max(64), z.string().max(8192));
/** Older files hold a bare URL string; web-stream entries add the captured request headers. */
const entrySchema = z.union([
  z.string().min(1).max(4096),
  z.object({
    url: z.string().min(1).max(4096),
    headers: headersSchema.optional(),
    savedAt: z.number().optional(),
  }),
]);
const storedSchema = z.record(z.string(), entrySchema);

export const SECRET_MAX_AGE_MS = 24 * 60 * 60 * 1000;

interface Entry {
  url: string;
  /** 0 for entries of older versions: expired. */
  savedAt: number;
  headers?: Record<string, string> | undefined;
}

export interface StreamSecretStore {
  get(recordingId: string): Promise<string | null>;
  /** Captured request headers (Cookie, …) of a web-stream recording; null if none. */
  getHeaders(recordingId: string): Promise<Record<string, string> | null>;
  set(recordingId: string, url: string, headers?: Readonly<Record<string, string>>): Promise<void>;
  delete(recordingId: string): Promise<void>;
  /** App start: a crashed recording can be continued for a day, older entries are dropped. */
  dropExpired(): Promise<void>;
  /** The user cleared the web logins: forget every entry that carries request headers. */
  dropWithHeaders(): Promise<void>;
  /** False when URLs are kept in memory only (no OS encryption available). */
  isPersistent(): boolean;
}

export function createStreamSecretStore(options: {
  filePath: string;
  cipher: SecretCipher;
  now?: () => number;
}): StreamSecretStore {
  const { filePath, cipher } = options;
  const now = options.now ?? Date.now;
  const memory = new Map<string, Entry>();
  let loaded = false;
  // Serialises read-modify-write cycles of the file.
  let queue: Promise<unknown> = Promise.resolve();

  const isPersistent = (): boolean => {
    try {
      return cipher.isEncryptionAvailable();
    } catch {
      return false;
    }
  };

  const ensureLoaded = async (): Promise<void> => {
    if (loaded) return;
    loaded = true;
    if (!isPersistent()) return;
    try {
      const plain = cipher.decryptString(await readFile(filePath));
      const parsed = storedSchema.safeParse(JSON.parse(plain));
      if (parsed.success) {
        for (const [id, entry] of Object.entries(parsed.data)) {
          memory.set(
            id,
            typeof entry === 'string'
              ? { url: entry, savedAt: 0 }
              : { ...entry, savedAt: entry.savedAt ?? 0 },
          );
        }
      }
    } catch {
      // Missing, corrupt or undecryptable: start empty.
    }
  };

  const persist = async (): Promise<void> => {
    if (!isPersistent()) return;
    if (memory.size === 0) {
      await rm(filePath, { force: true }).catch(() => undefined);
      return;
    }
    const tmp = `${filePath}.tmp`;
    try {
      await mkdir(dirname(filePath), { recursive: true });
      await writeFile(tmp, cipher.encryptString(JSON.stringify(Object.fromEntries(memory))));
      await rename(tmp, filePath);
    } catch {
      await rm(tmp, { force: true }).catch(() => undefined);
    }
  };

  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const next = queue.then(task, task);
    queue = next.catch(() => undefined);
    return next;
  };

  const dropWhere = (match: (entry: Entry) => boolean): Promise<void> =>
    serial(async () => {
      await ensureLoaded();
      for (const [id, entry] of memory) if (match(entry)) memory.delete(id);
      // Also rewrites or removes a file that could not be read.
      await persist();
    });

  return {
    isPersistent,
    get: (id) =>
      serial(async () => {
        await ensureLoaded();
        return memory.get(id)?.url ?? null;
      }),
    getHeaders: (id) =>
      serial(async () => {
        await ensureLoaded();
        const headers = memory.get(id)?.headers;
        return headers ? { ...headers } : null;
      }),
    set: (id, url, headers) =>
      serial(async () => {
        await ensureLoaded();
        memory.set(
          id,
          headers && Object.keys(headers).length > 0
            ? { url, headers: { ...headers }, savedAt: now() }
            : { url, savedAt: now() },
        );
        await persist();
      }),
    dropExpired: () => dropWhere((entry) => now() - entry.savedAt > SECRET_MAX_AGE_MS),
    dropWithHeaders: () => dropWhere((entry) => entry.headers !== undefined),
    delete: (id) =>
      serial(async () => {
        await ensureLoaded();
        if (memory.delete(id)) await persist();
      }),
  };
}
