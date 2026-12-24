// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { bundledClientFromEnv, googleEndpoints, isE2eGoogle, resolveClient } from './google-config';

const bundled = { clientId: 'b.apps.googleusercontent.com', clientSecret: 'bs' };
const custom = { clientId: 'c.apps.googleusercontent.com', clientSecret: 'cs' };

describe('resolveClient', () => {
  it('prefers the custom client, then the bundled one, else not configured', () => {
    expect(resolveClient(custom, bundled)).toEqual({ client: custom, custom: true });
    expect(resolveClient(null, bundled)).toEqual({ client: bundled, custom: false });
    expect(resolveClient(null, null)).toBeNull();
  });
});

describe('bundledClientFromEnv', () => {
  it('needs both id and secret', () => {
    expect(bundledClientFromEnv({ MAIN_VITE_GOOGLE_CLIENT_ID: 'x' })).toBeNull();
    expect(
      bundledClientFromEnv({
        MAIN_VITE_GOOGLE_CLIENT_ID: ' x ',
        MAIN_VITE_GOOGLE_CLIENT_SECRET: 'y',
      }),
    ).toEqual({ clientId: 'x', clientSecret: 'y' });
  });
});

describe('googleEndpoints', () => {
  it('uses Google in production', () => {
    const e = googleEndpoints({ isPackaged: true, e2eBase: 'http://127.0.0.1:9' });
    expect(e.authUrl).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(e.driveBase).toBe('https://www.googleapis.com/drive/v3');
    expect(e.scope).toBe('https://www.googleapis.com/auth/drive.file');
    expect(isE2eGoogle({ isPackaged: true, e2eBase: 'http://127.0.0.1:9' })).toBe(false);
  });

  it('points everything at the fake server only when unpackaged', () => {
    const e = googleEndpoints({ isPackaged: false, e2eBase: 'http://127.0.0.1:4010/' });
    expect(e).toMatchObject({
      authUrl: 'http://127.0.0.1:4010/auth',
      tokenUrl: 'http://127.0.0.1:4010/token',
      revokeUrl: 'http://127.0.0.1:4010/revoke',
      driveBase: 'http://127.0.0.1:4010/drive/v3',
    });
    expect(isE2eGoogle({ isPackaged: false, e2eBase: 'http://127.0.0.1:4010' })).toBe(true);
  });

  it('ignores a malformed or non-http override', () => {
    expect(googleEndpoints({ isPackaged: false, e2eBase: 'file:///x' }).authUrl).toContain(
      'accounts.google.com',
    );
    expect(googleEndpoints({ isPackaged: false, e2eBase: 'nope' }).authUrl).toContain(
      'accounts.google.com',
    );
    expect(googleEndpoints({ isPackaged: false }).authUrl).toContain('accounts.google.com');
  });
});
