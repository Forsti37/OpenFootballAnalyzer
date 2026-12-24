// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { driveErrorStatus, driveMediaResponse, serveDriveMedia } from './drive-media-response';
import { driveMediaUrl, parseDriveMediaPath } from './media-path';

const headers = (range: string | null): Headers =>
  new Headers(range === null ? {} : { Range: range });

describe('driveMediaResponse', () => {
  it('passes 206 with only the allowed headers', async () => {
    const upstream = new Response('abc', {
      status: 206,
      headers: {
        'Content-Range': 'bytes 0-2/10',
        'Content-Length': '3',
        'Content-Type': 'video/webm',
        'Set-Cookie': 'x=1',
        'X-Goog-Thing': 'y',
      },
    });
    const res = driveMediaResponse(upstream);
    expect(res.status).toBe(206);
    expect(res.headers.get('Content-Range')).toBe('bytes 0-2/10');
    expect(res.headers.get('Content-Length')).toBe('3');
    expect(res.headers.get('Accept-Ranges')).toBe('bytes');
    expect(res.headers.get('Content-Type')).toBe('video/webm');
    expect(res.headers.get('Set-Cookie')).toBeNull();
    expect(res.headers.get('X-Goog-Thing')).toBeNull();
    expect(await res.text()).toBe('abc');
  });

  it('defaults Content-Type to video/mp4', () => {
    const res = driveMediaResponse(new Response(null, { status: 200 }));
    expect(res.headers.get('Content-Type')).toBe('video/mp4');
  });

  it('keeps 416 with Content-Range and maps other statuses', () => {
    const r416 = driveMediaResponse(
      new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */10' } }),
    );
    expect(r416.status).toBe(416);
    expect(r416.headers.get('Content-Range')).toBe('bytes */10');
    expect(driveMediaResponse(new Response(null, { status: 403 })).status).toBe(401);
    expect(driveMediaResponse(new Response(null, { status: 404 })).status).toBe(404);
    expect(driveMediaResponse(new Response(null, { status: 500 })).status).toBe(503);
  });

  it('drops the body for HEAD', async () => {
    const res = driveMediaResponse(new Response('abc', { status: 200 }), true);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('');
  });
});

describe('driveErrorStatus', () => {
  it('maps Drive error codes', () => {
    expect(driveErrorStatus({ code: 'auth_failed' })).toBe(401);
    expect(driveErrorStatus({ code: 'not_connected' })).toBe(401);
    expect(driveErrorStatus({ code: 'offline' })).toBe(503);
    expect(driveErrorStatus({ code: 'not_found' })).toBe(404);
    expect(driveErrorStatus(new Error('boom'))).toBe(502);
  });
});

describe('serveDriveMedia', () => {
  it('forwards the Range header and maps failures', async () => {
    const seen: (string | null)[] = [];
    const fetcher = (_id: string, range: string | null): Promise<Response> => {
      seen.push(range);
      return Promise.resolve(new Response('x', { status: 206 }));
    };
    const ok = await serveDriveMedia(fetcher, 'f', {
      method: 'GET',
      headers: headers('bytes=5-'),
    });
    expect(ok.status).toBe(206);
    expect(seen).toEqual(['bytes=5-']);

    const offline = await serveDriveMedia(
      () => Promise.reject(Object.assign(new Error('x'), { code: 'offline' })),
      'f',
      { method: 'GET', headers: headers(null) },
    );
    expect(offline.status).toBe(503);
    expect(
      (await serveDriveMedia(fetcher, undefined, { method: 'GET', headers: headers(null) })).status,
    ).toBe(404);
    expect(
      (await serveDriveMedia(null, 'f', { method: 'GET', headers: headers(null) })).status,
    ).toBe(401);
  });
});

describe('drive media path', () => {
  it('round-trips', () => {
    const url = driveMediaUrl('ABC', 'src1');
    expect(url).toBe('ofa-media://abc/drive/src1');
    expect(parseDriveMediaPath('drive/src1')).toBe('src1');
    expect(parseDriveMediaPath('drive/a/b')).toBeNull();
    expect(parseDriveMediaPath('external/x')).toBeNull();
  });
});
