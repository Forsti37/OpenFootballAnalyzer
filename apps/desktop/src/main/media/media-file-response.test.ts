// SPDX-License-Identifier: GPL-3.0-only
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { allowedMediaOrigin } from './media-cors';
import { isLiveHlsFile, mediaFileResponse } from './media-file-response';

let dir: string;
let file: string;
const content = Buffer.from(Array.from({ length: 256 }, (_, i) => i));

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'ofa-media-response-'));
  file = join(dir, 'clip.mp4');
  writeFileSync(file, content);
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

function request(range?: string, method = 'GET'): { method: string; headers: Headers } {
  const headers = new Headers();
  if (range !== undefined) headers.set('Range', range);
  return { method, headers };
}

async function bytes(response: Response): Promise<number[]> {
  return [...new Uint8Array(await response.arrayBuffer())];
}

describe('mediaFileResponse CORS', () => {
  const withOrigin = (origin: string): { method: string; headers: Headers } => ({
    method: 'GET',
    headers: new Headers({ Origin: origin }),
  });

  it('gives a web origin (YouTube embed) no access', async () => {
    const response = await mediaFileResponse(file, withOrigin('https://www.youtube-nocookie.com'));
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
    expect(response.headers.get('vary')).toBe('Origin');
  });

  it('echoes the opaque origin of the packaged file:// renderer for live HLS files', async () => {
    const recDir = join(dir, 'recordings', '01ABC');
    mkdirSync(recDir, { recursive: true });
    const live = join(recDir, 'index.m3u8');
    writeFileSync(live, '#EXTM3U\n');
    const response = await mediaFileResponse(live, withOrigin('null'));
    expect(response.headers.get('access-control-allow-origin')).toBe('null');
  });

  it('never makes an ordinary project video CORS-readable, not even for Origin null', async () => {
    const response = await mediaFileResponse(file, withOrigin('null'));
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('adds nothing without an Origin header', async () => {
    const response = await mediaFileResponse(file, request());
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
  });
});

describe('isLiveHlsFile', () => {
  it('only treats playlists/segments under recordings/<id>/ as CORS-readable', () => {
    expect(isLiveHlsFile('C:\\p\\recordings\\01ABC\\index.m3u8')).toBe(true);
    expect(isLiveHlsFile('/p/recordings/01ABC/seg_000001.ts')).toBe(true);
    expect(isLiveHlsFile('C:\\p\\media\\match.mp4')).toBe(false);
    expect(isLiveHlsFile('/p/media/clip.ts')).toBe(false);
    expect(isLiveHlsFile('/p/recordings/01ABC/notes.txt')).toBe(false);
  });
});

describe('allowedMediaOrigin', () => {
  it('allows only null and the dev origin', () => {
    expect(allowedMediaOrigin('http://localhost:5173', 'http://localhost:5173')).toBe(
      'http://localhost:5173',
    );
    expect(allowedMediaOrigin('http://localhost:5173', null)).toBeNull();
    expect(allowedMediaOrigin('https://evil.example', 'http://localhost:5173')).toBeNull();
  });
});

describe('mediaFileResponse', () => {
  it('serves the whole file with its length so Chromium can seek', async () => {
    const response = await mediaFileResponse(file, request());
    expect(response.status).toBe(200);
    expect(response.headers.get('content-length')).toBe('256');
    expect(response.headers.get('accept-ranges')).toBe('bytes');
    expect(response.headers.get('content-type')).toBe('video/mp4');
    expect(await bytes(response)).toEqual([...content]);
  });

  it('answers a byte range with 206, Content-Range and exactly those bytes', async () => {
    const response = await mediaFileResponse(file, request('bytes=100-109'));
    expect(response.status).toBe(206);
    expect(response.headers.get('content-range')).toBe('bytes 100-109/256');
    expect(response.headers.get('content-length')).toBe('10');
    expect(await bytes(response)).toEqual([100, 101, 102, 103, 104, 105, 106, 107, 108, 109]);
  });

  it('answers the open-ended first request of a media element with 206', async () => {
    const response = await mediaFileResponse(file, request('bytes=0-'));
    expect(response.status).toBe(206);
    expect(response.headers.get('content-range')).toBe('bytes 0-255/256');
    expect((await bytes(response)).length).toBe(256);
  });

  it('rejects a range past the end with 416', async () => {
    const response = await mediaFileResponse(file, request('bytes=256-'));
    expect(response.status).toBe(416);
    expect(response.headers.get('content-range')).toBe('bytes */256');
  });

  it('sends headers but no body for HEAD', async () => {
    const response = await mediaFileResponse(file, request('bytes=0-9', 'HEAD'));
    expect(response.status).toBe(206);
    expect(response.headers.get('content-length')).toBe('10');
    expect(response.body).toBeNull();
  });

  it('returns 404 for missing files and directories', async () => {
    expect((await mediaFileResponse(join(dir, 'missing.mp4'), request())).status).toBe(404);
    expect((await mediaFileResponse(dir, request())).status).toBe(404);
  });

  it('serves an empty file as an empty 200', async () => {
    const empty = join(dir, 'empty.mp4');
    writeFileSync(empty, '');
    const response = await mediaFileResponse(empty, request());
    expect(response.status).toBe(200);
    expect(response.headers.get('content-length')).toBe('0');
    expect(await bytes(response)).toEqual([]);
  });
  it('serves a growing HLS playlist uncached with its current length, and .ts segments', async () => {
    const playlist = join(dir, 'index.m3u8');
    writeFileSync(playlist, '#EXTM3U\n');
    const first = await mediaFileResponse(playlist, request());
    expect(first.headers.get('content-type')).toBe('application/vnd.apple.mpegurl');
    expect(first.headers.get('cache-control')).toBe('no-store');
    expect(first.headers.get('content-length')).toBe('8');
    await first.arrayBuffer();
    writeFileSync(playlist, '#EXTM3U\n#EXTINF:2,\nseg_000000.ts\n');
    const second = await mediaFileResponse(playlist, request());
    expect(second.headers.get('content-length')).toBe('33');
    expect(await second.text()).toContain('seg_000000.ts');

    const segment = join(dir, 'seg_000000.ts');
    writeFileSync(segment, content);
    const ts = await mediaFileResponse(segment, request());
    expect(ts.headers.get('content-type')).toBe('video/mp2t');
    expect(ts.headers.get('cache-control')).toBeNull();
    await ts.arrayBuffer();
  });
});
