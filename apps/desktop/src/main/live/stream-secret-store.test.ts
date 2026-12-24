// SPDX-License-Identifier: GPL-3.0-only
import { mkdtempSync, readFileSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SecretCipher } from '../google/token-store';
import { createStreamSecretStore, SECRET_MAX_AGE_MS } from './stream-secret-store';

const fakeCipher = (available: boolean): SecretCipher => ({
  isEncryptionAvailable: () => available,
  encryptString: (plain) => Buffer.from(plain, 'utf8').reverse(),
  decryptString: (encrypted) => Buffer.from(encrypted).reverse().toString('utf8'),
});

describe('stream secret store', () => {
  let dir: string;
  let file: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ofa-secret-'));
    file = join(dir, 'live-urls.bin');
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('persists encrypted and survives a restart', async () => {
    const url = 'rtsp://admin:hunter2@cam/stream';
    const first = createStreamSecretStore({ filePath: file, cipher: fakeCipher(true) });
    await first.set('rec1', url);
    expect(readFileSync(file).toString('utf8')).not.toContain('hunter2');
    const second = createStreamSecretStore({ filePath: file, cipher: fakeCipher(true) });
    expect(await second.get('rec1')).toBe(url);
    await second.delete('rec1');
    expect(existsSync(file)).toBe(false);
  });

  it('keeps URLs in memory only without encryption and writes nothing', async () => {
    const store = createStreamSecretStore({ filePath: file, cipher: fakeCipher(false) });
    await store.set('rec1', 'https://x/a.m3u8?t=1');
    expect(await store.get('rec1')).toBe('https://x/a.m3u8?t=1');
    expect(existsSync(file)).toBe(false);
    expect(store.isPersistent()).toBe(false);
  });

  it('reads a corrupt file as empty', async () => {
    const store = createStreamSecretStore({ filePath: file, cipher: fakeCipher(true) });
    await store.set('a', 'https://x/a.m3u8');
    const other = createStreamSecretStore({
      filePath: file,
      cipher: { ...fakeCipher(true), decryptString: () => 'not json' },
    });
    expect(await other.get('a')).toBeNull();
  });

  it('stores headers encrypted, reads them back after restart and deletes them with the URL', async () => {
    const headers = { Cookie: 'sid=COOKIESECRET', Referer: 'https://club.example/' };
    const first = createStreamSecretStore({ filePath: file, cipher: fakeCipher(true) });
    await first.set('rec1', 'https://cdn.example/a.m3u8', headers);
    await first.set('rec2', 'https://cdn.example/b.m3u8');
    expect(readFileSync(file).toString('utf8')).not.toContain('COOKIESECRET');
    const second = createStreamSecretStore({ filePath: file, cipher: fakeCipher(true) });
    expect(await second.get('rec1')).toBe('https://cdn.example/a.m3u8');
    expect(await second.getHeaders('rec1')).toEqual(headers);
    expect(await second.getHeaders('rec2')).toBeNull();
    await second.delete('rec1');
    expect(await second.getHeaders('rec1')).toBeNull();
  });

  it('still reads old files that hold bare URL strings', async () => {
    const cipher = fakeCipher(true);
    writeFileSync(file, cipher.encryptString(JSON.stringify({ old: 'https://x/old.m3u8' })));
    const store = createStreamSecretStore({ filePath: file, cipher });
    expect(await store.get('old')).toBe('https://x/old.m3u8');
    expect(await store.getHeaders('old')).toBeNull();
  });

  it('keeps entries for a day across restarts, then drops them; old files count as expired', async () => {
    let time = 1_000_000;
    const make = () =>
      createStreamSecretStore({ filePath: file, cipher: fakeCipher(true), now: () => time });
    await make().set('rec', 'https://cdn.example/a.m3u8', { Cookie: 'sid=COOKIESECRET' });
    time += SECRET_MAX_AGE_MS;
    const second = make();
    await second.dropExpired();
    expect(await second.getHeaders('rec')).toEqual({ Cookie: 'sid=COOKIESECRET' });
    time += 1;
    const third = make();
    await third.dropExpired();
    expect(await third.get('rec')).toBeNull();
    expect(existsSync(file)).toBe(false);

    writeFileSync(
      file,
      fakeCipher(true).encryptString(JSON.stringify({ old: 'https://x/a.m3u8' })),
    );
    const fourth = make();
    await fourth.dropExpired();
    expect(await fourth.get('old')).toBeNull();
    expect(existsSync(file)).toBe(false);
  });

  it('dropWithHeaders() forgets sessions but keeps plain addresses', async () => {
    const store = createStreamSecretStore({ filePath: file, cipher: fakeCipher(true) });
    await store.set('web', 'https://cdn.example/a.m3u8', { Cookie: 'sid=COOKIESECRET' });
    await store.set('direct', 'https://cdn.example/b.m3u8');
    await store.dropWithHeaders();
    expect(await store.get('web')).toBeNull();
    expect(await store.get('direct')).toBe('https://cdn.example/b.m3u8');
  });
});
