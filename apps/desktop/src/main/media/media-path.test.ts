// SPDX-License-Identifier: GPL-3.0-only
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  externalMediaUrl,
  isInsideRoot,
  mediaUrl,
  normalizeRootId,
  parseExternalMediaPath,
  resolveMediaPath,
} from './media-path';

describe('isInsideRoot', () => {
  const base = resolve('/projects/a.ofa');
  it('is strict: the root itself, siblings with a shared prefix and parents are outside', () => {
    expect(isInsideRoot(base, join(base, 'media', 'x.mp4'))).toBe(true);
    expect(isInsideRoot(base, base)).toBe(false);
    expect(isInsideRoot(base, resolve('/projects/a.ofa-evil/x.mp4'))).toBe(false);
    expect(isInsideRoot(base, resolve('/projects'))).toBe(false);
  });
});

const root = resolve('/projects/U14-Musterdorf.ofa');
const roots = new Map([['p1', root]]);

describe('resolveMediaPath', () => {
  it('maps a project-relative URL to a file inside the root', () => {
    expect(resolveMediaPath('ofa-media://p1/media/match.mp4', roots)).toBe(
      join(root, 'media', 'match.mp4'),
    );
  });

  it('round-trips names with spaces and umlauts', () => {
    const url = mediaUrl('p1', 'media/Spiel gegen Österbach.mp4');
    expect(resolveMediaPath(url, roots)).toBe(join(root, 'media', 'Spiel gegen Österbach.mp4'));
  });

  it('finds uppercase ULID roots although the URL host is lowercased', () => {
    const ulid = '01JFZ8Q4V7R5K3M2N1P0XYZABC';
    const ulidRoots = new Map([[normalizeRootId(ulid), root]]);
    const url = new URL(mediaUrl(ulid, 'media/match.mp4')).href; // as Chromium hands it over
    expect(resolveMediaPath(url, ulidRoots)).toBe(join(root, 'media', 'match.mp4'));
  });

  it('allows file names that merely start with two dots', () => {
    expect(resolveMediaPath('ofa-media://p1/media/..intro.mp4', roots)).toBe(
      join(root, 'media', '..intro.mp4'),
    );
  });

  // ofa-media is a "standard" scheme, so the URL parser already resolves dot segments and can never
  // climb above the root: `/../x` becomes `/x`. Escapes are therefore clamped inside the root.
  it.each([
    ['parent traversal', 'ofa-media://p1/../secret.txt'],
    ['encoded traversal', 'ofa-media://p1/media/%2e%2e/%2e%2e/secret.txt'],
  ])('clamps %s inside the root', (_case, url) => {
    expect(resolveMediaPath(url, roots)).toBe(join(root, 'secret.txt'));
  });

  it.each([
    ['unknown root', 'ofa-media://p2/media/match.mp4'],
    ['wrong scheme', 'file:///projects/U14-Musterdorf.ofa/media/match.mp4'],
    ['encoded backslash', 'ofa-media://p1/media%5C..%5C..%5Csecret.txt'],
    ['drive letter', 'ofa-media://p1/C:/Windows/win.ini'],
    ['encoded drive letter', 'ofa-media://p1/C%3A%5CWindows%5Cwin.ini'],
    ['UNC path', 'ofa-media://p1/%5C%5Cserver%5Cshare%5Cx.mp4'],
    ['NUL byte', 'ofa-media://p1/media/a%00.mp4'],
    ['NTFS alternate data stream', 'ofa-media://p1/media/match.mp4%3Ahidden'],
    ['root itself', 'ofa-media://p1/'],
    ['malformed escape', 'ofa-media://p1/media/%E0%A4%A.mp4'],
    ['not a URL', 'nonsense'],
  ])('rejects %s', (_case, url) => {
    expect(resolveMediaPath(url, roots)).toBeNull();
  });
});

describe('external media paths', () => {
  it('builds and parses external/<sourceId> URLs', () => {
    const url = externalMediaUrl('p1', '01SOURCEID');
    expect(url).toBe('ofa-media://p1/external/01SOURCEID');
    expect(parseExternalMediaPath('external/01SOURCEID')).toBe('01SOURCEID');
    expect(parseExternalMediaPath('media/x.mp4')).toBeNull();
  });
});

describe('live recordings', () => {
  it('serves recordings/<id>/ files of the project root and nothing outside', () => {
    expect(resolveMediaPath(mediaUrl('P1', 'recordings/01ABC/index.m3u8'), roots)).toBe(
      join(root, 'recordings', '01ABC', 'index.m3u8'),
    );
    expect(mediaUrl('P1', 'recordings/01ABC/index.m3u8')).toBe(
      'ofa-media://p1/recordings/01ABC/index.m3u8',
    );
    expect(resolveMediaPath('ofa-media://p1/recordings/..%2F..%2Fx.ts', roots)).toBeNull();
  });
});
