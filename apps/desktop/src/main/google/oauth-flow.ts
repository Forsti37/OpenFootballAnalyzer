// SPDX-License-Identifier: GPL-3.0-only
// One interactive Picker sign-in: loopback server + browser + code exchange (PKCE S256).
import { randomBytes } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { DriveError } from './drive-error';
import type { DriveErrorCode } from './drive-error';
import type { GoogleClient, GoogleEndpoints } from './google-config';
import { startLoopbackServer } from './loopback-server';

export const PICKER_MIME_TYPES = [
  'video/mp4',
  'video/quicktime',
  'video/x-matroska',
  'video/webm',
  'video/x-msvideo',
] as const;

export interface TokenSet {
  accessToken: string;
  /** Epoch ms; null when the server did not say. */
  expiresAt: number | null;
  refreshToken: string | null;
}

/** The slice of google-auth-library's OAuth2Client we use (fakeable in tests). */
export interface OAuthClientLike {
  generateCodeVerifierAsync(): Promise<{ codeVerifier?: string; codeChallenge?: string }>;
  exchangeCode(input: {
    code: string;
    codeVerifier: string;
    redirectUri: string;
  }): Promise<TokenSet>;
  refresh(refreshToken: string): Promise<TokenSet>;
}

export type OAuthClientFactory = (
  client: GoogleClient,
  endpoints: GoogleEndpoints,
) => OAuthClientLike;

function toTokenSet(tokens: {
  access_token?: string | null;
  refresh_token?: string | null;
  expiry_date?: number | null;
}): TokenSet {
  if (!tokens.access_token) throw new DriveError('auth_failed', 'No access token in response');
  return {
    accessToken: tokens.access_token,
    expiresAt: tokens.expiry_date ?? null,
    refreshToken: tokens.refresh_token ?? null,
  };
}

/** Real client; token endpoint comes from `endpoints` so the e2e fake Google server works. */
export const createOAuthClient: OAuthClientFactory = (client, endpoints) => {
  const oauth = new OAuth2Client({
    clientId: client.clientId,
    clientSecret: client.clientSecret,
    endpoints: {
      oauth2AuthBaseUrl: endpoints.authUrl,
      oauth2TokenUrl: endpoints.tokenUrl,
      oauth2RevokeUrl: endpoints.revokeUrl,
    },
  });
  return {
    generateCodeVerifierAsync: () => oauth.generateCodeVerifierAsync(),
    async exchangeCode({ code, codeVerifier, redirectUri }) {
      const { tokens } = await oauth.getToken({ code, codeVerifier, redirect_uri: redirectUri });
      return toTokenSet(tokens);
    },
    async refresh(refreshToken) {
      oauth.setCredentials({ refresh_token: refreshToken });
      const { credentials } = await oauth.refreshAccessToken();
      return toTokenSet({
        ...credentials,
        refresh_token: credentials.refresh_token ?? refreshToken,
      });
    },
  };
};

/** Maps a library/network failure to the contract's error codes. */
export function mapOAuthError(error: unknown): DriveError {
  if (error instanceof DriveError) return error;
  const e = error as {
    response?: { status?: number; data?: { error?: unknown } };
    status?: number | string;
    code?: string | number;
  };
  const status = e.response?.status ?? (typeof e.status === 'number' ? e.status : undefined);
  if (status === undefined) {
    // No HTTP answer at all: DNS, refused, reset, TLS, timeout.
    return new DriveError('offline', 'Network error', { cause: error });
  }
  const oauthError = e.response?.data?.error;
  if (oauthError === 'invalid_grant' || status === 400 || status === 401) {
    return new DriveError('auth_failed', 'Token request rejected', { cause: error });
  }
  return new DriveError('failed', `Token endpoint answered ${status}`, { cause: error });
}

export interface PickerUrlInput {
  authUrl: string;
  scope: string;
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}

export function buildPickerAuthUrl(input: PickerUrlInput): string {
  const url = new URL(input.authUrl);
  const params = url.searchParams;
  params.set('client_id', input.clientId);
  params.set('redirect_uri', input.redirectUri);
  params.set('response_type', 'code');
  params.set('scope', input.scope);
  params.set('state', input.state);
  params.set('code_challenge', input.codeChallenge);
  params.set('code_challenge_method', 'S256');
  params.set('access_type', 'offline');
  params.set('prompt', 'consent');
  params.set('trigger_onepick', 'true');
  params.set('allow_multiple', 'true');
  params.set('mimetypes', PICKER_MIME_TYPES.join(','));
  return url.toString();
}

export type PickFlowResult =
  { ok: true; fileIds: string[]; tokens: TokenSet } | { ok: false; error: DriveErrorCode };

export interface PickFlowDeps {
  client: GoogleClient;
  endpoints: GoogleEndpoints;
  /** Opens the consent/Picker URL (system browser; a plain fetch in e2e). */
  openUrl: (url: string) => Promise<void>;
  createClient?: OAuthClientFactory;
  timeoutMs?: number;
}

export async function runPickFlow(
  deps: PickFlowDeps,
  signal: AbortSignal,
): Promise<PickFlowResult> {
  const oauth = (deps.createClient ?? createOAuthClient)(deps.client, deps.endpoints);
  let verifier: { codeVerifier?: string; codeChallenge?: string };
  try {
    verifier = await oauth.generateCodeVerifierAsync();
  } catch {
    return { ok: false, error: 'failed' };
  }
  if (!verifier.codeVerifier || !verifier.codeChallenge) return { ok: false, error: 'failed' };

  const state = randomBytes(24).toString('base64url');
  const server = await startLoopbackServer({
    state,
    signal,
    ...(deps.timeoutMs !== undefined ? { timeoutMs: deps.timeoutMs } : {}),
  }).catch(() => null);
  if (!server) return { ok: false, error: 'failed' };

  const url = buildPickerAuthUrl({
    authUrl: deps.endpoints.authUrl,
    scope: deps.endpoints.scope,
    clientId: deps.client.clientId,
    redirectUri: server.redirectUri,
    state,
    codeChallenge: verifier.codeChallenge,
  });
  // The opener may resolve late (e2e fetch resolves after the callback); never block on it, but
  // a failure to open the browser ends the flow.
  const open = { failed: false };
  void deps.openUrl(url).catch(() => {
    open.failed = true;
    server.close();
  });

  const callback = await server.result;
  server.close();
  if (open.failed) return { ok: false, error: 'failed' };
  if (!callback.ok) return { ok: false, error: callback.error };
  try {
    const tokens = await oauth.exchangeCode({
      code: callback.code,
      codeVerifier: verifier.codeVerifier,
      redirectUri: server.redirectUri,
    });
    return { ok: true, fileIds: callback.pickedFileIds, tokens };
  } catch (error) {
    return { ok: false, error: mapOAuthError(error).code };
  }
}
