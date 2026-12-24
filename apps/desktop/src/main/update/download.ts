// SPDX-License-Identifier: GPL-3.0-only
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync } from 'node:fs';
import { open, rename, rm, stat } from 'node:fs/promises';
import type { Release, UpdateSource } from './release-feed';

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** The file is not the one that was published. */
export class DamagedDownloadError extends Error {}

async function sha256Of(path: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

export async function isIntact(path: string, { size, sha256 }: Release): Promise<boolean> {
  try {
    return (await stat(path)).size === size && (await sha256Of(path)) === sha256;
  } catch {
    return false;
  }
}

/** For the last look before installing: while quitting nothing can wait for a promise. */
export function isIntactSync(
  path: string,
  { size, sha256 }: Pick<Release, 'size' | 'sha256'>,
): boolean {
  try {
    const content = readFileSync(path);
    return content.length === size && createHash('sha256').update(content).digest('hex') === sha256;
  } catch {
    return false;
  }
}

export interface DownloadOptions {
  source: UpdateSource;
  fetch: Fetch;
  signal: AbortSignal;
  /** Called for every piece that arrived, before it is written. */
  onChunk: () => void;
}

/** Writes to `target` only after size and checksum are right; never leaves half a file behind. */
export async function downloadRelease(
  release: Release,
  target: string,
  { source, fetch, signal, onChunk }: DownloadOptions,
): Promise<void> {
  const part = `${target}.part`;
  try {
    const response = await fetch(release.url, { signal });
    if (!response.ok || !response.body || !source.isTrustedUrl(response.url)) {
      throw new Error(`Download refused (${String(response.status)})`);
    }
    const hash = createHash('sha256');
    let size = 0;
    const file = await open(part, 'w');
    try {
      for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
        onChunk();
        signal.throwIfAborted();
        size += chunk.byteLength;
        if (size > release.size) throw new DamagedDownloadError('Installer is too large');
        hash.update(chunk);
        await file.writeFile(chunk);
      }
      await file.sync();
    } finally {
      await file.close();
    }
    if (size !== release.size || hash.digest('hex') !== release.sha256) {
      throw new DamagedDownloadError('Installer does not match its checksum');
    }
    await rename(part, target);
  } catch (error) {
    await rm(part, { force: true });
    throw error;
  }
}
