// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import {
  buildFinaliseArgs,
  buildRecordArgs,
  buildWindowRecordArgs,
  liveHeaderArgs,
  liveProbeInputArgs,
  parseFfmpegProgress,
} from './ffmpeg-live-args';

const SECRET = 'https://user:pw@cdn.example.com/live.m3u8?token=SECRET';

describe('buildRecordArgs', () => {
  it('builds the HLS recording argv', () => {
    const args = buildRecordArgs({ kind: 'hls', url: SECRET, dir: '/p/recordings/r1' });
    expect(args.slice(0, 6)).toEqual([
      '-hide_banner',
      '-loglevel',
      'warning',
      '-nostats',
      '-progress',
      'pipe:1',
    ]);
    const joined = args.join(' ');
    expect(joined).toContain('-protocol_whitelist https,http,tls,tcp,crypto');
    expect(joined).toContain('-reconnect 1 -reconnect_streamed 1 -reconnect_delay_max 10');
    expect(joined).toContain('-map 0:v:0 -map 0:a:0? -c copy -f hls -hls_time 2 -hls_list_size 0');
    expect(joined).toContain('-hls_playlist_type event -hls_flags independent_segments+temp_file');
    expect(args.at(-1)).toMatch(/index\.m3u8$/);
    expect(args[args.indexOf('-i') + 1]).toBe(SECRET);
  });

  it('builds the RTSP argv over TCP without reconnect flags', () => {
    const args = buildRecordArgs({ kind: 'rtsp', url: 'rtsp://cam/s', dir: '/d' });
    expect(args).toContain('-rtsp_transport');
    expect(args[args.indexOf('-rtsp_transport') + 1]).toBe('tcp');
    expect(args.join(' ')).toContain('-protocol_whitelist rtsp,rtsps,tcp,udp,tls');
    expect(args).not.toContain('-reconnect');
  });

  it('puts the URL only after -i (nothing else in the argv contains it)', () => {
    const args = buildRecordArgs({ kind: 'hls', url: SECRET, dir: '/d' });
    expect(args.filter((a) => a.includes('SECRET'))).toEqual([SECRET]);
    expect(args[args.indexOf(SECRET) - 1]).toBe('-i');
  });

  it('keeps the probe args to the whitelist', () => {
    expect(liveProbeInputArgs('hls')).toEqual(['-protocol_whitelist', 'https,http,tls,tcp,crypto']);
  });
});

describe('buildFinaliseArgs', () => {
  it('remuxes with copy and faststart, reading only local files', () => {
    const args = buildFinaliseArgs({ playlist: '/r/index.m3u8', output: '/m/x.mp4' });
    expect(args.join(' ')).toContain('-protocol_whitelist file,crypto -i /r/index.m3u8');
    expect(args.join(' ')).toContain('-c copy -f mp4 -movflags +faststart /m/x.mp4');
  });
});

describe('parseFfmpegProgress', () => {
  it('reads time and size', () => {
    expect(
      parseFfmpegProgress('frame=10\nout_time_us=2500000\ntotal_size=123456\nprogress=continue\n'),
    ).toEqual({ outTimeMs: 2500, totalSize: 123456 });
  });
  it('ignores N/A and junk', () => {
    expect(parseFfmpegProgress('out_time_us=N/A\ntotal_size=N/A\nfoo\n')).toEqual({
      outTimeMs: null,
      totalSize: null,
    });
  });
});

describe('request headers', () => {
  const headers = {
    Cookie: 'sid=COOKIESECRET',
    Referer: 'https://club.example/live',
    'User-Agent': 'UA/1.0',
  };

  it('puts CRLF-joined -headers, -cookies and -user_agent before -i, only for hls', () => {
    const args = buildRecordArgs({ kind: 'hls', url: SECRET, dir: '/d', headers });
    const i = args.indexOf('-i');
    expect(args[args.indexOf('-headers') + 1]).toBe('Referer: https://club.example/live\r\n');
    expect(args[args.indexOf('-cookies') + 1]).toBe(
      'sid=COOKIESECRET; path=/; domain=cdn.example.com\n',
    );
    expect(args.indexOf('-cookies')).toBeLessThan(i);
    expect(args[args.indexOf('-user_agent') + 1]).toBe('UA/1.0');
    expect(args.indexOf('-headers')).toBeLessThan(i);
    expect(args.indexOf('-user_agent')).toBeLessThan(i);
    // The header block never leaks into the output side or the other options.
    expect(args.filter((a) => a.includes('COOKIESECRET'))).toHaveLength(1);
    expect(buildRecordArgs({ kind: 'rtsp', url: 'rtsp://c/s', dir: '/d', headers })).not.toContain(
      '-headers',
    );
  });

  it('gives the probe the same headers', () => {
    expect(liveProbeInputArgs('hls', headers, 'https://club.example/a.m3u8')).toEqual([
      '-user_agent',
      'UA/1.0',
      '-cookies',
      'sid=COOKIESECRET; path=/; domain=club.example\n',
      '-headers',
      'Referer: https://club.example/live\r\n',
      '-protocol_whitelist',
      'https,tls,tcp,crypto',
    ]);
  });

  it('drops plain http from the whitelist when Cookie/Authorization are sent, unless loopback', () => {
    const wl = (h: Record<string, string>, url: string): string =>
      liveProbeInputArgs('hls', h, url)[liveProbeInputArgs('hls', h, url).length - 1] ?? '';
    expect(wl({ Cookie: 'a=b' }, 'http://club.example/a.m3u8')).toBe('https,tls,tcp,crypto');
    expect(wl({ authorization: 'Bearer x' }, 'https://club.example/a.m3u8')).toBe(
      'https,tls,tcp,crypto',
    );
    expect(wl({ Cookie: 'a=b' }, 'http://127.0.0.1:8080/a.m3u8')).toBe('https,http,tls,tcp,crypto');
    expect(wl({ Cookie: 'a=b' }, 'http://localhost/a.m3u8')).toBe('https,http,tls,tcp,crypto');
    expect(wl({ Cookie: 'a=b' }, 'http://[::1]:9/a.m3u8')).toBe('https,http,tls,tcp,crypto');
    // No secret headers: unchanged behaviour (plain http allowed).
    expect(wl({ Referer: 'https://x' }, 'http://club.example/a.m3u8')).toBe(
      'https,http,tls,tcp,crypto',
    );
    const rec = buildRecordArgs({
      kind: 'hls',
      url: 'http://club.example/a.m3u8',
      dir: '/d',
      headers,
    });
    expect(rec[rec.indexOf('-protocol_whitelist') + 1]).toBe('https,tls,tcp,crypto');
  });

  it('drops invalid names and values (header injection)', () => {
    expect(liveHeaderArgs({ 'Bad Name': 'x', Good: 'a\r\nX-Evil: 1', Fine: 'ok' })).toEqual([
      '-headers',
      'Fine: ok\r\n',
    ]);
    expect(liveHeaderArgs({})).toEqual([]);
    expect(liveHeaderArgs(undefined)).toEqual([]);
  });

  it('never puts Cookie into -headers; scopes it with -cookies to the playlist host', () => {
    const url = 'https://club.example:8443/live/a.m3u8';
    const args = buildRecordArgs({
      kind: 'hls',
      url,
      dir: '/d',
      headers: { Cookie: 'sid=1; theme=dark', Authorization: 'Bearer x' },
    });
    expect(args[args.indexOf('-headers') + 1]).toBe('Authorization: Bearer x\r\n');
    expect(args[args.indexOf('-cookies') + 1]).toBe(
      'sid=1; path=/; domain=club.example\ntheme=dark; path=/; domain=club.example\n',
    );
    expect(args.indexOf('-cookies')).toBeLessThan(args.indexOf('-i'));
    expect(args.filter((a) => a.toLowerCase().includes('cookie:'))).toEqual([]);
    const probe = liveProbeInputArgs('hls', { Cookie: 'sid=1' }, url);
    expect(probe).toContain('-cookies');
    expect(probe.join('\n')).not.toMatch(/-headers/);
  });

  it('drops cookie pairs with CR/LF/; and passes no cookies without a valid host', () => {
    const url = 'https://club.example/a.m3u8';
    // A CR/LF anywhere drops the whole Cookie header.
    expect(liveHeaderArgs({ Cookie: 'a=b\r\nX-Evil: 1; ok=1' }, url)).toEqual([]);
    // Pairs with `;` in the value or without a name are dropped individually.
    expect(liveHeaderArgs({ Cookie: 'g=h;i; =x; ok=1' }, url)).toEqual([
      '-cookies',
      'ok=1; path=/; domain=club.example\n',
    ]);
    expect(liveHeaderArgs({ Cookie: 'a=b' })).toEqual([]);
    expect(liveHeaderArgs({ Cookie: 'a=b' }, 'not a url')).toEqual([]);
    expect(liveHeaderArgs({ Cookie: 'a\r\n=b' }, url)).toEqual([]);
  });
});

describe('buildWindowRecordArgs', () => {
  it('reads Matroska from stdin, copies video, encodes AAC and writes the same HLS output', () => {
    const args = buildWindowRecordArgs('C:\\p\\recordings\\1');
    const url = buildRecordArgs({
      kind: 'hls',
      url: 'https://x/a.m3u8',
      dir: 'C:\\p\\recordings\\1',
    });
    expect(args.slice(args.indexOf('-f'), args.indexOf('-map'))).toEqual([
      '-f',
      'matroska',
      '-i',
      'pipe:0',
    ]);
    expect(args[args.indexOf('-c:v') + 1]).toBe('copy');
    expect(args[args.indexOf('-c:a') + 1]).toBe('aac');
    const output = (all: string[]) =>
      all.slice(all.lastIndexOf('-f')).map((arg) => arg.replace('+omit_endlist', ''));
    expect(output(args)).toEqual(output(url));
  });

  it('continues a playlist at the live edge only when resuming, never writes ENDLIST', () => {
    const input = { kind: 'hls', url: 'https://x/a.m3u8', dir: 'd' } as const;
    const flags = (all: string[]) => all[all.indexOf('-hls_flags') + 1];
    expect(flags(buildRecordArgs(input))).toBe('independent_segments+temp_file+omit_endlist');
    expect(buildRecordArgs(input)).not.toContain('-live_start_index');
    const resumed = buildRecordArgs(input, true);
    expect(flags(resumed)).toContain('+append_list+discont_start');
    expect(resumed.indexOf('-live_start_index')).toBeLessThan(resumed.indexOf('-i'));
    expect(buildRecordArgs({ ...input, kind: 'rtsp' }, true)).not.toContain('-live_start_index');
  });
});
