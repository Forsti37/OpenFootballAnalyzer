// SPDX-License-Identifier: GPL-3.0-only
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { googleEndpoints } from './google-config';
import { buildPickerAuthUrl, createOAuthClient, mapOAuthError, runPickFlow } from './oauth-flow';
import type { OAuthClientLike } from './oauth-flow';

const ID = 'abcdefghij1234567890';
const client = { clientId: 'c.apps.googleusercontent.com', clientSecret: 'secret' };
const endpoints = googleEndpoints({ isPackaged: true });

/** The "browser": follows the redirect the Picker would produce. */
function browser(extra: string, mutate?: (q: URLSearchParams) => void) {
  const seen: URL[] = [];
  const open = async (raw: string): Promise<void> => {
    const url = new URL(raw);
    seen.push(url);
    const q = new URLSearchParams({ state: url.searchParams.get('state') ?? '' });
    for (const [k, v] of new URLSearchParams(extra)) q.set(k, v);
    mutate?.(q);
    await fetch(`${url.searchParams.get('redirect_uri')}?${q.toString()}`);
  };
  return { open, seen };
}

const fakeOAuth = (over: Partial<OAuthClientLike> = {}): OAuthClientLike => ({
  generateCodeVerifierAsync: () => Promise.resolve({ codeVerifier: 'v', codeChallenge: 'ch' }),
  exchangeCode: () => Promise.resolve({ accessToken: 'at', expiresAt: 1000, refreshToken: 'rt' }),
  refresh: () => Promise.reject(new Error('unused')),
  ...over,
});

describe('buildPickerAuthUrl', () => {
  it('carries every Picker parameter', () => {
    const url = new URL(
      buildPickerAuthUrl({
        authUrl: endpoints.authUrl,
        scope: endpoints.scope,
        clientId: client.clientId,
        redirectUri: 'http://127.0.0.1:1234/oauth2/callback',
        state: 'st',
        codeChallenge: 'chal',
      }),
    );
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    const p = Object.fromEntries(url.searchParams);
    expect(p).toEqual({
      client_id: client.clientId,
      redirect_uri: 'http://127.0.0.1:1234/oauth2/callback',
      response_type: 'code',
      scope: 'https://www.googleapis.com/auth/drive.file',
      state: 'st',
      code_challenge: 'chal',
      code_challenge_method: 'S256',
      access_type: 'offline',
      prompt: 'consent',
      trigger_onepick: 'true',
      allow_multiple: 'true',
      mimetypes: 'video/mp4,video/quicktime,video/x-matroska,video/webm,video/x-msvideo',
    });
  });
});

describe('runPickFlow', () => {
  it('opens the URL, validates the callback and exchanges the code with PKCE', async () => {
    const b = browser(`code=THECODE&picked_file_ids=${ID}`);
    let exchanged: unknown;
    const result = await runPickFlow(
      {
        client,
        endpoints,
        openUrl: b.open,
        createClient: () =>
          fakeOAuth({
            exchangeCode: (input) => {
              exchanged = input;
              return Promise.resolve({ accessToken: 'at', expiresAt: 5, refreshToken: 'rt' });
            },
          }),
      },
      new AbortController().signal,
    );
    expect(result).toEqual({
      ok: true,
      fileIds: [ID],
      tokens: { accessToken: 'at', expiresAt: 5, refreshToken: 'rt' },
    });
    expect(exchanged).toMatchObject({ code: 'THECODE', codeVerifier: 'v' });
    expect((exchanged as { redirectUri: string }).redirectUri).toBe(
      b.seen[0]?.searchParams.get('redirect_uri'),
    );
    expect(b.seen[0]?.searchParams.get('code_challenge')).toBe('ch');
  });

  it('maps a denied Picker to cancelled and an unopenable browser to failed', async () => {
    const denied = browser('error=access_denied');
    expect(
      await runPickFlow(
        { client, endpoints, openUrl: denied.open, createClient: () => fakeOAuth() },
        new AbortController().signal,
      ),
    ).toEqual({ ok: false, error: 'cancelled' });
    expect(
      await runPickFlow(
        {
          client,
          endpoints,
          openUrl: () => Promise.reject(new Error('no browser')),
          createClient: () => fakeOAuth(),
        },
        new AbortController().signal,
      ),
    ).toEqual({ ok: false, error: 'failed' });
  });

  it('times out when nobody answers and cancels on abort', async () => {
    expect(
      await runPickFlow(
        {
          client,
          endpoints,
          openUrl: () => Promise.resolve(),
          createClient: () => fakeOAuth(),
          timeoutMs: 20,
        },
        new AbortController().signal,
      ),
    ).toEqual({ ok: false, error: 'timeout' });
    const controller = new AbortController();
    const pending = runPickFlow(
      { client, endpoints, openUrl: () => Promise.resolve(), createClient: () => fakeOAuth() },
      controller.signal,
    );
    setTimeout(() => {
      controller.abort();
    }, 10);
    expect(await pending).toEqual({ ok: false, error: 'cancelled' });
  });

  it('maps exchange failures: invalid_grant, offline', async () => {
    const reject = (error: unknown): OAuthClientLike =>
      fakeOAuth({ exchangeCode: () => Promise.reject(error as Error) });
    const grant = await runPickFlow(
      {
        client,
        endpoints,
        openUrl: browser('code=C').open,
        createClient: () =>
          reject(
            Object.assign(new Error('invalid_grant'), {
              response: { status: 400, data: { error: 'invalid_grant' } },
            }),
          ),
      },
      new AbortController().signal,
    );
    expect(grant).toEqual({ ok: false, error: 'auth_failed' });
    const offline = await runPickFlow(
      {
        client,
        endpoints,
        openUrl: browser('code=C').open,
        createClient: () => reject(new Error('getaddrinfo ENOTFOUND')),
      },
      new AbortController().signal,
    );
    expect(offline).toEqual({ ok: false, error: 'offline' });
  });
});

describe('mapOAuthError', () => {
  it('distinguishes network, rejected and server errors', () => {
    expect(mapOAuthError(new TypeError('fetch failed')).code).toBe('offline');
    expect(
      mapOAuthError({ response: { status: 400, data: { error: 'invalid_grant' } } }).code,
    ).toBe('auth_failed');
    expect(mapOAuthError({ response: { status: 503 } }).code).toBe('failed');
  });
});

describe('createOAuthClient against a local token endpoint', () => {
  let server: Server | undefined;
  afterEach(() => {
    server?.close();
    server?.closeAllConnections();
  });

  it('exchanges and refreshes through the configured token URL', async () => {
    const bodies: string[] = [];
    const local = createServer((req, res) => {
      let body = '';
      req.on('data', (c: Buffer) => (body += c.toString()));
      req.on('end', () => {
        bodies.push(`${req.url ?? ''} ${body}`);
        const refresh = body.includes('grant_type=refresh_token');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            access_token: refresh ? 'at2' : 'at1',
            expires_in: 3600,
            ...(refresh ? {} : { refresh_token: 'rt1' }),
            token_type: 'Bearer',
          }),
        );
      });
    });
    server = local;
    await new Promise<void>((resolve) => local.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(local.address() as AddressInfo).port}`;
    const fake = googleEndpoints({ isPackaged: false, e2eBase: base });
    const oauth = createOAuthClient(client, fake);

    const first = await oauth.exchangeCode({
      code: 'C',
      codeVerifier: 'V',
      redirectUri: 'http://127.0.0.1:1/oauth2/callback',
    });
    expect(first).toMatchObject({ accessToken: 'at1', refreshToken: 'rt1' });
    expect(first.expiresAt).toBeGreaterThan(Date.now());
    expect(bodies[0]).toContain('/token');
    expect(bodies[0]).toContain('code_verifier=V');
    expect(bodies[0]).toContain('code=C');

    const second = await oauth.refresh('rt1');
    expect(second).toMatchObject({ accessToken: 'at2', refreshToken: 'rt1' });
  });

  it('reports a refused connection as offline', async () => {
    const fake = googleEndpoints({ isPackaged: false, e2eBase: 'http://127.0.0.1:1' });
    const oauth = createOAuthClient(client, fake);
    const error = await oauth.refresh('rt').catch((e: unknown) => mapOAuthError(e));
    expect(error).toMatchObject({ code: 'offline' });
  });
});
