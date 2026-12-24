// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import {
  isDrmKeyTag,
  mediaPlaylistUris,
  parseHlsPlaylist,
  resolvePlaylistUri,
} from './hls-playlist';

const BASE = 'https://cdn.example.com/live/master.m3u8?token=abc';

describe('parseHlsPlaylist', () => {
  it('parses a master playlist with 3 variants and relative URIs', () => {
    const text = [
      '#EXTM3U',
      '#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360,NAME="360p"',
      '360/index.m3u8',
      '#EXT-X-STREAM-INF:BANDWIDTH=1400000,RESOLUTION=1280x720,NAME="720p"',
      '720/index.m3u8',
      '#EXT-X-STREAM-INF:BANDWIDTH=2800000,RESOLUTION=1920x1080,NAME="1080p"',
      '1080/index.m3u8',
    ].join('\n');

    expect(parseHlsPlaylist(text, BASE)).toEqual({
      kind: 'master',
      drm: false,
      variants: [
        {
          uri: 'https://cdn.example.com/live/360/index.m3u8',
          width: 640,
          height: 360,
          bandwidth: 800000,
          name: '360p',
        },
        {
          uri: 'https://cdn.example.com/live/720/index.m3u8',
          width: 1280,
          height: 720,
          bandwidth: 1400000,
          name: '720p',
        },
        {
          uri: 'https://cdn.example.com/live/1080/index.m3u8',
          width: 1920,
          height: 1080,
          bandwidth: 2800000,
          name: '1080p',
        },
      ],
    });
  });

  it('keeps a quoted NAME that contains a comma', () => {
    const text = [
      '#EXTM3U',
      '#EXT-X-STREAM-INF:BANDWIDTH=1400000,RESOLUTION=1280x720,NAME="720p, HD"',
      '720.m3u8',
    ].join('\n');

    const playlist = parseHlsPlaylist(text, BASE);
    expect(playlist).toMatchObject({ kind: 'master' });
    if (playlist?.kind !== 'master') throw new Error('expected master');
    expect(playlist.variants[0]?.name).toBe('720p, HD');
  });

  it('fills variant names from EXT-X-MEDIA VIDEO groups', () => {
    const text = [
      '#EXTM3U',
      '#EXT-X-MEDIA:TYPE=VIDEO,GROUP-ID="720",NAME="720p camera"',
      '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aac",NAME="English"',
      '#EXT-X-STREAM-INF:BANDWIDTH=1400000,RESOLUTION=1280x720,VIDEO="720"',
      '720.m3u8',
      '#EXT-X-STREAM-INF:BANDWIDTH=2800000,RESOLUTION=1920x1080,VIDEO="720",NAME="1080p"',
      '1080.m3u8',
    ].join('\n');

    const playlist = parseHlsPlaylist(text, BASE);
    if (playlist?.kind !== 'master') throw new Error('expected master');
    expect(playlist.variants.map((variant) => variant.name)).toEqual(['720p camera', '1080p']);
  });

  it('ignores EXT-X-I-FRAME-STREAM-INF lines', () => {
    const text = [
      '#EXTM3U',
      '#EXT-X-I-FRAME-STREAM-INF:BANDWIDTH=86000,URI="iframe.m3u8"',
      '#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360',
      '360.m3u8',
    ].join('\n');

    const playlist = parseHlsPlaylist(text, BASE);
    if (playlist?.kind !== 'master') throw new Error('expected master');
    expect(playlist.variants).toHaveLength(1);
    expect(playlist.variants[0]?.uri).toBe('https://cdn.example.com/live/360.m3u8');
  });

  it('parses a plain media playlist', () => {
    const text = [
      '#EXTM3U',
      '#EXT-X-TARGETDURATION:6',
      '#EXTINF:6.0,',
      'seg0.ts',
      '#EXT-X-ENDLIST',
    ].join('\n');

    expect(parseHlsPlaylist(text, BASE)).toEqual({
      kind: 'media',
      drm: false,
      encrypted: false,
      ended: true,
    });
  });

  it('marks AES-128 media as encrypted but not DRM', () => {
    const text = [
      '#EXTM3U',
      '#EXT-X-TARGETDURATION:6',
      '#EXT-X-KEY:METHOD=AES-128,URI="https://cdn.example.com/key.bin"',
      '#EXTINF:6.0,',
      'seg0.ts',
    ].join('\n');

    expect(parseHlsPlaylist(text, BASE)).toEqual({
      kind: 'media',
      drm: false,
      encrypted: true,
      ended: false,
    });
    expect(isDrmKeyTag('#EXT-X-KEY:METHOD=AES-128,URI="https://cdn.example.com/key.bin"')).toBe(
      false,
    );
  });

  it('marks SAMPLE-AES media as DRM', () => {
    const text = [
      '#EXTM3U',
      '#EXT-X-TARGETDURATION:6',
      '#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://key"',
      '#EXTINF:6.0,',
      'seg0.ts',
    ].join('\n');

    expect(parseHlsPlaylist(text, BASE)).toEqual({
      kind: 'media',
      drm: true,
      encrypted: true,
      ended: false,
    });
    expect(isDrmKeyTag('#EXT-X-KEY:METHOD=SAMPLE-AES-CTR,URI="skd://key"')).toBe(true);
  });

  it('detects Widevine KEYFORMAT as DRM', () => {
    const line =
      '#EXT-X-KEY:METHOD=SAMPLE-AES-CENC,URI="data:text/plain;base64,AAAA",KEYFORMAT="urn:uuid:edef8ba9-79d6-4ace-a3c8-27dcd51d21ed"';
    const text = ['#EXTM3U', '#EXT-X-TARGETDURATION:4', line, '#EXTINF:4.0,', 'seg0.m4s'].join(
      '\n',
    );

    expect(isDrmKeyTag(line)).toBe(true);
    expect(parseHlsPlaylist(text, BASE)).toEqual({
      kind: 'media',
      drm: true,
      encrypted: true,
      ended: false,
    });
  });

  it('detects PlayReady KEYFORMAT as DRM', () => {
    const line =
      '#EXT-X-KEY:METHOD=AES-128,URI="https://license.example/pr",KEYFORMAT="com.microsoft.playready"';
    expect(isDrmKeyTag(line)).toBe(true);
    expect(
      isDrmKeyTag(
        '#EXT-X-KEY:METHOD=AES-128,KEYFORMAT="URN:UUID:9A04F079-9840-4286-AB92-E65BE0885F95"',
      ),
    ).toBe(true);

    const text = ['#EXTM3U', '#EXTINF:4.0,', 'seg0.ts', line].join('\n');
    expect(parseHlsPlaylist(text, BASE)).toEqual({
      kind: 'media',
      drm: true,
      encrypted: true,
      ended: false,
    });
  });

  it('detects a FairPlay session key on a master playlist', () => {
    const text = [
      '#EXTM3U',
      '#EXT-X-SESSION-KEY:METHOD=SAMPLE-AES,URI="skd://fairplay",KEYFORMAT="com.apple.streamingkeydelivery"',
      '#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360',
      '360.m3u8',
    ].join('\n');

    expect(
      isDrmKeyTag(
        '#EXT-X-SESSION-KEY:METHOD=SAMPLE-AES,URI="skd://fairplay",KEYFORMAT="com.apple.streamingkeydelivery"',
      ),
    ).toBe(true);
    expect(parseHlsPlaylist(text, BASE)).toMatchObject({ kind: 'master', drm: true });
  });

  it('accepts CRLF input', () => {
    const text = '#EXTM3U\r\n#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360\r\n360.m3u8\r\n';
    const playlist = parseHlsPlaylist(text, BASE);
    if (playlist?.kind !== 'master') throw new Error('expected master');
    expect(playlist.variants).toHaveLength(1);
    expect(playlist.variants[0]?.height).toBe(360);
  });

  it('returns null when the text is not an HLS playlist', () => {
    expect(parseHlsPlaylist('not a playlist', BASE)).toBeNull();
    expect(parseHlsPlaylist('', BASE)).toBeNull();
    expect(parseHlsPlaylist('#EXT-X-TARGETDURATION:6\n#EXTM3U\n', BASE)).toBeNull();
  });

  it('ignores blank lines and non-tag comments', () => {
    const text = [
      '',
      '#EXTM3U',
      '# a comment',
      '',
      '#EXT-X-STREAM-INF:BANDWIDTH=800000',
      '# another comment',
      '360.m3u8',
    ].join('\n');

    const playlist = parseHlsPlaylist(text, BASE);
    if (playlist?.kind !== 'master') throw new Error('expected master');
    expect(playlist.variants).toHaveLength(1);
  });

  it('caps a master playlist at 50 variants', () => {
    const lines = ['#EXTM3U'];
    for (let i = 0; i < 51; i += 1) {
      lines.push(`#EXT-X-STREAM-INF:BANDWIDTH=${1000 + i}`);
      lines.push(`v${i}.m3u8`);
    }

    const playlist = parseHlsPlaylist(lines.join('\n'), BASE);
    if (playlist?.kind !== 'master') throw new Error('expected master');
    expect(playlist.variants).toHaveLength(50);
    expect(playlist.variants[0]?.uri).toBe('https://cdn.example.com/live/v0.m3u8');
    expect(playlist.variants[49]?.uri).toBe('https://cdn.example.com/live/v49.m3u8');
  });

  it('does not treat METHOD=NONE as encrypted', () => {
    const text = [
      '#EXTM3U',
      '#EXT-X-TARGETDURATION:6',
      '#EXT-X-KEY:METHOD=NONE',
      '#EXTINF:6.0,',
      'seg0.ts',
    ].join('\n');

    expect(parseHlsPlaylist(text, BASE)).toEqual({
      kind: 'media',
      drm: false,
      encrypted: false,
      ended: false,
    });
  });
});

describe('resolvePlaylistUri', () => {
  it('resolves ../ against the base directory', () => {
    expect(
      resolvePlaylistUri('https://cdn.example.com/live/hd/master.m3u8', '../sd/index.m3u8'),
    ).toBe('https://cdn.example.com/live/sd/index.m3u8');
  });

  it('applies the base scheme to a protocol-relative URI', () => {
    expect(resolvePlaylistUri(BASE, '//cdn.example.net/hls/720.m3u8')).toBe(
      'https://cdn.example.net/hls/720.m3u8',
    );
  });

  it('resolves an absolute path against the base origin', () => {
    expect(resolvePlaylistUri(BASE, '/abs/720.m3u8')).toBe('https://cdn.example.com/abs/720.m3u8');
  });

  it('keeps the URI query string and drops the base query', () => {
    expect(resolvePlaylistUri(BASE, '720.m3u8?sig=keep')).toBe(
      'https://cdn.example.com/live/720.m3u8?sig=keep',
    );
  });

  it('returns an absolute http(s) URI as is', () => {
    expect(resolvePlaylistUri(BASE, 'https://other.example/a.m3u8?x=1')).toBe(
      'https://other.example/a.m3u8?x=1',
    );
  });

  it('normalises ./ segments in a relative URI', () => {
    expect(resolvePlaylistUri(BASE, './alt/./720.m3u8')).toBe(
      'https://cdn.example.com/live/alt/720.m3u8',
    );
  });

  it('throws for a file: URI', () => {
    expect(() => resolvePlaylistUri(BASE, 'file:///C:/secret.m3u8')).toThrow(Error);
  });

  it('throws for a data: URI', () => {
    expect(() => resolvePlaylistUri(BASE, 'data:application/vnd.apple.mpegurl,AAAA')).toThrow(
      Error,
    );
  });
  it('skips a variant with a non-http URI instead of failing the whole playlist', () => {
    const text = [
      '#EXTM3U',
      '#EXT-X-STREAM-INF:BANDWIDTH=1000000',
      'file:///C:/Windows/win.ini',
      '#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1280x720',
      'hd/index.m3u8',
    ].join('\n');
    const result = parseHlsPlaylist(text, 'https://cdn.example/live/master.m3u8');
    expect(result).toEqual({
      kind: 'master',
      drm: false,
      variants: [
        {
          uri: 'https://cdn.example/live/hd/index.m3u8',
          width: 1280,
          height: 720,
          bandwidth: 2000000,
          name: null,
        },
      ],
    });
  });
});

describe('isDrmKeyTag allowlist', () => {
  it('allows only NONE and AES-128 with identity/absent KEYFORMAT', () => {
    expect(isDrmKeyTag('#EXT-X-KEY:METHOD=NONE')).toBe(false);
    expect(isDrmKeyTag('#EXT-X-KEY:METHOD=AES-128,URI="k"')).toBe(false);
    expect(isDrmKeyTag('#EXT-X-KEY:METHOD=AES-128,URI="k",KEYFORMAT="identity"')).toBe(false);
    expect(isDrmKeyTag('#EXT-X-KEY:METHOD=AES-128,URI="k",KEYFORMAT="IDENTITY"')).toBe(false);
  });

  it('treats unknown methods and foreign KEYFORMATs as DRM', () => {
    expect(isDrmKeyTag('#EXT-X-KEY:METHOD=FOO,URI="k"')).toBe(true);
    expect(isDrmKeyTag('#EXT-X-KEY:URI="k"')).toBe(true);
    expect(isDrmKeyTag('#EXT-X-KEY:METHOD=AES-128,URI="k",KEYFORMAT="com.example.drm"')).toBe(true);
    expect(isDrmKeyTag('#EXT-X-KEY:METHOD=SAMPLE-AES,URI="k"')).toBe(true);
  });
});

describe('mediaPlaylistUris', () => {
  it('collects segments, key, map and part URIs, resolved', () => {
    const text = [
      '#EXTM3U',
      '#EXT-X-KEY:METHOD=AES-128,URI="https://keys.example/k.bin"',
      '#EXT-X-MAP:URI="init.mp4"',
      '#EXTINF:2.0,',
      'seg1.ts',
      '#EXTINF:2.0,',
      'https://other.example/seg2.ts',
      '#EXT-X-KEY:METHOD=NONE',
      '# plain comment',
      '#EXTINF:2.0,',
      '//cdn2.example/seg3.ts',
    ].join('\n');
    expect(mediaPlaylistUris(text, 'https://club.example/live/a.m3u8')).toEqual([
      'https://keys.example/k.bin',
      'https://club.example/live/init.mp4',
      'https://club.example/live/seg1.ts',
      'https://other.example/seg2.ts',
      'https://cdn2.example/seg3.ts',
    ]);
  });

  it('skips non-http references', () => {
    const text = '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="skd://x"\nfile:///etc/passwd\nseg.ts';
    expect(mediaPlaylistUris(text, 'https://a.example/p.m3u8')).toEqual([
      'https://a.example/seg.ts',
    ]);
  });
});
