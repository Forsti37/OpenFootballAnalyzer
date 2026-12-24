// SPDX-License-Identifier: GPL-3.0-only
// ffprobe on an authenticated HTTPS URL (Google Drive `alt=media`). The bearer token is passed
// as an ffprobe -headers value only: never logged, never part of an error message.
import type { MediaInfo } from '@ofa/ipc';
import { mediaInfoFromFfprobeJson, ProbeMediaError, runFfprobe } from './probe-media';

const REMOTE_PROBE_TIMEOUT_MS = 60_000;

export type ProbeRemoteMediaFn = (
  url: string,
  authorization: string,
  ffprobePath: string,
) => Promise<MediaInfo>;

export interface RemoteProbeOptions {
  /**
   * e2e only: the fake Google server speaks plain http on 127.0.0.1. Production never sets
   * this, so Drive media is only ever fetched over TLS.
   */
  allowPlainHttp?: boolean;
}

export function createRemoteProbe(options: RemoteProbeOptions = {}): ProbeRemoteMediaFn {
  const allowHttp = options.allowPlainHttp === true;
  const protocols = allowHttp ? 'http,https,tls,tcp,crypto' : 'https,tls,tcp,crypto';
  return (url, authorization, ffprobePath) =>
    probe(url, authorization, ffprobePath, allowHttp, protocols);
}

export const probeRemoteMedia: ProbeRemoteMediaFn = createRemoteProbe();

async function probe(
  url: string,
  authorization: string,
  ffprobePath: string,
  allowHttp: boolean,
  protocols: string,
): Promise<MediaInfo> {
  const secure = url.startsWith('https://');
  if (!secure && !(allowHttp && url.startsWith('http://')))
    throw new ProbeMediaError('Remote probe needs an https URL');
  // Header values must not smuggle extra headers.
  if (/[\r\n]/.test(authorization)) throw new ProbeMediaError('Invalid authorization header');
  let json: unknown;
  try {
    json = await runFfprobe(ffprobePath, url, {
      inputArgs: [
        '-protocol_whitelist',
        protocols,
        '-headers',
        `Authorization: ${authorization}\r\n`,
      ],
      timeoutMs: REMOTE_PROBE_TIMEOUT_MS,
    });
  } catch (error) {
    // ffprobe stderr may echo the URL; keep only the first line without query strings.
    const message =
      error instanceof Error ? (error.message.split('\n')[0] ?? '') : 'ffprobe failed';
    throw new ProbeMediaError(message.replace(/https?:\/\/\S+/g, '<url>'));
  }
  try {
    return mediaInfoFromFfprobeJson(json);
  } catch (error) {
    if (error instanceof ProbeMediaError) throw error;
    throw new ProbeMediaError('Failed to map ffprobe output', { cause: error });
  }
}
