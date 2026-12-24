// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { GITHUB_SOURCE, isNewer, parseRelease } from './release-feed';

const url =
  'https://github.com/Forsti37/OpenFootballAnalyzer/releases/download/v1.2.3/OpenFootballAnalyzer-1.2.3.msi';
const asset = {
  name: 'OpenFootballAnalyzer-1.2.3.msi',
  size: 10,
  digest: `sha256:${'a'.repeat(64)}`,
  browser_download_url: url,
};
const release = { tag_name: 'v1.2.3', body: 'New', assets: [asset] };
const parse = (json: unknown) => parseRelease(json, GITHUB_SOURCE);

describe('release feed', () => {
  it('compares versions as numbers', () => {
    expect(isNewer('0.10.0', '0.9.9')).toBe(true);
    expect(isNewer('1.0.0', '0.99.99')).toBe(true);
    expect(isNewer('0.9.0', '0.9.0')).toBe(false);
    expect(isNewer('0.8.9', '0.9.0')).toBe(false);
  });

  it('reads a complete release', () => {
    expect(parse(release)).toEqual({
      version: '1.2.3',
      notes: 'New',
      url,
      size: 10,
      sha256: 'a'.repeat(64),
    });
  });

  it.each([
    ['a version with a suffix', { ...release, tag_name: 'v1.2.3-beta' }],
    ['a path instead of a version', { ...release, tag_name: 'v../../x' }],
    ['no installer', { ...release, assets: [] }],
    ['no checksum', { ...release, assets: [{ ...asset, digest: null }] }],
    [
      'another repository',
      {
        ...release,
        assets: [{ ...asset, browser_download_url: url.replace('Forsti37', 'other') }],
      },
    ],
    ['an absurd size', { ...release, assets: [{ ...asset, size: 1e12 }] }],
    ['an error message', { message: 'Not Found' }],
  ])('refuses %s', (_name, json) => {
    expect(() => parse(json)).toThrow();
  });

  it.each([
    ['https://release-assets.githubusercontent.com/x', true],
    ['https://github.com/x', true],
    ['http://github.com/x', false],
    ['https://github.com.evil.example/x', false],
    ['https://evil.example/github.com', false],
    ['', false],
  ])('trusts %s: %s', (address, trusted) => {
    expect(GITHUB_SOURCE.isTrustedUrl(address)).toBe(trusted);
  });
});
