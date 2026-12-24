#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
/**
 * Downloads the pinned yt-dlp Windows binary into vendor/yt-dlp/ (gitignored).
 * Verifies SHA-256 before installing. Safe to re-run.
 *
 * Usage: node scripts/ytdlp/fetch-ytdlp.ts
 */
import { createHash } from 'node:crypto';
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
  copyFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { YTDLP_PIN } from './ytdlp-pin.ts';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const vendorDir = join(repoRoot, 'vendor', 'yt-dlp');
const stampPath = join(vendorDir, '.pin-sha256');
/** Notices of everything inside the .exe; shipped next to it. */
const LICENSES = 'THIRD_PARTY_LICENSES.txt';
const DOWNLOAD_ATTEMPTS = 5;
const DOWNLOAD_BACKOFF_MS = [1_000, 2_000, 4_000, 8_000] as const;

function sha256File(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function alreadyFetched(): boolean {
  if (!existsSync(stampPath)) return false;
  if (readFileSync(stampPath, 'utf8').trim() !== YTDLP_PIN.sha256) return false;
  return [YTDLP_PIN.fileName, LICENSES].every((name) => existsSync(join(vendorDir, name)));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolveSleep) => {
    setTimeout(resolveSleep, ms);
  });
}

export function formatFetchError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  if (!(error.cause instanceof Error)) return error.message;
  return `${error.message} (${error.cause.message})`;
}

async function downloadOnce(url: string, dest: string): Promise<void> {
  let response: Response;
  try {
    response = await fetch(url, { redirect: 'follow' });
  } catch (error) {
    throw new Error(`Network error fetching ${url}: ${formatFetchError(error)}`, { cause: error });
  }
  if (!response.ok) {
    const statusText = response.statusText.trim();
    throw new Error(
      `HTTP ${String(response.status)}${statusText === '' ? '' : ` ${statusText}`} fetching ${url}`,
    );
  }
  if (response.body === null) {
    throw new Error(`Empty response body fetching ${url}`);
  }
  await pipeline(response.body, createWriteStream(dest));
}

async function download(url: string, dest: string): Promise<void> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= DOWNLOAD_ATTEMPTS; attempt++) {
    try {
      if (existsSync(dest)) unlinkSync(dest);
      await downloadOnce(url, dest);
      if (attempt > 1) console.log(`✓ Download succeeded on attempt ${String(attempt)}`);
      return;
    } catch (error) {
      lastError = error;
      const detail = formatFetchError(error);
      console.warn(
        `Download attempt ${String(attempt)}/${String(DOWNLOAD_ATTEMPTS)} failed: ${detail}`,
      );
      const delay = DOWNLOAD_BACKOFF_MS[attempt - 1];
      if (delay === undefined) break;
      console.warn(`Retrying in ${String(delay)}ms…`);
      await sleep(delay);
    }
  }
  throw new Error(
    `Download failed after ${String(DOWNLOAD_ATTEMPTS)} attempts: ${formatFetchError(lastError)}`,
    { cause: lastError instanceof Error ? lastError : undefined },
  );
}

async function main(): Promise<void> {
  if (alreadyFetched()) {
    console.log(`✓ vendor/yt-dlp already at ${YTDLP_PIN.sha256.slice(0, 12)}…`);
    return;
  }

  mkdirSync(vendorDir, { recursive: true });
  const workDir = mkdtempSync(join(tmpdir(), 'ofa-ytdlp-'));

  try {
    for (const [name, url, sha256] of [
      [YTDLP_PIN.fileName, YTDLP_PIN.url, YTDLP_PIN.sha256],
      [LICENSES, YTDLP_PIN.licensesUrl, YTDLP_PIN.licensesSha256],
    ] as const) {
      const downloadPath = join(workDir, name);
      console.log(`Downloading ${name}…`);
      await download(url, downloadPath);
      const digest = sha256File(downloadPath);
      if (digest !== sha256) {
        throw new Error(
          `SHA-256 mismatch for ${name}\n  expected: ${sha256}\n  actual:   ${digest}`,
        );
      }
      copyFileSync(downloadPath, join(vendorDir, name));
    }
    console.log('✓ SHA-256 verified');

    writeFileSync(stampPath, `${YTDLP_PIN.sha256}\n`, 'utf8');
    writeFileSync(
      join(vendorDir, 'VERSION.txt'),
      [
        `version=${YTDLP_PIN.version}`,
        `license=${YTDLP_PIN.license}`,
        `url=${YTDLP_PIN.url}`,
        `sha256=${YTDLP_PIN.sha256}`,
        '',
      ].join('\n'),
      'utf8',
    );
    console.log(`✓ Installed yt-dlp → ${vendorDir}`);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

function isDirectRun(): boolean {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  return fileURLToPath(import.meta.url) === resolve(entry);
}

if (isDirectRun()) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
