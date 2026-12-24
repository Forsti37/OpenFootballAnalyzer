// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it, vi } from 'vitest';
import type { LiveStartResult, VideoSourceDto } from '@ofa/ipc';
import type { DetectedStream, WebstreamDetector } from './webstream-detector';
import { createWebstreamService } from './webstream-service';
import type { WebstreamWindowManager } from './webstream-window';

const source = (id: string): VideoSourceDto => ({ id }) as unknown as VideoSourceDto;

function setup(opts: {
  project?: { readOnly: boolean } | null;
  streams?: Record<string, DetectedStream>;
  start?: (label: string) => LiveStartResult;
  /** Media playlist text per stream url; null = fetch fails. Default: a clean same-host one. */
  playlist?: (url: string) => string | null;
  cookieHeader?: (url: string) => Promise<string | null>;
}) {
  const streams = opts.streams ?? {};
  const reset = vi.fn();
  const detector: WebstreamDetector = {
    list: () => [],
    resolve: (id) => streams[id] ?? null,
    reset,
    dispose: vi.fn(),
  };
  const openWindow = vi.fn(() => Promise.resolve());
  const closeWindow = vi.fn();
  const window: WebstreamWindowManager = {
    open: openWindow,
    close: closeWindow,
    isOpen: () => true,
    host: () => 'club.example',
  };
  const labels: string[] = [];
  const startFromWebstream = vi.fn((input: { label: string }) => {
    labels.push(input.label);
    return Promise.resolve(
      opts.start ? opts.start(input.label) : { ok: true as const, source: source(input.label) },
    );
  });
  const clearSession = vi.fn(() => Promise.resolve());
  const service = createWebstreamService({
    projects: {
      current: () =>
        opts.project === undefined ? ({ readOnly: false } as never) : (opts.project as never),
    },
    live: { startFromWebstream },
    window,
    detector,
    clearSession,
    fetchText: (url) => Promise.resolve(opts.playlist ? opts.playlist(url) : CLEAN),
    ...(opts.cookieHeader ? { cookieHeader: opts.cookieHeader } : {}),
  });
  return { service, reset, openWindow, closeWindow, startFromWebstream, labels, clearSession };
}

const CLEAN = '#EXTM3U\n#EXTINF:2,\nseg1.ts\n';
const stream = (label: string, drm = false): DetectedStream => ({
  url: `https://cdn.example/${label}.m3u8`,
  headers: { Cookie: 'sid=1' },
  label,
  drm,
});

describe('webstream service', () => {
  it('open validates, needs a writable project, resets the detector', async () => {
    const { service, reset, openWindow } = setup({});
    expect(await service.open('file:///x')).toEqual({ ok: false, error: 'invalid' });
    expect(await service.open('https://user:pw@x.example/')).toEqual({
      ok: false,
      error: 'invalid',
    });
    expect(await service.open('https://club.example/live')).toEqual({ ok: true });
    expect(reset).toHaveBeenCalledTimes(1);
    expect(openWindow).toHaveBeenCalledWith('https://club.example/live');

    expect(await setup({ project: null }).service.open('https://club.example/')).toEqual({
      ok: false,
      error: 'no_project',
    });
    expect(
      await setup({ project: { readOnly: true } }).service.open('https://club.example/'),
    ).toEqual({ ok: false, error: 'read_only' });
  });

  it('record maps unknown ids, DRM and project state', async () => {
    const s = setup({ streams: { a: stream('a'), d: stream('d', true) } });
    expect(await s.service.record(['a', 'zzz'])).toEqual({ ok: false, error: 'not_found' });
    expect(await s.service.record(['a', 'd'])).toEqual({ ok: false, error: 'drm' });
    expect(s.startFromWebstream).not.toHaveBeenCalled();
    expect(await setup({ project: null }).service.record(['a'])).toEqual({
      ok: false,
      error: 'no_project',
    });
  });

  it('record starts one recording per distinct stream, with host-prefixed labels', async () => {
    const s = setup({ streams: { a: stream('1080p'), b: stream('720p') } });
    const result = await s.service.record(['a', 'b', 'a']);
    expect(result.ok && result.sources).toHaveLength(2);
    expect(s.labels).toEqual(['club.example · 1080p', 'club.example · 720p']);
    expect(s.startFromWebstream.mock.calls[0]?.[0]).toMatchObject({ headers: { Cookie: 'sid=1' } });
  });

  it('record adds the partition cookie when the captured headers have none', async () => {
    const startFromWebstream = vi.fn(() =>
      Promise.resolve({ ok: true as const, source: source('x') }),
    );
    const service = createWebstreamService({
      projects: { current: () => ({ readOnly: false }) as never },
      live: { startFromWebstream },
      window: { open: vi.fn(), close: vi.fn(), isOpen: () => true, host: () => null },
      detector: {
        list: () => [],
        resolve: () => ({
          url: 'https://cdn.example/a.m3u8',
          headers: { Referer: 'https://club.example/' },
          label: 'a',
          drm: false,
        }),
        reset: vi.fn(),
        dispose: vi.fn(),
      },
      clearSession: () => Promise.resolve(),
      fetchText: () => Promise.resolve(CLEAN),
      cookieHeader: () => Promise.resolve('sid=9; t=1'),
    });
    await service.record(['a']);
    expect(startFromWebstream.mock.calls[0]).toMatchObject([
      { headers: { Referer: 'https://club.example/', Cookie: 'sid=9; t=1' } },
    ]);
  });

  it('record returns partial successes and maps the first error otherwise', async () => {
    const partial = setup({
      streams: { a: stream('ok'), b: stream('bad') },
      start: (label) =>
        label.includes('bad')
          ? { ok: false, error: 'unreachable' }
          : { ok: true, source: source('x') },
    });
    const r = await partial.service.record(['a', 'b']);
    expect(r.ok && r.sources).toHaveLength(1);
    expect(r.ok && r.failed).toBe(1);

    const none = setup({
      streams: { a: stream('a') },
      start: () => ({ ok: false, error: 'invalid' }),
    });
    expect(await none.service.record(['a'])).toEqual({ ok: false, error: 'unreachable' });
    const disk = setup({
      streams: { a: stream('a') },
      start: () => ({ ok: false, error: 'disk_full' }),
    });
    expect(await disk.service.record(['a'])).toEqual({ ok: false, error: 'disk_full' });
  });

  it('re-checks the media playlist: DRM the detector did not see refuses the whole record', async () => {
    const s = setup({
      streams: { a: stream('a'), b: stream('b') },
      playlist: (url) =>
        url.includes('/b.m3u8')
          ? '#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://k"\n#EXTINF:2,\ns.ts\n'
          : CLEAN,
    });
    expect(await s.service.record(['a', 'b'])).toEqual({ ok: false, error: 'drm' });
    expect(s.startFromWebstream).not.toHaveBeenCalled();
    const unknown = setup({
      streams: { a: stream('a') },
      playlist: () => '#EXTM3U\n#EXT-X-KEY:METHOD=FUTURE-DRM,URI="k"\n#EXTINF:2,\ns.ts\n',
    });
    expect(await unknown.service.record(['a'])).toEqual({ ok: false, error: 'drm' });
  });

  it('refuses (unreachable) when the playlist cannot be fetched or is a master', async () => {
    const down = setup({ streams: { a: stream('a') }, playlist: () => null });
    expect(await down.service.record(['a'])).toEqual({ ok: false, error: 'unreachable' });
    const master = setup({
      streams: { a: stream('a') },
      playlist: () => '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nv.m3u8\n',
    });
    expect(await master.service.record(['a'])).toEqual({ ok: false, error: 'unreachable' });
    expect(master.startFromWebstream).not.toHaveBeenCalled();
  });

  it('never sends Cookie/Authorization when a segment, key or map is on another host', async () => {
    const withCookie = vi.fn(() => Promise.resolve('jar=1'));
    for (const hostile of [
      '#EXTM3U\n#EXTINF:2,\nhttps://evil.example/seg.ts\n',
      '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="https://evil.example/k"\n#EXTINF:2,\ns.ts\n',
      '#EXTM3U\n#EXT-X-MAP:URI="https://evil.example/init.mp4"\n#EXTINF:2,\ns.ts\n',
      '#EXTM3U\n#EXTINF:2,\nhttp://cdn.example/seg.ts\n', // same host, other scheme = other origin
    ]) {
      const s = setup({
        streams: {
          a: {
            ...stream('a'),
            headers: {
              Cookie: 'sid=1',
              authorization: 'Bearer x',
              Referer: 'https://club.example/',
              'User-Agent': 'UA',
            },
          },
        },
        playlist: () => hostile,
        cookieHeader: withCookie,
      });
      const r = await s.service.record(['a']);
      expect(r.ok).toBe(true);
      expect(s.startFromWebstream.mock.calls[0]?.[0]).toMatchObject({
        headers: { Referer: 'https://club.example/', 'User-Agent': 'UA' },
      });
      const sent = (s.startFromWebstream.mock.calls[0]?.[0] as unknown as { headers: object })
        .headers;
      expect(Object.keys(sent).map((n) => n.toLowerCase())).not.toContain('cookie');
      expect(Object.keys(sent).map((n) => n.toLowerCase())).not.toContain('authorization');
    }
    // A hostile playlist must not even trigger the cookie-jar lookup.
    expect(withCookie).not.toHaveBeenCalled();
  });

  it('keeps Cookie/Authorization and adds the jar cookie when everything is on the playlist host', async () => {
    const s = setup({
      streams: {
        a: { ...stream('a'), headers: { Authorization: 'Bearer x' } },
      },
      playlist: () => '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="/k"\n#EXTINF:2,\nseg.ts\n',
      cookieHeader: () => Promise.resolve('jar=1'),
    });
    await s.service.record(['a']);
    expect(s.startFromWebstream.mock.calls[0]?.[0]).toMatchObject({
      headers: { Authorization: 'Bearer x', Cookie: 'jar=1' },
    });
  });

  it('close and clear-logins', async () => {
    const s = setup({});
    s.service.close();
    expect(s.closeWindow).toHaveBeenCalledTimes(1);
    expect(s.reset).toHaveBeenCalledTimes(1); // streams + captured headers are dropped
    await s.service.clearLogins();
    expect(s.closeWindow).toHaveBeenCalledTimes(2);
    expect(s.reset).toHaveBeenCalled();
    expect(s.clearSession).toHaveBeenCalled();
    expect(s.reset).toHaveBeenCalledTimes(2);
    expect(s.service.status()).toEqual({ open: true, host: 'club.example', streams: [] });
  });
});
