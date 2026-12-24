// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { createSenderAuthorizer, isTrustedAppUrl, type AppTrust } from './trusted-origin';

const built: AppTrust = {
  appIndexUrl: 'file:///C:/Program%20Files/OFA/out/renderer/index.html',
  devOrigin: null,
};
const dev: AppTrust = { ...built, devOrigin: 'http://localhost:5173' };

describe('isTrustedAppUrl', () => {
  it('trusts exactly the bundled index.html, ignoring query and hash', () => {
    expect(isTrustedAppUrl(built.appIndexUrl, built)).toBe(true);
    expect(isTrustedAppUrl(`${built.appIndexUrl}?x=1#/settings`, built)).toBe(true);
  });

  it('rejects any other local file (e.g. a dropped HTML file)', () => {
    expect(isTrustedAppUrl('file:///C:/Users/x/Downloads/evil.html', built)).toBe(false);
    expect(isTrustedAppUrl('file:///C:/Program%20Files/OFA/out/renderer/other.html', built)).toBe(
      false,
    );
  });

  it('trusts the dev server only when it is the configured origin', () => {
    expect(isTrustedAppUrl('http://localhost:5173/', dev)).toBe(true);
    expect(isTrustedAppUrl('http://localhost:5173/', built)).toBe(false);
    expect(isTrustedAppUrl('http://localhost:5174/', dev)).toBe(false);
  });

  it('rejects remote and malformed URLs', () => {
    expect(isTrustedAppUrl('https://example.com/', dev)).toBe(false);
    expect(isTrustedAppUrl('not a url', dev)).toBe(false);
  });
});

describe('createSenderAuthorizer', () => {
  const authorize = createSenderAuthorizer(built);

  it('accepts the top-level app frame', () => {
    expect(authorize({ senderFrame: { url: built.appIndexUrl, parent: null } })).toBe(true);
  });

  it('rejects subframes, foreign pages and missing frames', () => {
    expect(authorize({ senderFrame: { url: built.appIndexUrl, parent: {} } })).toBe(false);
    expect(authorize({ senderFrame: { url: 'file:///C:/evil.html', parent: null } })).toBe(false);
    expect(authorize({ senderFrame: null })).toBe(false);
  });
});
