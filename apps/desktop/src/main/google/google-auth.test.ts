// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it, vi } from 'vitest';
import { googleEndpoints } from './google-config';
import { createGoogleAuth } from './google-auth';
import type { OAuthClientLike } from './oauth-flow';
import type { StoredGoogleAuth, TokenStore } from './token-store';

const ID = 'abcdefghij1234567890';
const bundled = { clientId: 'b.apps.googleusercontent.com', clientSecret: 'bs' };
const endpoints = googleEndpoints({ isPackaged: true });

function memoryStore(
  initial: StoredGoogleAuth = { refreshToken: null, customClient: null },
  persistent = true,
) {
  let value = initial;
  const saves: StoredGoogleAuth[] = [];
  const store: TokenStore = {
    isPersistent: () => persistent,
    load: () => Promise.resolve(value),
    save: (v) => {
      value = v;
      saves.push(v);
      return Promise.resolve({ persisted: persistent });
    },
    clear: () => {
      value = { refreshToken: null, customClient: null };
      return Promise.resolve();
    },
  };
  return { store, saves, get: () => value };
}

function setup(options: {
  stored?: StoredGoogleAuth;
  bundled?: typeof bundled | null;
  oauth?: Partial<OAuthClientLike>;
  fetch?: (url: string, init?: RequestInit) => Promise<Response>;
  persistent?: boolean;
  now?: () => number;
}) {
  const mem = memoryStore(options.stored, options.persistent);
  const oauth: OAuthClientLike = {
    generateCodeVerifierAsync: () => Promise.resolve({ codeVerifier: 'v', codeChallenge: 'c' }),
    exchangeCode: () =>
      Promise.resolve({ accessToken: 'at1', expiresAt: 10_000_000, refreshToken: 'rt1' }),
    refresh: () =>
      Promise.resolve({ accessToken: 'at2', expiresAt: 20_000_000, refreshToken: 'rt1' }),
    ...options.oauth,
  };
  const fetchFn = vi.fn(options.fetch ?? (() => Promise.resolve(new Response('{}'))));
  const opened: string[] = [];
  const auth = createGoogleAuth({
    tokenStore: mem.store,
    endpoints,
    bundledClient: options.bundled === undefined ? bundled : options.bundled,
    openUrl: async (url) => {
      opened.push(url);
      const u = new URL(url);
      await fetch(
        `${u.searchParams.get('redirect_uri')}?state=${u.searchParams.get('state')}&code=CODE&picked_file_ids=${ID}`,
      );
    },
    createClient: () => oauth,
    fetch: fetchFn as unknown as typeof fetch,
    now: options.now ?? (() => 1_000_000),
  });
  return { auth, mem, fetchFn, opened };
}

describe('google auth', () => {
  it('reports not configured without any client and refuses to pick', async () => {
    const { auth } = setup({ bundled: null });
    expect(await auth.status()).toEqual({
      configured: false,
      connected: false,
      account: null,
      customClient: false,
      persistent: true,
    });
    expect(await auth.pick()).toEqual({ ok: false, error: 'not_configured' });
    await expect(auth.getAccessToken()).rejects.toMatchObject({ code: 'not_configured' });
  });

  it('pick stores the refresh token and caches the access token in memory', async () => {
    const { auth, mem, opened } = setup({});
    expect(await auth.pick()).toEqual({ ok: true, fileIds: [ID] });
    expect(opened).toHaveLength(1);
    expect(mem.get().refreshToken).toBe('rt1');
    expect(await auth.getAccessToken()).toBe('at1');
  });

  it('refreshes an expired access token once for concurrent callers', async () => {
    let clock = 1_000_000;
    const refresh = vi.fn(() =>
      Promise.resolve({ accessToken: 'fresh', expiresAt: 99_000_000, refreshToken: 'rt1' }),
    );
    const { auth } = setup({
      stored: { refreshToken: 'rt1', customClient: null },
      oauth: { refresh },
      now: () => clock,
    });
    const [a, b] = await Promise.all([auth.getAccessToken(), auth.getAccessToken()]);
    expect([a, b]).toEqual(['fresh', 'fresh']);
    expect(refresh).toHaveBeenCalledTimes(1);
    clock = 98_950_000; // inside the 60 s skew
    await auth.getAccessToken();
    expect(refresh).toHaveBeenCalledTimes(2);
    auth.invalidateAccessToken();
    await auth.getAccessToken();
    expect(refresh).toHaveBeenCalledTimes(3);
  });

  it('invalid_grant clears the stored token and asks to sign in again', async () => {
    const { auth, mem } = setup({
      stored: { refreshToken: 'dead', customClient: null },
      oauth: {
        refresh: () =>
          Promise.reject(
            Object.assign(new Error('invalid_grant'), {
              response: { status: 400, data: { error: 'invalid_grant' } },
            }),
          ),
      },
    });
    await expect(auth.getAccessToken()).rejects.toMatchObject({ code: 'auth_failed' });
    expect(mem.get().refreshToken).toBeNull();
    await expect(auth.getAccessToken()).rejects.toMatchObject({ code: 'not_connected' });
    expect((await auth.status()).connected).toBe(false);
  });

  it('network errors during refresh surface as offline and keep the token', async () => {
    const { auth, mem } = setup({
      stored: { refreshToken: 'rt', customClient: null },
      oauth: { refresh: () => Promise.reject(new TypeError('fetch failed')) },
    });
    await expect(auth.getAccessToken()).rejects.toMatchObject({ code: 'offline' });
    expect(mem.get().refreshToken).toBe('rt');
  });

  it('status shows the account from Drive about', async () => {
    const { auth } = setup({
      stored: { refreshToken: 'rt', customClient: null },
      fetch: () =>
        Promise.resolve(
          new Response(JSON.stringify({ user: { displayName: 'D', emailAddress: 'd@x.example' } })),
        ),
    });
    expect(await auth.status()).toMatchObject({
      connected: true,
      account: 'd@x.example',
      customClient: false,
    });
  });

  it('status stays connected when about fails offline', async () => {
    const { auth } = setup({
      stored: { refreshToken: 'rt', customClient: null },
      fetch: () => Promise.reject(new TypeError('fetch failed')),
    });
    expect(await auth.status()).toMatchObject({ connected: true, account: null });
  });

  it('keeps the session in memory when encryption is unavailable', async () => {
    const { auth } = setup({ persistent: false });
    await auth.pick();
    const status = await auth.status();
    expect(status).toMatchObject({ connected: true, persistent: false });
    expect(await auth.getAccessToken()).toBe('at1');
  });

  it('signOut revokes best effort, forgets tokens and keeps a custom client', async () => {
    const custom = { clientId: 'c.apps.googleusercontent.com', clientSecret: 'cs' };
    const { auth, mem, fetchFn } = setup({
      stored: { refreshToken: 'rt', customClient: custom },
      fetch: () => Promise.reject(new TypeError('offline')),
    });
    await auth.signOut();
    expect(fetchFn).toHaveBeenCalledWith(
      endpoints.revokeUrl,
      expect.objectContaining({ method: 'POST' }),
    );
    expect(mem.get()).toEqual({ refreshToken: null, customClient: custom });
    expect(await auth.status()).toMatchObject({ connected: false, customClient: true });
  });

  it('setClient signs out and switches the client; null returns to the bundled one', async () => {
    const custom = { clientId: 'c.apps.googleusercontent.com', clientSecret: 'cs' };
    const { auth, mem } = setup({ stored: { refreshToken: 'rt', customClient: null } });
    await auth.setClient(custom);
    expect(mem.get()).toEqual({ refreshToken: null, customClient: custom });
    expect(await auth.status()).toMatchObject({
      configured: true,
      customClient: true,
      connected: false,
    });
    await auth.setClient(null);
    expect(await auth.status()).toMatchObject({ customClient: false });
  });

  it('shares one in-flight pick and cancelPick aborts it', async () => {
    const { auth } = setup({});
    // Replace the browser by one that never answers.
    const hanging = createGoogleAuth({
      tokenStore: memoryStore().store,
      endpoints,
      bundledClient: bundled,
      openUrl: () => Promise.resolve(),
      createClient: () => ({
        generateCodeVerifierAsync: () => Promise.resolve({ codeVerifier: 'v', codeChallenge: 'c' }),
        exchangeCode: () => Promise.reject(new Error('unused')),
        refresh: () => Promise.reject(new Error('unused')),
      }),
    });
    const first = hanging.pick();
    const second = hanging.pick();
    expect(second).toBe(first);
    await new Promise((r) => setTimeout(r, 20));
    hanging.cancelPick();
    expect(await first).toEqual({ ok: false, error: 'cancelled' });
    expect(auth).toBeDefined();
  });

  it('sign-out during the code exchange does not sign in again', async () => {
    let finishExchange: () => void = () => undefined;
    let markStarted: () => void = () => undefined;
    const exchangeStarted = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const { auth, mem } = setup({
      oauth: {
        exchangeCode: () =>
          new Promise((resolve) => {
            markStarted();
            finishExchange = () => {
              resolve({ accessToken: 'at1', expiresAt: 10_000_000, refreshToken: 'rt1' });
            };
          }),
      },
    });
    const pending = auth.pick();
    await exchangeStarted;
    await auth.signOut();
    finishExchange();
    expect(await pending).toEqual({ ok: false, error: 'cancelled' });
    expect(mem.get().refreshToken).toBeNull();
    expect((await auth.status()).connected).toBe(false);
  });
});
