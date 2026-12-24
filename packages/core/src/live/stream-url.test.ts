// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { parseLiveUrl } from './stream-url';

const accepted: [string, string, 'hls' | 'rtsp', string][] = [
  [
    'single segment',
    'https://cdn.example.com/index.m3u8',
    'hls',
    'https://cdn.example.com/index.m3u8',
  ],
  [
    'path hidden, playlist kept',
    'https://cdn.example.com/live/TOKEN123/index.m3u8',
    'hls',
    'https://cdn.example.com/…/index.m3u8',
  ],
  ['http plain', 'http://example.com/a.m3u8', 'hls', 'http://example.com/a.m3u8'],
  ['port', 'https://example.com:8443/a/b.m3u8', 'hls', 'https://example.com:8443/…/b.m3u8'],
  ['upper case ext', 'https://example.com/A.M3U8', 'hls', 'https://example.com/A.M3U8'],
  ['query dropped', 'https://example.com/a.m3u8?token=SECRET', 'hls', 'https://example.com/a.m3u8'],
  ['fragment dropped', 'https://example.com/a.m3u8#x', 'hls', 'https://example.com/a.m3u8'],
  [
    'userinfo masked',
    'https://user:pw@example.com/a.m3u8',
    'hls',
    'https://***@example.com/a.m3u8',
  ],
  ['user only masked', 'https://user@example.com/a.m3u8', 'hls', 'https://***@example.com/a.m3u8'],
  ['trimmed', '  https://example.com/a.m3u8\n', 'hls', 'https://example.com/a.m3u8'],
  ['ip host', 'http://192.168.1.20:8080/live.m3u8', 'hls', 'http://192.168.1.20:8080/live.m3u8'],
  ['rtsp', 'rtsp://192.168.1.64:554/stream1', 'rtsp', 'rtsp://192.168.1.64:554/…'],
  ['rtsp creds', 'rtsp://admin:hunter2@cam.local/h264', 'rtsp', 'rtsp://***@cam.local/…'],
  ['rtsp query', 'rtsp://cam/stream?key=abc', 'rtsp', 'rtsp://cam/…'],
  ['rtsps', 'rtsps://cam.example.com:322/live', 'rtsp', 'rtsps://cam.example.com:322/…'],
  ['rtsp upper scheme', 'RTSP://cam/live', 'rtsp', 'rtsp://cam/…'],
  ['rtsp no path', 'rtsp://cam', 'rtsp', 'rtsp://cam'],
];

const rejected: [string, string][] = [
  ['empty', ''],
  ['blank', '   '],
  ['no path ext', 'https://example.com/live'],
  ['mp4', 'https://example.com/a.mp4'],
  ['m3u8 only in query', 'https://example.com/a?x=b.m3u8'],
  ['file scheme', 'file:///C:/a.m3u8'],
  ['data scheme', 'data:application/vnd.apple.mpegurl;base64,AAAA'],
  ['javascript', 'javascript:alert(1)//.m3u8'],
  ['ftp', 'ftp://example.com/a.m3u8'],
  ['udp', 'udp://239.0.0.1:1234'],
  ['unc', '\\\\server\\share\\a.m3u8'],
  ['unc slashes', '//server/share/a.m3u8'],
  ['windows path', 'C:\\video\\a.m3u8'],
  ['no scheme', 'example.com/a.m3u8'],
  ['missing host http', 'https:///a.m3u8'],
  ['missing host rtsp', 'rtsp:///stream'],
  ['inner space', 'https://example.com/a b.m3u8'],
  ['inner newline', 'https://example.com/a.m3u8\nhttps://x/b.m3u8'],
  ['control char', 'https://example.com/a\u0001.m3u8'],
  ['nul', 'https://example.com/a\u0000.m3u8'],
  ['backslash', 'https://example.com\\a.m3u8'],
  ['too long', `https://example.com/${'a'.repeat(4100)}.m3u8`],
];

describe('parseLiveUrl', () => {
  it.each(accepted)('accepts %s', (_name, input, kind, display) => {
    const result = parseLiveUrl(input);
    expect(result?.kind).toBe(kind);
    expect(result?.display).toBe(display);
    expect(result?.url).toBe(input.trim());
  });

  it.each(rejected)('rejects %s', (_name, input) => {
    expect(parseLiveUrl(input)).toBeNull();
  });

  it('never leaks credentials or query tokens into display', () => {
    const result = parseLiveUrl('https://bob:pw@host.example/PATHTOKEN/a.m3u8?token=SECRET#frag');
    expect(result?.display).not.toMatch(/bob|pw|SECRET|frag|PATHTOKEN/);
  });

  it('accepts a URL of exactly 4096 characters', () => {
    const base = 'https://e.com/';
    const url = `${base}${'a'.repeat(4096 - base.length - '.m3u8'.length)}.m3u8`;
    expect(url).toHaveLength(4096);
    expect(parseLiveUrl(url)).not.toBeNull();
  });
});
