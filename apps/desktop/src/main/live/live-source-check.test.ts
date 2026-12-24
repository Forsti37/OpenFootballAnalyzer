// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { checkLiveSource } from './live-source-check';

const LIVE = '#EXTM3U\n#EXTINF:2,\nseg1.ts\n';
type Page = string | { redirect: string } | { status: number };

/** Serves fixed pages and records which request carried which headers. */
function site(pages: Record<string, Page>) {
  const seen: { url: string; headers: Record<string, string> }[] = [];
  const fetchLike = (url: string, init: { headers: Record<string, string> }): Promise<Response> => {
    seen.push({ url, headers: init.headers });
    const page = pages[url];
    if (page === undefined) return Promise.reject(new Error('network'));
    if (typeof page === 'string') return Promise.resolve(new Response(page));
    if ('status' in page) return Promise.resolve(new Response('', { status: page.status }));
    return Promise.resolve(
      new Response(null, { status: 302, headers: { location: page.redirect } }),
    );
  };
  return { seen, fetchLike };
}
const URL_A = 'https://a.example/live/index.m3u8?token=t';
const COOKIE = { Cookie: 'sid=1', 'User-Agent': 'ua' };

describe('checkLiveSource', () => {
  it('tells live, ended, protected and unreachable apart', async () => {
    const check = (page: Page) =>
      checkLiveSource(URL_A, undefined, site({ [URL_A]: page }).fetchLike);
    expect(await check(LIVE)).toBe('live');
    expect(await check(`${LIVE}#EXT-X-ENDLIST\n`)).toBe('ended');
    expect(await check(`#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI="k"\n#EXTINF:2,\ns.ts\n`)).toBe(
      'blocked',
    );
    expect(await check('<html>Wi-Fi login</html>')).toBe('offline');
    expect(await check({ status: 404 })).toBe('offline');
    expect(await checkLiveSource(URL_A, undefined, site({}).fetchLike)).toBe('offline');
  });

  it('looks into a variant of a master playlist', async () => {
    const { fetchLike } = site({
      [URL_A]: '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nv0.m3u8\n',
      'https://a.example/live/v0.m3u8': `${LIVE}#EXT-X-ENDLIST\n`,
    });
    expect(await checkLiveSource(URL_A, undefined, fetchLike)).toBe('ended');
  });

  it('never sends the login to another host', async () => {
    const other = 'https://b.example/x.m3u8';
    const redirected = site({ [URL_A]: { redirect: other }, [other]: LIVE });
    expect(await checkLiveSource(URL_A, { Authorization: 'x' }, redirected.fetchLike)).toBe(
      'blocked',
    );
    redirected.seen.length = 0;
    // The usual CDN redirect: the cookie stays behind, the stream may go on.
    expect(await checkLiveSource(URL_A, COOKIE, redirected.fetchLike)).toBe('live');
    expect(redirected.seen.map((r) => r.headers)).toEqual([COOKIE, { 'User-Agent': 'ua' }]);

    const evil = 'https://evila.example/x.m3u8';
    const lookalike = site({ [URL_A]: { redirect: evil }, [evil]: LIVE });
    expect(await checkLiveSource(URL_A, COOKIE, lookalike.fetchLike)).toBe('blocked');

    // Every segment is back home, but the redirect itself leads through another host.
    const detour = site({
      [URL_A]: { redirect: other },
      [other]: '#EXTM3U\n#EXTINF:2,\nhttps://a.example/s.ts\n',
    });
    expect(await checkLiveSource(URL_A, { Authorization: 'x' }, detour.fetchLike)).toBe('blocked');
    // Cookies are bound to their host in ffmpeg, so this stream may go on.
    expect(await checkLiveSource(URL_A, COOKIE, detour.fetchLike)).toBe('live');

    const master = site({
      [URL_A]: '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nv0.m3u8\n',
      'https://a.example/live/v0.m3u8': LIVE,
    });
    expect(await checkLiveSource(URL_A, COOKIE, master.fetchLike)).toBe('blocked');
    expect(await checkLiveSource(URL_A, undefined, master.fetchLike)).toBe('live');

    const foreign = site({ [URL_A]: '#EXTM3U\n#EXTINF:2,\nhttps://b.example/s.ts\n' });
    expect(await checkLiveSource(URL_A, COOKIE, foreign.fetchLike)).toBe('blocked');
    expect(await checkLiveSource(URL_A, undefined, foreign.fetchLike)).toBe('live');
  });

  it('turns credentials in the address into Basic auth and stops redirect loops', async () => {
    const plain = 'https://a.example/index.m3u8';
    const { seen, fetchLike } = site({ [plain]: { redirect: plain } });
    expect(await checkLiveSource('https://u:p@a.example/index.m3u8', undefined, fetchLike)).toBe(
      'offline',
    );
    expect(seen).toHaveLength(6);
    expect(seen[0]?.headers.Authorization).toBe(`Basic ${btoa('u:p')}`);
  });
});
