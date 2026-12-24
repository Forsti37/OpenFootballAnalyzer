// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import {
  LOOPBACK_PATH,
  parsePickedFileIds,
  safeEqual,
  startLoopbackServer,
} from './loopback-server';

const ID_A = 'abcdefghij1234567890';
const ID_B = 'ZYXWVUTSRQ_-0987654321';

async function hit(base: string, query: string, init?: RequestInit): Promise<Response> {
  return fetch(`${base}${LOOPBACK_PATH}?${query}`, init);
}

describe('loopback server', () => {
  it('binds to 127.0.0.1 and returns code + picked ids for a matching state', async () => {
    const server = await startLoopbackServer({ state: 's1' });
    expect(server.redirectUri).toBe(`http://127.0.0.1:${server.port}/oauth2/callback`);
    const res = await hit(
      `http://127.0.0.1:${server.port}`,
      `state=s1&code=C0DE&picked_file_ids=${ID_A},${ID_B}`,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-security-policy')).toBe(
      "default-src 'none'; style-src 'unsafe-inline'",
    );
    const html = await res.text();
    expect(html).toContain('Fertig');
    expect(html).toContain('Done');
    expect(html).not.toContain('<script');
    expect(await server.result).toEqual({ ok: true, code: 'C0DE', pickedFileIds: [ID_A, ID_B] });
    await expect(fetch(`http://127.0.0.1:${server.port}${LOOPBACK_PATH}`)).rejects.toThrow();
  });

  it('maps access_denied to cancelled and other errors to auth_failed', async () => {
    const a = await startLoopbackServer({ state: 's' });
    await hit(`http://127.0.0.1:${a.port}`, 'state=s&error=access_denied');
    expect(await a.result).toEqual({ ok: false, error: 'cancelled' });
    const b = await startLoopbackServer({ state: 's' });
    await hit(`http://127.0.0.1:${b.port}`, 'state=s&error=server_error');
    expect(await b.result).toEqual({ ok: false, error: 'auth_failed' });
    const c = await startLoopbackServer({ state: 's' });
    await hit(`http://127.0.0.1:${c.port}`, 'state=s');
    expect(await c.result).toEqual({ ok: false, error: 'auth_failed' });
  });

  it('answers 400 to a wrong or missing state and keeps waiting', async () => {
    const server = await startLoopbackServer({ state: 'right' });
    const base = `http://127.0.0.1:${server.port}`;
    expect((await hit(base, 'state=wrong&code=X')).status).toBe(400);
    expect((await hit(base, 'code=X')).status).toBe(400);
    expect((await hit(base, 'state=right&code=OK')).status).toBe(200);
    expect(await server.result).toMatchObject({ ok: true, code: 'OK' });
  });

  it('rejects other paths and methods without settling', async () => {
    const server = await startLoopbackServer({ state: 's' });
    const base = `http://127.0.0.1:${server.port}`;
    expect((await fetch(`${base}/favicon.ico`)).status).toBe(404);
    expect((await fetch(`${base}/`)).status).toBe(404);
    expect((await hit(base, 'state=s&code=X', { method: 'POST' })).status).toBe(405);
    server.close();
    expect(await server.result).toEqual({ ok: false, error: 'cancelled' });
  });

  it('times out and can be aborted', async () => {
    const t = await startLoopbackServer({ state: 's', timeoutMs: 20 });
    expect(await t.result).toEqual({ ok: false, error: 'timeout' });

    const controller = new AbortController();
    const a = await startLoopbackServer({ state: 's', signal: controller.signal });
    controller.abort();
    expect(await a.result).toEqual({ ok: false, error: 'cancelled' });

    const pre = new AbortController();
    pre.abort();
    const p = await startLoopbackServer({ state: 's', signal: pre.signal });
    expect(await p.result).toEqual({ ok: false, error: 'cancelled' });
  });
});

describe('parsePickedFileIds', () => {
  it('drops invalid and duplicate ids and caps at 50', () => {
    expect(parsePickedFileIds(null)).toEqual([]);
    expect(parsePickedFileIds(`${ID_A},bad id,short,${ID_A},../../etc/passwd`)).toEqual([ID_A]);
    const many = Array.from({ length: 80 }, (_, i) => `file${String(i).padStart(10, '0')}`).join(
      ',',
    );
    expect(parsePickedFileIds(many)).toHaveLength(50);
  });
});

describe('safeEqual', () => {
  it('compares strings of any length', () => {
    expect(safeEqual('a', 'a')).toBe(true);
    expect(safeEqual('a', 'b')).toBe(false);
    expect(safeEqual('a', 'aa')).toBe(false);
  });
});
