// SPDX-License-Identifier: GPL-3.0-only
// Which OAuth client and which endpoints the Google layer uses. Pure: no Electron imports, the
// caller passes `isPackaged` and the environment so tests need no Electron.

export interface GoogleClient {
  clientId: string;
  clientSecret: string;
}

export interface ResolvedClient {
  client: GoogleClient;
  /** True for the user's own client from settings, false for the one bundled with the build. */
  custom: boolean;
}

/** Non-secret by Google's definition for desktop apps, but still injected at build time. */
export function bundledClientFromEnv(
  env: {
    MAIN_VITE_GOOGLE_CLIENT_ID?: string;
    MAIN_VITE_GOOGLE_CLIENT_SECRET?: string;
  } = import.meta.env,
): GoogleClient | null {
  const clientId = env.MAIN_VITE_GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.MAIN_VITE_GOOGLE_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/** Custom client wins over the bundled one; null = Drive is not configured. */
export function resolveClient(
  custom: GoogleClient | null,
  bundled: GoogleClient | null,
): ResolvedClient | null {
  if (custom) return { client: custom, custom: true };
  if (bundled) return { client: bundled, custom: false };
  return null;
}

export interface GoogleEndpoints {
  authUrl: string;
  tokenUrl: string;
  revokeUrl: string;
  /** Drive v3 base, no trailing slash. */
  driveBase: string;
  /** `drive.file` only: non-sensitive, covers the Picker and later uploads (REEL-4). */
  scope: string;
}

export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

const PRODUCTION_ENDPOINTS: GoogleEndpoints = {
  authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenUrl: 'https://oauth2.googleapis.com/token',
  revokeUrl: 'https://oauth2.googleapis.com/revoke',
  driveBase: 'https://www.googleapis.com/drive/v3',
  scope: DRIVE_FILE_SCOPE,
};

/**
 * `OFA_E2E_GOOGLE_BASE` points every endpoint at a fake Google server, in unpackaged builds only
 * (same rule as the other OFA_E2E_* hooks): a packaged app can never be redirected.
 */
export function googleEndpoints(options: {
  isPackaged: boolean;
  e2eBase?: string | undefined;
}): GoogleEndpoints {
  const raw = options.isPackaged ? undefined : options.e2eBase?.trim();
  if (!raw) return PRODUCTION_ENDPOINTS;
  let base: URL;
  try {
    base = new URL(raw);
  } catch {
    return PRODUCTION_ENDPOINTS;
  }
  if (base.protocol !== 'http:' && base.protocol !== 'https:') return PRODUCTION_ENDPOINTS;
  const root = base.origin + base.pathname.replace(/\/+$/, '');
  return {
    authUrl: `${root}/auth`,
    tokenUrl: `${root}/token`,
    revokeUrl: `${root}/revoke`,
    driveBase: `${root}/drive/v3`,
    scope: DRIVE_FILE_SCOPE,
  };
}

/** True when the e2e override is active (the opener then fetches the auth URL itself). */
export function isE2eGoogle(options: {
  isPackaged: boolean;
  e2eBase?: string | undefined;
}): boolean {
  return googleEndpoints(options) !== PRODUCTION_ENDPOINTS;
}
