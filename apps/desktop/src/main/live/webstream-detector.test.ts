// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it, vi } from 'vitest';
import type { HlsPlaylist } from '@ofa/core';
import {
  createSessionFetchText,
  createWebstreamDetector,
  type CapturedHeaders,
  type CompletedDetails,
  type DetectorWebRequest,
  type SendHeadersDetails,
  type WebstreamDetector,
} from './webstream-detector';

const MASTER = 'https://cdn.club.example/live/master.m3u8?token=SECRETTOKEN';
const V1080 = 'https://cdn.club.example/live/1080/index.m3u8?token=SECRETTOKEN';
const V720 = 'https://cdn.club.example/live/720/index.m3u8?token=SECRETTOKEN';
const COOKIE = 'sid=COOKIEVALUE123';

function harness(playlists: Record<string, HlsPlaylist | null>, extra?: { max?: number }) {
  let onSend: ((d: SendHeadersDetails) => void) | null = null;
  let onDone: ((d: CompletedDetails) => void) | null = null;
  const webRequest: DetectorWebRequest = {
    onSendHeaders: (l) => {
      onSend = l;
    },
    onCompleted: (l) => {
      onDone = l;
    },
  };
  const fetched: { url: string; headers: CapturedHeaders }[] = [];
  const fetchText = vi.fn((url: string, headers: CapturedHeaders) => {
    fetched.push({ url, headers });
    return Promise.resolve(`PLAYLIST:${url.split('?')[0] ?? ''}`);
  });
  const parse = vi.fn((text: string) => playlists[text.replace('PLAYLIST:', '')] ?? null);
  let n = 0;
  const detector: WebstreamDetector = createWebstreamDetector({
    webRequest,
    fetchText,
    parse,
    newId: () => `id${String((n += 1))}`,
    ...(extra?.max ? { maxStreams: extra.max } : {}),
  });
  const send = (url: string, headers: Record<string, string> = {}): void => {
    onSend?.({ url, requestHeaders: headers });
  };
  const complete = (url: string, contentType?: string, statusCode = 200): void => {
    onDone?.({
      url,
      statusCode,
      responseHeaders: contentType ? { 'Content-Type': [contentType] } : {},
    });
  };
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  return { detector, send, complete, settle, fetched, fetchText, parse };
}

const master = (drm = false): HlsPlaylist => ({
  kind: 'master',
  drm,
  variants: [
    { uri: V720, width: 1280, height: 720, bandwidth: 2_500_000, name: null },
    { uri: V1080, width: 1920, height: 1080, bandwidth: 5_000_000, name: null },
  ],
});

describe('webstream detector', () => {
  it('lists one stream per master variant with labels, best preselected and no URL', async () => {
    const h = harness({ 'https://cdn.club.example/live/master.m3u8': master() });
    h.send(MASTER, { Cookie: COOKIE, Referer: 'https://club.example/', 'X-Other': 'drop' });
    h.complete(MASTER);
    await h.settle();
    const list = h.detector.list();
    expect(list.map((s) => s.label)).toEqual(['720p · 2.5 Mbit/s', '1080p · 5.0 Mbit/s']);
    expect(list.map((s) => s.best)).toEqual([false, true]);
    expect(list.every((s) => !s.drm)).toBe(true);
    const json = JSON.stringify(list);
    expect(json).not.toContain('cdn.club.example');
    expect(json).not.toContain('SECRETTOKEN');
    expect(list.map((s) => s.id)).toEqual(['id1', 'id2']);
  });

  it('captures only whitelisted headers, passes them to the fetch and the recorder', async () => {
    const h = harness({ 'https://cdn.club.example/live/master.m3u8': master() });
    h.send(MASTER, {
      cookie: COOKIE,
      referer: 'https://club.example/',
      Origin: 'https://club.example',
      'user-agent': 'UA/1',
      Authorization: 'Bearer T',
      'Accept-Language': 'de',
      'X-Other': 'drop',
    });
    h.complete(MASTER);
    await h.settle();
    expect(h.fetched[0]?.headers).toEqual({
      Cookie: COOKIE,
      Referer: 'https://club.example/',
      Origin: 'https://club.example',
      'User-Agent': 'UA/1',
      Authorization: 'Bearer T',
    });
    // Same-origin variant without its own request inherits the master's headers.
    expect(h.detector.resolve('id2')?.headers.Cookie).toBe(COOKIE);
    expect(h.detector.resolve('id2')?.url).toBe(V1080);
  });

  it('never sends the master Cookie/Authorization to a cross-origin variant', async () => {
    const foreign = 'https://evil.example/x/index.m3u8';
    const h = harness({
      'https://cdn.club.example/live/master.m3u8': {
        kind: 'master',
        drm: false,
        variants: [{ uri: foreign, width: null, height: null, bandwidth: 1_000_000, name: 'x' }],
      },
    });
    h.send(MASTER, { Cookie: COOKIE, Authorization: 'Bearer T', Referer: 'https://club.example/' });
    h.complete(MASTER);
    await h.settle();
    expect(h.detector.resolve('id1')?.headers).toEqual({ Referer: 'https://club.example/' });
  });

  it('prefers the headers the page itself sent to a variant', async () => {
    const h = harness({ 'https://cdn.club.example/live/master.m3u8': master() });
    h.send(V1080, { Cookie: 'own=1' });
    h.send(MASTER, { Cookie: COOKIE });
    h.complete(MASTER);
    await h.settle();
    expect(h.detector.resolve('id2')?.headers).toEqual({ Cookie: 'own=1' });
  });

  it('detects by content type and dedupes by URL without query', async () => {
    const media: HlsPlaylist = { kind: 'media', drm: false, encrypted: false, ended: false };
    const h = harness({ 'https://x.example/play': media });
    h.complete('https://x.example/play?t=1', 'Application/VND.Apple.MpegURL; charset=utf-8');
    await h.settle();
    h.complete('https://x.example/play?t=2', 'application/x-mpegurl');
    await h.settle();
    expect(h.fetchText).toHaveBeenCalledTimes(1);
    expect(h.detector.list()).toHaveLength(1);
  });

  it('lists a media playlist that no master references, labelled "Stream N"', async () => {
    const url = 'https://x.example/a/live.M3U8?sig=1';
    const h = harness({
      'https://x.example/a/live.M3U8': {
        kind: 'media',
        drm: false,
        encrypted: false,
        ended: false,
      },
    });
    h.complete(url);
    await h.settle();
    const [only] = h.detector.list();
    expect(only).toMatchObject({ label: 'Stream 1', best: true, drm: false, width: null });
  });

  it('ignores errors and non-playlist responses', async () => {
    const h = harness({});
    h.complete('https://x.example/seg.ts', 'video/mp2t');
    h.complete('https://x.example/a.m3u8', undefined, 403);
    await h.settle();
    expect(h.fetchText).not.toHaveBeenCalled();
  });

  it('skips variant playlists of a known master, even when they arrive while it is parsed', async () => {
    const h = harness({
      'https://cdn.club.example/live/master.m3u8': master(),
      'https://cdn.club.example/live/1080/index.m3u8': {
        kind: 'media',
        drm: false,
        encrypted: false,
        ended: false,
      },
    });
    h.complete(MASTER);
    h.complete(V1080); // the player requests the variant right away
    await h.settle();
    expect(h.detector.list()).toHaveLength(2);
  });

  it('marks DRM from the master and from a variant playlist (whole group)', async () => {
    const h = harness({
      'https://cdn.club.example/live/master.m3u8': master(true),
    });
    h.complete(MASTER);
    await h.settle();
    expect(h.detector.list().map((s) => [s.drm, s.best])).toEqual([
      [true, false],
      [true, false],
    ]);

    const g = harness({
      'https://cdn.club.example/live/master.m3u8': master(false),
      'https://cdn.club.example/live/1080/index.m3u8': {
        kind: 'media',
        drm: true,
        encrypted: true,
        ended: false,
      },
    });
    g.complete(MASTER);
    g.complete(V1080);
    await g.settle();
    expect(g.detector.list().every((s) => s.drm && !s.best)).toBe(true);
  });

  it('caps the list', async () => {
    const playlists: Record<string, HlsPlaylist> = {};
    const h = harness(playlists, { max: 3 });
    for (let i = 0; i < 6; i += 1) {
      playlists[`https://x.example/${String(i)}.m3u8`] = {
        kind: 'media',
        drm: false,
        encrypted: false,
        ended: false,
      };
      h.complete(`https://x.example/${String(i)}.m3u8`);
    }
    await h.settle();
    expect(h.detector.list()).toHaveLength(3);
  });

  it('retries a failed parse a few times, then gives up; reset forgets everything', async () => {
    const h = harness({});
    for (let i = 0; i < 5; i += 1) {
      h.complete('https://x.example/bad.m3u8');
      await h.settle();
    }
    expect(h.fetchText).toHaveBeenCalledTimes(3);
    h.detector.reset();
    h.complete('https://x.example/bad.m3u8');
    await h.settle();
    expect(h.fetchText).toHaveBeenCalledTimes(4);
  });

  it('drops results of a fetch that was in flight during a reset', async () => {
    const h = harness({ 'https://cdn.club.example/live/master.m3u8': master() });
    h.complete(MASTER);
    h.detector.reset();
    await h.settle();
    expect(h.detector.list()).toEqual([]);
  });

  it('dispose detaches the listeners', () => {
    const calls: string[] = [];
    const detector = createWebstreamDetector({
      webRequest: {
        onSendHeaders: (l) => calls.push(l === null ? 'send:null' : 'send'),
        onCompleted: (l) => calls.push(l === null ? 'done:null' : 'done'),
      },
      fetchText: () => Promise.resolve(null),
      parse: () => null,
    });
    detector.dispose();
    expect(calls).toEqual(['send', 'done', 'send:null', 'done:null']);
  });

  it('bounds the remembered request headers', async () => {
    const h = harness({ 'https://cdn.club.example/live/master.m3u8': master() });
    h.send(MASTER, { Cookie: COOKIE });
    for (let i = 0; i < 400; i += 1) h.send(`https://x.example/${String(i)}.js`, { Cookie: 'a=1' });
    h.complete(MASTER);
    await h.settle();
    expect(h.fetched[0]?.headers).toEqual({}); // evicted
  });

  it('honours isRecordable', async () => {
    const detector = createWebstreamDetector({
      webRequest: {
        onSendHeaders: () => undefined,
        onCompleted: (l) =>
          l?.({
            url: 'https://x.example/play',
            statusCode: 200,
            responseHeaders: { 'content-type': 'application/x-mpegurl' },
          }),
      },
      fetchText: () => Promise.resolve('x'),
      parse: () => ({ kind: 'media', drm: false, encrypted: false, ended: false }),
      isRecordable: (url) => url.endsWith('.m3u8'),
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(detector.list()).toEqual([]);
  });
});

describe('flood protection', () => {
  const flood = () => {
    let onDone: ((d: CompletedDetails) => void) | null = null;
    const gates: (() => void)[] = [];
    const fetched: string[] = [];
    const detector = createWebstreamDetector({
      webRequest: {
        onSendHeaders: () => undefined,
        onCompleted: (l) => {
          onDone = l;
        },
      },
      // Junk fetches hang until released; a "real" one answers at once.
      fetchText: (url) => {
        fetched.push(url);
        if (url.includes('real.example')) return Promise.resolve('REAL');
        return new Promise((resolve) => {
          gates.push(() => {
            resolve(null);
          });
        });
      },
      parse: (text) =>
        text === 'REAL' ? { kind: 'media', drm: false, encrypted: false, ended: false } : null,
      newId: () => 'real-id',
    });
    const complete = (url: string): void => {
      onDone?.({ url, statusCode: 200 });
    };
    return { detector, complete, gates, fetched };
  };
  const tick = async (): Promise<void> => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  };

  it('bounds fetches for 1000 junk candidates and still finds a later real playlist', async () => {
    const f = flood();
    for (let i = 0; i < 1000; i += 1) f.complete(`https://junk.example/${String(i)}.m3u8`);
    await tick();
    // One origin: one running fetch + a capped backlog, the rest is dropped.
    expect(f.fetched.length).toBeLessThanOrEqual(1);
    f.complete('https://real.example/live/index.m3u8');
    await tick();
    expect(f.detector.list()).toHaveLength(1);
    // Drain the junk backlog: never more than the per-origin cap was accepted.
    for (let i = 0; i < 200; i += 1) {
      f.gates.shift()?.();
      await tick();
    }
    expect(f.fetched.filter((u) => u.includes('junk')).length).toBeLessThanOrEqual(11);
  });

  it('caps the global backlog at 50 queued candidates', async () => {
    const f = flood();
    for (let i = 0; i < 300; i += 1) f.complete(`https://h${String(i)}.example/a.m3u8`);
    await tick();
    for (let i = 0; i < 400; i += 1) {
      f.gates.shift()?.();
      await tick();
    }
    expect(f.fetched.length).toBeLessThanOrEqual(53);
  });

  it('runs fetches of different origins in parallel (max 3)', async () => {
    const f = flood();
    for (let i = 0; i < 6; i += 1) f.complete(`https://h${String(i)}.example/a.m3u8`);
    await tick();
    expect(f.fetched).toHaveLength(3);
  });
});

describe('session fetch', () => {
  const streamed = (chunks: string[]) => {
    const encoder = new TextEncoder();
    let i = 0;
    const cancel = vi.fn(() => Promise.resolve());
    return {
      cancel,
      response: {
        ok: true,
        headers: { get: () => null },
        text: () => Promise.reject(new Error('text() must not be used')),
        body: {
          getReader: () => ({
            read: () =>
              Promise.resolve(
                i < chunks.length
                  ? { done: false, value: encoder.encode(chunks[i++]) }
                  : { done: true },
              ),
            cancel,
          }),
        },
      },
    };
  };

  it('aborts a streamed body at 512 KB without Content-Length', async () => {
    const big = 'x'.repeat(100_000);
    const s = streamed(Array.from({ length: 10 }, () => big));
    expect(
      await createSessionFetchText(() => Promise.resolve(s.response))('https://x', {}),
    ).toBeNull();
    expect(s.cancel).toHaveBeenCalled();
  });

  it('reads a small streamed body', async () => {
    const s = streamed(['#EXT', 'M3U8']);
    expect(await createSessionFetchText(() => Promise.resolve(s.response))('https://x', {})).toBe(
      '#EXTM3U8',
    );
  });

  const response = (text: string, ok = true, length = '0') => ({
    ok,
    headers: { get: (n: string) => (n === 'content-length' ? length : null) },
    text: () => Promise.resolve(text),
  });

  it('sends headers without Cookie, with session credentials', async () => {
    const sessionFetch = vi.fn(() => Promise.resolve(response('#EXTM3U')));
    const fetchText = createSessionFetchText(sessionFetch);
    expect(await fetchText('https://x/a.m3u8', { Cookie: 'a=1', Referer: 'https://r/' })).toBe(
      '#EXTM3U',
    );
    const init = (
      sessionFetch.mock.calls[0] as unknown as [string, { headers: object; credentials: string }]
    )[1];
    expect(init.headers).toEqual({ Referer: 'https://r/' });
    expect(init.credentials).toBe('include');
  });

  it('returns null on errors, big bodies and failures', async () => {
    expect(
      await createSessionFetchText(() => Promise.resolve(response('x', false)))('https://x', {}),
    ).toBeNull();
    expect(
      await createSessionFetchText(() => Promise.resolve(response('x', true, '600000')))(
        'https://x',
        {},
      ),
    ).toBeNull();
    expect(
      await createSessionFetchText(() => Promise.resolve(response('x'.repeat(600_000))))(
        'https://x',
        {},
      ),
    ).toBeNull();
    expect(
      await createSessionFetchText(() => Promise.reject(new Error('net')))('https://x', {}),
    ).toBeNull();
  });
});
