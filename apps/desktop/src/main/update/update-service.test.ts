// SPDX-License-Identifier: GPL-3.0-only
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Fetch } from './download';
import type { UpdateSource } from './release-feed';
import { createUpdateService, type UpdateService } from './update-service';

const source: UpdateSource = {
  latestUrl: 'https://feed.example/latest',
  downloadPrefix: 'https://feed.example/download/',
  isTrustedUrl: (url) => url.startsWith('https://feed.example/'),
};
const content = Buffer.from('installer content');
const DAY = 24 * 3_600_000;

let dir: string;
let version: string;
let recording: boolean;
let automatic: boolean;
let time: number;
let served: Buffer;
let redirect: string | null;
let onChunk: () => void;
let requests: string[];

const fakeFetch: Fetch = (url) => {
  requests.push(url);
  const respond = (body: string | ReadableStream<Uint8Array>, at = url): Response =>
    Object.defineProperty(new Response(body), 'url', { value: at });
  if (url === source.latestUrl) {
    const name = `OpenFootballAnalyzer-${version}.msi`;
    const digest = `sha256:${createHash('sha256').update(content).digest('hex')}`;
    const browser_download_url = `${source.downloadPrefix}v${version}/${name}`;
    const assets = [{ name, size: content.length, digest, browser_download_url }];
    return Promise.resolve(
      respond(JSON.stringify({ tag_name: `v${version}`, body: 'New', assets })),
    );
  }
  const chunks = [served.subarray(0, 4), served.subarray(4)];
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        const chunk = chunks.shift();
        if (!chunk) {
          controller.close();
          return;
        }
        onChunk();
        controller.enqueue(new Uint8Array(chunk));
      },
    },
    { highWaterMark: 0 },
  );
  return Promise.resolve(respond(stream, redirect ?? url));
};

const create = (fetch: Fetch = fakeFetch): UpdateService =>
  createUpdateService({
    currentVersion: '0.9.0',
    source,
    dir,
    fetch,
    isRecording: () => recording,
    isAutomatic: () => automatic,
    onStatus: () => undefined,
    now: () => time,
  });
const installers = (): string[] => readdirSync(dir).filter((name) => name.includes('.msi'));

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ofa-update-'));
  version = '0.9.1';
  recording = false;
  automatic = true;
  time = DAY;
  served = content;
  redirect = null;
  onChunk = () => undefined;
  requests = [];
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

describe('updates', () => {
  it('downloads a newer version and hands it over on quit', async () => {
    writeFileSync(join(dir, 'OpenFootballAnalyzer-0.8.0.msi'), 'old');
    const updates = create();
    await updates.tick();
    expect(updates.status()).toMatchObject({ phase: 'ready', newVersion: '0.9.1', notes: 'New' });
    expect(installers()).toEqual(['OpenFootballAnalyzer-0.9.1.msi']);
    expect(updates.readyInstaller()?.msi).toBe(join(dir, 'OpenFootballAnalyzer-0.9.1.msi'));
  });

  it.each(['0.9.0', '0.8.9'])('never installs %s over 0.9.0', async (other) => {
    version = other;
    const updates = create();
    await updates.tick();
    expect(updates.status().phase).toBe('upToDate');
    expect(updates.readyInstaller()).toBeNull();
  });

  it('checks once a day, and an hour after a failure', async () => {
    const updates = create();
    await updates.tick();
    const count = requests.length;
    time += DAY - 1;
    await updates.tick();
    expect(requests).toHaveLength(count);
    time += 1;
    await updates.tick();
    // Already downloaded: only the release is asked for.
    expect(requests).toHaveLength(count + 1);

    const offline = create(() => Promise.reject(new Error('offline')));
    await offline.tick();
    expect(offline.status()).toMatchObject({ phase: 'failed', error: 'offline' });
  });

  it.each([
    ['other content', () => (served = Buffer.from('xnstaller content')), 'damaged'],
    ['a shorter file', () => (served = content.subarray(0, 8)), 'damaged'],
    ['a longer file', () => (served = Buffer.concat([content, content])), 'damaged'],
    ['a foreign server', () => (redirect = 'https://evil.example/x.msi'), 'failed'],
  ])('discards %s', async (_name, prepare, error) => {
    prepare();
    const updates = create();
    await updates.tick();
    expect(updates.status()).toMatchObject({ phase: 'failed', error });
    expect(installers()).toEqual([]);
    expect(updates.readyInstaller()).toBeNull();
  });

  it('does nothing while recording, not even when asked', async () => {
    recording = true;
    const updates = create();
    await updates.tick();
    expect(await updates.checkNow()).toMatchObject({ phase: 'failed', error: 'recording' });
    expect(requests).toEqual([]);
  });

  it('a recording that starts interrupts the download; it is made up for later', async () => {
    const updates = create();
    onChunk = () => {
      recording = true;
    };
    await updates.tick();
    expect(updates.status().phase).toBe('idle');
    expect(installers()).toEqual([]);
    onChunk = () => undefined;
    recording = false;
    await updates.tick();
    expect(updates.status().phase).toBe('ready');
  });

  it('switched off: no checks and no install, unless the user asked', async () => {
    automatic = false;
    const updates = create();
    await updates.tick();
    expect(requests).toEqual([]);
    await updates.checkNow();
    expect(updates.readyInstaller()).not.toBeNull();
  });

  it('status and install always agree when the setting changes', async () => {
    const updates = create();
    await updates.checkNow();
    automatic = false;
    updates.automaticChanged();
    expect(updates.status()).toMatchObject({ phase: 'idle', newVersion: null });
    expect(updates.readyInstaller()).toBeNull();
    automatic = true;
    updates.automaticChanged();
    expect(updates.status()).toMatchObject({ phase: 'ready', newVersion: '0.9.1' });
    expect(updates.readyInstaller()).not.toBeNull();
  });

  it('a ready update stays announced when a later check fails', async () => {
    let online = true;
    const updates = create((url, init) =>
      online ? fakeFetch(url, init) : Promise.reject(new Error('offline')),
    );
    await updates.tick();
    online = false;
    time += DAY;
    await updates.tick();
    expect(updates.status()).toMatchObject({ phase: 'ready', newVersion: '0.9.1', notes: 'New' });
    expect(updates.readyInstaller()).not.toBeNull();
  });

  it('never hands over a file that was changed after the download', async () => {
    const updates = create();
    await updates.tick();
    writeFileSync(join(dir, 'OpenFootballAnalyzer-0.9.1.msi'), 'xnstaller content');
    expect(updates.readyInstaller()).toBeNull();
    time += DAY;
    await updates.tick();
    expect(updates.readyInstaller()).not.toBeNull();
  });

  it('gives up a download without new data and says so', async () => {
    vi.useFakeTimers();
    try {
      const updates = create((url, init) => {
        if (url === source.latestUrl) return fakeFetch(url, init);
        return new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            reject(init.signal?.reason as Error);
          });
        });
      });
      const checking = updates.checkNow();
      await vi.waitFor(() => {
        expect(updates.status().phase).toBe('downloading');
      });
      await vi.advanceTimersByTimeAsync(61_000);
      expect(await checking).toMatchObject({ phase: 'failed', error: 'offline' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('removes the installer once it is installed', async () => {
    await create().tick();
    expect(installers()).toHaveLength(1);
    version = '0.9.0';
    await create().tick();
    expect(readdirSync(dir)).toEqual([]);
  });

  it('gives up on an installer that failed three times', async () => {
    const updates = create();
    await updates.tick();
    const installer = updates.readyInstaller();
    if (!installer) throw new Error('no installer');
    writeFileSync(installer.failuresFile, '1603\r\n1602\r\n');
    const second = create();
    await second.tick();
    expect(second.readyInstaller()).not.toBeNull();
    writeFileSync(installer.failuresFile, '1603\r\n1602\r\n1603\r\n');
    const last = create();
    await last.tick();
    expect(last.status()).toMatchObject({ phase: 'failed', error: 'install' });
    expect(last.readyInstaller()).toBeNull();
    version = '0.9.2';
    time += DAY;
    await last.tick();
    expect(last.status().phase).toBe('ready');
  });

  it('is unavailable outside the installed app', async () => {
    const updates = createUpdateService({
      currentVersion: '0.9.0',
      source: null,
      dir: join(dir, 'none'),
      fetch: fakeFetch,
      isRecording: () => false,
      isAutomatic: () => true,
      onStatus: () => undefined,
    });
    await updates.tick();
    expect((await updates.checkNow()).phase).toBe('unsupported');
    expect(requests).toEqual([]);
    expect(existsSync(join(dir, 'none'))).toBe(false);
  });
});
