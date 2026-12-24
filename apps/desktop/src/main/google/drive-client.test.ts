// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it, vi } from 'vitest';
import { createDriveClient } from './drive-client';
import { DriveError } from './drive-error';

const ID = 'abcdefghij1234567890';
const BASE = 'https://drive.test/drive/v3';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function setup(responses: (Response | Error)[]) {
  const calls: { url: string; init: RequestInit }[] = [];
  const queue = [...responses];
  const fetchFn = vi.fn((url: string, init?: RequestInit) => {
    calls.push({ url: url, init: init ?? {} });
    const next = queue.shift();
    if (!next) throw new Error('no response queued');
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
  });
  let n = 0;
  const invalidate = vi.fn();
  const client = createDriveClient({
    getAccessToken: () => Promise.resolve(`tok${++n}`),
    invalidateAccessToken: invalidate,
    driveBase: `${BASE}/`,
    fetch: fetchFn as typeof fetch,
  });
  return { client, calls, invalidate };
}

const auth = (call: { init: RequestInit } | undefined): string =>
  (call?.init.headers as Record<string, string> | undefined)?.Authorization ?? '';

describe('drive client', () => {
  it('getFile asks for id,name,mimeType,size and converts the size', async () => {
    const { client, calls } = setup([
      json({ id: ID, name: 'a.mp4', mimeType: 'video/mp4', size: '1234' }),
    ]);
    expect(await client.getFile(ID)).toEqual({
      id: ID,
      name: 'a.mp4',
      mimeType: 'video/mp4',
      size: 1234,
    });
    expect(calls[0]?.url).toBe(`${BASE}/files/${ID}?fields=id,name,mimeType,size`);
    expect(auth(calls[0])).toBe('Bearer tok1');
  });

  it('getFile tolerates a missing size and rejects malformed answers', async () => {
    const a = setup([json({ id: ID, name: 'n', mimeType: 'video/mp4' })]);
    expect((await a.client.getFile(ID)).size).toBeNull();
    const b = setup([json({ nope: true })]);
    await expect(b.client.getFile(ID)).rejects.toMatchObject({ code: 'failed' });
  });

  it('rejects invalid ids before any request', async () => {
    const { client, calls } = setup([]);
    await expect(client.getFile('../etc')).rejects.toMatchObject({ code: 'not_found' });
    await expect(client.fetchMedia('x', null)).rejects.toBeInstanceOf(DriveError);
    await expect(client.mediaRequest('a/b')).rejects.toMatchObject({ code: 'not_found' });
    expect(calls).toHaveLength(0);
  });

  it('retries once after a 401 with a fresh token, then reports auth_failed', async () => {
    const ok = setup([
      new Response('', { status: 401 }),
      json({ id: ID, name: 'n', mimeType: 'video/mp4' }),
    ]);
    await ok.client.getFile(ID);
    expect(ok.invalidate).toHaveBeenCalledTimes(1);
    expect(auth(ok.calls[1])).toBe('Bearer tok2');

    const bad = setup([new Response('', { status: 401 }), new Response('', { status: 401 })]);
    await expect(bad.client.getFile(ID)).rejects.toMatchObject({ code: 'auth_failed' });
    expect(bad.calls).toHaveLength(2);
  });

  it('maps 404, other statuses and network errors', async () => {
    await expect(
      setup([new Response('', { status: 404 })]).client.getFile(ID),
    ).rejects.toMatchObject({ code: 'not_found' });
    await expect(
      setup([new Response('', { status: 500 })]).client.getFile(ID),
    ).rejects.toMatchObject({ code: 'failed' });
    await expect(setup([new TypeError('fetch failed')]).client.getFile(ID)).rejects.toMatchObject({
      code: 'offline',
    });
  });

  it('fetchMedia sends Range and passes 206/416 through', async () => {
    const partial = new Response('abc', {
      status: 206,
      headers: { 'Content-Range': 'bytes 0-2/10' },
    });
    const a = setup([partial]);
    const res = await a.client.fetchMedia(ID, 'bytes=0-2');
    expect(res.status).toBe(206);
    expect((a.calls[0]?.init.headers as Record<string, string>).Range).toBe('bytes=0-2');
    expect(a.calls[0]?.url).toBe(`${BASE}/files/${ID}?alt=media`);

    const b = setup([new Response('', { status: 416 })]);
    expect((await b.client.fetchMedia(ID, 'bytes=99-')).status).toBe(416);

    const c = setup([new Response('abc')]);
    await c.client.fetchMedia(ID, null);
    expect((c.calls[0]?.init.headers as Record<string, string>).Range).toBeUndefined();

    await expect(
      setup([new Response('', { status: 403 })]).client.fetchMedia(ID, null),
    ).rejects.toMatchObject({ code: 'failed' });
  });

  it('fetchMedia reports cancelled when the signal aborts', async () => {
    const controller = new AbortController();
    controller.abort();
    const { client } = setup([new DOMException('aborted', 'AbortError')]);
    await expect(client.fetchMedia(ID, null, controller.signal)).rejects.toMatchObject({
      code: 'cancelled',
    });
  });

  it('mediaRequest returns the absolute URL and bearer for ffprobe', async () => {
    const { client } = setup([]);
    expect(await client.mediaRequest(ID)).toEqual({
      url: `${BASE}/files/${ID}?alt=media`,
      authorization: 'Bearer tok1',
    });
  });

  it('about returns the user or null', async () => {
    const a = setup([json({ user: { displayName: 'Alex', emailAddress: 'd@example.com' } })]);
    expect(await a.client.about()).toEqual({ displayName: 'Alex', email: 'd@example.com' });
    expect(a.calls[0]?.url).toBe(`${BASE}/about?fields=user(displayName,emailAddress)`);
    expect(await setup([json({})]).client.about()).toBeNull();
  });
});
