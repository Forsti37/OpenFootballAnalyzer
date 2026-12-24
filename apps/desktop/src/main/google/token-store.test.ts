// SPDX-License-Identifier: GPL-3.0-only
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTokenStore } from './token-store';
import type { SecretCipher } from './token-store';

function fakeCipher(available = true): SecretCipher {
  return {
    isEncryptionAvailable: () => available,
    encryptString: (plain) => Buffer.from(`enc:${plain}`, 'utf8'),
    decryptString: (buf) => {
      const text = buf.toString('utf8');
      if (!text.startsWith('enc:')) throw new Error('bad');
      return text.slice(4);
    },
  };
}

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ofa-token-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('token store', () => {
  it('round-trips encrypted, leaves no tmp file and never stores plaintext', async () => {
    const file = join(dir, 'google-auth.bin');
    const store = createTokenStore({ filePath: file, cipher: fakeCipher() });
    const value = {
      refreshToken: 'r-token',
      customClient: { clientId: 'x.apps.googleusercontent.com', clientSecret: 's' },
    };
    expect(await store.save(value)).toEqual({ persisted: true });
    expect(await readdir(dir)).toEqual(['google-auth.bin']);
    expect((await readFile(file, 'utf8')).startsWith('enc:')).toBe(true);
    expect(await store.load()).toEqual(value);
  });

  it('refuses to persist without encryption', async () => {
    const file = join(dir, 'google-auth.bin');
    const store = createTokenStore({ filePath: file, cipher: fakeCipher(false) });
    expect(store.isPersistent()).toBe(false);
    expect(await store.save({ refreshToken: 'r', customClient: null })).toEqual({
      persisted: false,
    });
    expect(await readdir(dir)).toEqual([]);
    expect(await store.load()).toEqual({ refreshToken: null, customClient: null });
  });

  it('reads corrupt or foreign files as empty', async () => {
    const file = join(dir, 'google-auth.bin');
    const store = createTokenStore({ filePath: file, cipher: fakeCipher() });
    expect(await store.load()).toEqual({ refreshToken: null, customClient: null });
    await writeFile(file, 'garbage');
    expect(await store.load()).toEqual({ refreshToken: null, customClient: null });
    await writeFile(file, 'enc:{"refreshToken":42}');
    expect(await store.load()).toEqual({ refreshToken: null, customClient: null });
  });

  it('removes the file when saving an empty value and on clear', async () => {
    const file = join(dir, 'google-auth.bin');
    const store = createTokenStore({ filePath: file, cipher: fakeCipher() });
    await store.save({ refreshToken: 'r', customClient: null });
    await store.save({ refreshToken: null, customClient: null });
    expect(await readdir(dir)).toEqual([]);
    await store.save({ refreshToken: 'r', customClient: null });
    await store.clear();
    expect(await readdir(dir)).toEqual([]);
  });
});
