// SPDX-License-Identifier: GPL-3.0-only
// Session + token management for the single connected Google account (SRC-3).
import { createDriveClient } from './drive-client';
import { DriveError } from './drive-error';
import type { DriveErrorCode } from './drive-error';
import { resolveClient } from './google-config';
import type { GoogleClient, GoogleEndpoints } from './google-config';
import { createOAuthClient, mapOAuthError, runPickFlow } from './oauth-flow';
import type { OAuthClientFactory, TokenSet } from './oauth-flow';
import type { TokenStore } from './token-store';

export interface GoogleAuthStatus {
  configured: boolean;
  connected: boolean;
  /** E-mail (fallback: display name) of the connected account. */
  account: string | null;
  customClient: boolean;
  /** False when secrets cannot be encrypted: the sign-in lasts for this session only. */
  persistent: boolean;
}

export type PickOutcome = { ok: true; fileIds: string[] } | { ok: false; error: DriveErrorCode };

export interface GoogleAuth {
  status(): Promise<GoogleAuthStatus>;
  /** Opens the Picker in the browser, waits for the loopback callback, stores tokens. */
  pick(): Promise<PickOutcome>;
  cancelPick(): void;
  getAccessToken(): Promise<string>;
  /** Forget the cached access token (after a 401) so the next call refreshes. */
  invalidateAccessToken(): void;
  signOut(): Promise<void>;
  setClient(client: GoogleClient | null): Promise<void>;
}

export interface GoogleAuthDeps {
  tokenStore: TokenStore;
  endpoints: GoogleEndpoints;
  /** Client bundled with the build (MAIN_VITE_GOOGLE_*), null if none. */
  bundledClient: GoogleClient | null;
  /** shell.openExternal, or a fetch of the URL in e2e mode. */
  openUrl: (url: string) => Promise<void>;
  createClient?: OAuthClientFactory;
  fetch?: typeof fetch;
  now?: () => number;
  pickTimeoutMs?: number;
}

/** Refresh a minute early so a request never carries a token that expires mid-flight. */
const EXPIRY_SKEW_MS = 60_000;
/** Google does not always send expiry; treat the token as short-lived then. */
const DEFAULT_LIFETIME_MS = 55 * 60_000;
const REVOKE_TIMEOUT_MS = 5000;

export function createGoogleAuth(deps: GoogleAuthDeps): GoogleAuth {
  const now = deps.now ?? Date.now;
  const doFetch = deps.fetch ?? fetch;
  const createClient = deps.createClient ?? createOAuthClient;

  let loaded: Promise<void> | null = null;
  let refreshToken: string | null = null;
  let customClient: GoogleClient | null = null;
  let access: { token: string; expiresAt: number } | null = null;
  let account: string | null = null;
  let refreshing: Promise<string> | null = null;
  let picking: { promise: Promise<PickOutcome>; abort: AbortController } | null = null;

  function load(): Promise<void> {
    loaded ??= deps.tokenStore.load().then((stored) => {
      refreshToken = stored.refreshToken;
      customClient = stored.customClient;
    });
    return loaded;
  }

  const persist = (): Promise<{ persisted: boolean }> =>
    deps.tokenStore.save({ refreshToken, customClient });

  function applyTokens(tokens: TokenSet): void {
    access = {
      token: tokens.accessToken,
      expiresAt: tokens.expiresAt ?? now() + DEFAULT_LIFETIME_MS,
    };
    if (tokens.refreshToken) refreshToken = tokens.refreshToken;
  }

  async function forgetSession(): Promise<void> {
    access = null;
    account = null;
    refreshToken = null;
    await persist();
  }

  async function currentClient(): Promise<ReturnType<typeof resolveClient>> {
    await load();
    return resolveClient(customClient, deps.bundledClient);
  }

  async function refreshAccessToken(): Promise<string> {
    const resolved = await currentClient();
    if (!resolved) throw new DriveError('not_configured');
    if (!refreshToken) throw new DriveError('not_connected');
    try {
      const tokens = await createClient(resolved.client, deps.endpoints).refresh(refreshToken);
      applyTokens(tokens);
      return tokens.accessToken;
    } catch (error) {
      const mapped = mapOAuthError(error);
      // Revoked or expired refresh token: the stored sign-in is useless, ask the user again.
      if (mapped.code === 'auth_failed') await forgetSession();
      throw mapped;
    }
  }

  async function getAccessToken(): Promise<string> {
    await load();
    if (access && access.expiresAt - EXPIRY_SKEW_MS > now()) return access.token;
    refreshing ??= refreshAccessToken().finally(() => {
      refreshing = null;
    });
    return refreshing;
  }

  async function lookupAccount(): Promise<string | null> {
    if (account) return account;
    try {
      const drive = createDriveClient({
        getAccessToken,
        invalidateAccessToken: () => {
          access = null;
        },
        driveBase: deps.endpoints.driveBase,
        fetch: doFetch,
      });
      const about = await drive.about();
      account = about ? about.email || about.displayName || null : null;
    } catch {
      // Offline or revoked: status still reports "connected"; the account shows up later.
    }
    return account;
  }

  async function revoke(token: string): Promise<void> {
    try {
      await doFetch(deps.endpoints.revokeUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token }),
        signal: AbortSignal.timeout(REVOKE_TIMEOUT_MS),
      });
    } catch {
      // Best effort: the local sign-out must work offline.
    }
  }

  async function signOut(): Promise<void> {
    await load();
    picking?.abort.abort();
    const token = refreshToken ?? access?.token;
    if (token) await revoke(token);
    await forgetSession();
  }

  async function doPick(signal: AbortSignal): Promise<PickOutcome> {
    const resolved = await currentClient();
    if (!resolved) return { ok: false, error: 'not_configured' };
    const result = await runPickFlow(
      {
        client: resolved.client,
        endpoints: deps.endpoints,
        openUrl: deps.openUrl,
        ...(deps.createClient ? { createClient: deps.createClient } : {}),
        ...(deps.pickTimeoutMs !== undefined ? { timeoutMs: deps.pickTimeoutMs } : {}),
      },
      signal,
    );
    if (!result.ok) return result;
    // Sign-out or a client change while the code was being exchanged must not sign in again.
    if (signal.aborted) return { ok: false, error: 'cancelled' };
    applyTokens(result.tokens);
    account = null;
    await persist();
    return { ok: true, fileIds: result.fileIds };
  }

  return {
    async status() {
      const resolved = await currentClient();
      const connected = refreshToken !== null || access !== null;
      return {
        configured: resolved !== null,
        connected,
        account: connected && resolved ? await lookupAccount() : null,
        customClient: resolved?.custom ?? false,
        persistent: deps.tokenStore.isPersistent(),
      };
    },

    pick() {
      if (picking) return picking.promise;
      const abort = new AbortController();
      const promise = doPick(abort.signal).finally(() => {
        picking = null;
      });
      picking = { promise, abort };
      return promise;
    },

    cancelPick() {
      picking?.abort.abort();
    },

    getAccessToken,

    invalidateAccessToken() {
      access = null;
    },

    signOut,

    async setClient(client) {
      await signOut();
      customClient = client;
      await persist();
    },
  };
}
