// SPDX-License-Identifier: GPL-3.0-only
// Test-only: a fake "club stream site". `/` has a login form, `/login` sets an HttpOnly session
// cookie, `/match` fetches a two-variant live HLS master with `fetch`, and every `/hls/*` route
// answers 403 without that cookie (like a real club CDN). `/drm` serves a SAMPLE-AES playlist.
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomBytes } from 'node:crypto';
import { startFakeLiveHlsVariants } from './fake-live-hls';

export interface FakeClubSite {
  /** http://127.0.0.1:<port> (no trailing slash). */
  base: string;
  /** The session cookie value set by /login; must never reach disk or the renderer. */
  cookieValue: string;
  close: () => Promise<void>;
}

const LOGIN_PAGE = `<!doctype html><html><body><h1>Club login</h1>
<form method="post" action="/login">
<input name="username" type="text" aria-label="username">
<input name="password" type="password" aria-label="password">
<button type="submit">Sign in</button></form></body></html>`;

const pageWithFetch = (title: string, urls: string[]): string =>
  `<!doctype html><html><body><h1>${title}</h1><script>
const urls = ${JSON.stringify(urls)};
(async () => {
  const codes = [];
  for (const u of urls) { try { const r = await fetch(u); codes.push(r.status); await r.text(); } catch (e) { codes.push('err'); } }
  document.body.setAttribute('data-fetch', codes.join(','));
})();
</script></body></html>`;

const DRM_MASTER = `#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=1000000,RESOLUTION=640x360
v0.m3u8
`;
const DRM_MEDIA = `#EXTM3U
#EXT-X-VERSION:5
#EXT-X-TARGETDURATION:4
#EXT-X-MEDIA-SEQUENCE:0
#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://x",KEYFORMAT="com.apple.streamingkeydelivery"
#EXTINF:4.0,
seg0.ts
#EXT-X-ENDLIST
`;

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (chunk: Buffer) => {
      data += chunk.toString('utf8');
    });
    req.on('end', () => {
      resolve(data);
    });
  });
}

export async function startFakeClubSite(): Promise<FakeClubSite> {
  const live = await startFakeLiveHlsVariants();
  const cookieValue = `SESSION${randomBytes(12).toString('hex')}`;
  const hasCookie = (req: IncomingMessage): boolean =>
    (req.headers.cookie ?? '').split(/;\s*/).includes(`club_session=${cookieValue}`);

  const server: Server = createServer((req, res) => {
    void (async () => {
      const path = (req.url ?? '').split('?')[0] ?? '';
      const html = (body: string): void => {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(body);
      };
      if (req.method === 'POST' && path === '/login') {
        await readBody(req);
        res
          .writeHead(302, {
            'set-cookie': `club_session=${cookieValue}; HttpOnly; Path=/`,
            location: '/match',
          })
          .end();
        return;
      }
      if (path === '/') {
        html(LOGIN_PAGE);
        return;
      }
      if (path === '/match') {
        html(pageWithFetch('Match', ['/hls/master.m3u8']));
        return;
      }
      if (path === '/drm') {
        html(pageWithFetch('Protected', ['/drm/master.m3u8', '/drm/v0.m3u8']));
        return;
      }
      if (path === '/drm/master.m3u8' || path === '/drm/v0.m3u8') {
        res
          .writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' })
          .end(path.endsWith('master.m3u8') ? DRM_MASTER : DRM_MEDIA);
        return;
      }
      if (path.startsWith('/hls/')) {
        if (!hasCookie(req)) {
          res.writeHead(403).end();
          return;
        }
        const name = path.slice('/hls/'.length);
        const body = live.read(name);
        if (body === null) {
          res.writeHead(404).end();
          return;
        }
        res
          .writeHead(200, { 'content-type': live.contentType(name), 'cache-control': 'no-store' })
          .end(body);
        return;
      }
      res.writeHead(404).end();
    })();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    base: `http://127.0.0.1:${String(port)}`,
    cookieValue,
    close: async () => {
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
        server.closeAllConnections();
      });
      await live.close();
    },
  };
}
