// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { createRemoteProbe, probeRemoteMedia } from './probe-remote-media';

describe('probeRemoteMedia', () => {
  it('rejects non-https URLs and header injection before spawning anything', async () => {
    await expect(probeRemoteMedia('http://x/y', 'Bearer t', 'ffprobe')).rejects.toThrow(/https/);
    await expect(probeRemoteMedia('https://x/y', 'Bearer t\r\nX: 1', 'ffprobe')).rejects.toThrow(
      /authorization/i,
    );
  });

  it('never leaks the token or URL when ffprobe cannot start', async () => {
    const error = await probeRemoteMedia(
      'https://x/y?secret=1',
      'Bearer SECRET',
      'definitely-not-ffprobe',
    ).then(
      () => new Error('expected failure'),
      (e: unknown) => (e instanceof Error ? e : new Error('not an error')),
    );
    expect(error.message).not.toContain('SECRET');
    expect(error.message).not.toContain('secret=1');
  });

  it('accepts plain http only when the e2e option is set', async () => {
    await expect(probeRemoteMedia('http://127.0.0.1:1/x', 'Bearer t', 'ffprobe')).rejects.toThrow(
      'https',
    );
    const e2eProbe = createRemoteProbe({ allowPlainHttp: true });
    // Passes the URL check and fails only because the binary does not exist.
    await expect(
      e2eProbe('http://127.0.0.1:1/x', 'Bearer t', 'definitely-missing-ffprobe-binary'),
    ).rejects.not.toThrow('https URL');
    await expect(e2eProbe('ftp://h/x', 'Bearer t', 'ffprobe')).rejects.toThrow('https');
  });
});
