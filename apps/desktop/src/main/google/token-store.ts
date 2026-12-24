// SPDX-License-Identifier: GPL-3.0-only
// Refresh token and optional custom OAuth client, encrypted with the OS keychain (Electron
// `safeStorage`, DPAPI on Windows) in `userData/google-auth.bin`. Without encryption nothing is
// written: the user stays signed in for this session only.
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { z } from 'zod';
import type { GoogleClient } from './google-config';

/** The subset of Electron's safeStorage we use (injectable for tests). */
export interface SecretCipher {
  isEncryptionAvailable(): boolean;
  encryptString(plain: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

export interface StoredGoogleAuth {
  refreshToken: string | null;
  customClient: GoogleClient | null;
}

export const EMPTY_STORED_AUTH: StoredGoogleAuth = { refreshToken: null, customClient: null };

const storedSchema = z.object({
  refreshToken: z.string().min(1).max(4096).optional(),
  customClient: z
    .object({ clientId: z.string().min(1).max(200), clientSecret: z.string().min(1).max(200) })
    .optional(),
});

export interface TokenStore {
  /** Never throws: a missing, corrupt or undecryptable file reads as "nothing stored". */
  load(): Promise<StoredGoogleAuth>;
  /** `persisted: false` when encryption is unavailable or the write failed (memory only). */
  save(value: StoredGoogleAuth): Promise<{ persisted: boolean }>;
  /** Removes the file. */
  clear(): Promise<void>;
  isPersistent(): boolean;
}

export function createTokenStore(options: { filePath: string; cipher: SecretCipher }): TokenStore {
  const { filePath, cipher } = options;
  const isPersistent = (): boolean => {
    try {
      return cipher.isEncryptionAvailable();
    } catch {
      return false;
    }
  };

  return {
    isPersistent,

    async load() {
      if (!isPersistent()) return EMPTY_STORED_AUTH;
      try {
        const plain = cipher.decryptString(await readFile(filePath));
        const parsed = storedSchema.safeParse(JSON.parse(plain));
        if (!parsed.success) return EMPTY_STORED_AUTH;
        return {
          refreshToken: parsed.data.refreshToken ?? null,
          customClient: parsed.data.customClient ?? null,
        };
      } catch {
        return EMPTY_STORED_AUTH;
      }
    },

    async save(value) {
      if (!isPersistent()) return { persisted: false };
      if (!value.refreshToken && !value.customClient) {
        await this.clear();
        return { persisted: true };
      }
      const tmp = `${filePath}.tmp`;
      try {
        const body = JSON.stringify({
          ...(value.refreshToken ? { refreshToken: value.refreshToken } : {}),
          ...(value.customClient ? { customClient: value.customClient } : {}),
        });
        await mkdir(dirname(filePath), { recursive: true });
        await writeFile(tmp, cipher.encryptString(body));
        await rename(tmp, filePath);
        return { persisted: true };
      } catch {
        await rm(tmp, { force: true }).catch(() => undefined);
        return { persisted: false };
      }
    },

    async clear() {
      await rm(filePath, { force: true }).catch(() => undefined);
    },
  };
}
