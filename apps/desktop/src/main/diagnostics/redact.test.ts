// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { createRedactor } from './redact';

const redact = createRedactor({
  privateWords: ['mmuster', 'LAPTOP-7', 'x'],
  appRoot:
    'C:\\Users\\mmuster\\AppData\\Local\\Programs\\OpenFootballAnalyzer\\resources\\app.asar',
});

describe('redact', () => {
  it('keeps stack frames of our own code readable', () => {
    const frame =
      '    at open (C:\\Users\\mmuster\\AppData\\Local\\Programs\\OpenFootballAnalyzer\\resources\\app.asar\\out\\main\\index.js:12:34)';
    expect(redact(frame)).toBe('    at open (<app>\\out\\main\\index.js:12:34)');
    expect(
      redact(
        'file:///C:/Users/mmuster/AppData/Local/Programs/OpenFootballAnalyzer/resources/app.asar/out/renderer/a.js:1:2',
      ),
    ).toBe('<app>/out/renderer/a.js:1:2');
  });

  it.each([
    "ENOENT: no such file or directory, open 'D:\\Spiele\\Max's Spiel (1) gegen Bergtal.mp4'",
    'open D:/Spiele/U14 Bergtal/project.sqlite failed',
    'cannot read \\\\nas\\video\\Bergtal.mp4',
    'file:///D:/Spiele/Bergtal.mp4 not found',
    'Failed to copy "media/Spiel gegen Bergtal.mp4"',
    "Failed to copy 'media/Max's Spiel gegen Bergtal.mp4'",
    'rename media\\Spiel gegen Bergtal.mp4 failed',
    'cannot open //nas/video/Spiel gegen Bergtal.mp4',
    'skipped Bergtal.mp4',
  ])('removes paths and file names: %s', (text) => {
    expect(redact(text)).not.toMatch(/Bergtal|Spiel|nas|Max/);
  });

  it('removes values from database and JSON errors but keeps the query and the stack', () => {
    const failed = redact(
      'Failed query: insert into "players" ("name") values (?)\nparams: Max,Muster,Notiz\nzweite Zeile\n    at run (<app>/x.js:1:1)',
    );
    expect(failed).toContain('insert into "players"');
    expect(failed).toContain('at run (<app>/x.js:1:1)');
    expect(failed).not.toMatch(/Max|Muster|zweite/);
    // In a message without a stack, a line of a note may look like a stack frame.
    expect(redact('params: 1,\n  at home\nMuster')).toBe('params: <removed>');
  });

  it.each([
    'Max "Muster" 7',
    'Max Muster ist heute verletzt',
    `{"n": x, "name": "Max Muster", "b": "${'y'.repeat(80)}"}`,
  ])('removes the text JSON.parse complains about: %s', (json) => {
    let message = '';
    try {
      JSON.parse(json);
    } catch (error) {
      message = String(error);
    }
    expect(message).toMatch(/Max|name/);
    expect(redact(message)).not.toMatch(/Max|Muster|name/);
  });

  it.each([
    'Cookie: session=abc123; other=abc123',
    'Authorization: Bearer abc123',
    'got bearer abc123',
    '{"refresh_token":"abc123","n":1}',
    'https://cdn.club.example/live.m3u8?token=abc123',
    'https://user:abc123@www.youtube.com/watch',
    'https://www.googleapis.com/drive/v3/files/abc123?key=abc123',
    'rtmps://a.example/abc123',
    'client_secret=abc123',
    "{ headers: [ { name: 'Cookie', value: 'sid=abc123' } ] }",
    "cookies: [ 'abc123' ]",
  ])('removes secrets: %s', (text) => {
    expect(redact(text)).not.toMatch(/abc123|club/);
  });

  it('names public hosts only', () => {
    expect(redact('GET https://www.googleapis.com/drive/v3 → 500')).toBe(
      'GET https://www.googleapis.com/<…> → 500',
    );
    expect(redact('GET https://youtube.com.evil.example/x')).toBe('GET <url>');
  });

  it.each([
    'getaddrinfo ENOTFOUND stream.fc-bergtal.at',
    'getaddrinfo ENOTFOUND nas-bergtal',
    'connect ETIMEDOUT stream.fc-bergtal.at:443',
    'Host: cdn.fc-bergtal.at',
    'Failed to resolve hostname cdn.bergtal.tv: unknown',
  ])('removes bare server names: %s', (text) => {
    expect(redact(text)).not.toContain('bergtal');
    expect(redact(text)).toContain('<host>');
  });

  it('keeps public servers and code readable', () => {
    for (const text of [
      'getaddrinfo ENOTFOUND oauth2.googleapis.com',
      'TypeError: window.ofa.tags is undefined',
      '    at run (<app>/out/main/index.js:1:2)',
      'connect ECONNREFUSED 127.0.0.1:8080',
    ]) {
      expect(redact(text)).toBe(text);
    }
  });

  it('removes account, PC, e-mail and IP addresses, but no parts of words', () => {
    expect(redact('mmuster on laptop-7 wrote max.m@club.example from 192.168.1.20')).toBe(
      '<private> on <private> wrote <email> from <ip>',
    );
    // One-letter names would turn every text into noise.
    expect(redact('x mmusterling')).toBe('x mmusterling');
  });
});
