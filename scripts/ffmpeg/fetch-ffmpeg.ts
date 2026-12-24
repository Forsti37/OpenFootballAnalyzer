#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
/**
 * Downloads the pinned BtbN GPL win64 ffmpeg/ffprobe build into vendor/ffmpeg/ (gitignored).
 * Verifies SHA-256 before extracting. Safe to re-run (skips when binaries already match).
 *
 * Usage: node scripts/ffmpeg/fetch-ffmpeg.ts
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { FFMPEG_PIN } from './ffmpeg-pin.ts';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const vendorDir = join(repoRoot, 'vendor', 'ffmpeg');
const stampPath = join(vendorDir, '.pin-sha256');

const BINARIES = ['ffmpeg.exe', 'ffprobe.exe'] as const;
/** Transient network failures on GitHub Windows runners are common for ~200 MB zips. */
const DOWNLOAD_ATTEMPTS = 5;
const DOWNLOAD_BACKOFF_MS = [1_000, 2_000, 4_000, 8_000] as const;

function sha256File(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function alreadyFetched(): boolean {
  if (!existsSync(stampPath)) return false;
  if (readFileSync(stampPath, 'utf8').trim() !== FFMPEG_PIN.sha256) return false;
  return BINARIES.every((name) => existsSync(join(vendorDir, name)));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** Exported for unit tests. */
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

function extractArchive(archivePath: string, destDir: string): void {
  // Linux GNU tar often cannot read zip; Info-ZIP `unzip` is the reliable path there.
  // Windows 10+ ships bsdtar, which extracts zip via `tar -xf`. Full path: in Git Bash plain `tar`
  // is GNU tar, which takes "C:" for a host name.
  const windowsTar = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
  const attempts =
    process.platform === 'win32'
      ? ([[windowsTar, ['-xf', archivePath, '-C', destDir]]] as const)
      : ([
          ['unzip', ['-o', '-q', archivePath, '-d', destDir]],
          ['tar', ['-xf', archivePath, '-C', destDir]],
        ] as const);

  const errors: string[] = [];
  for (const [cmd, args] of attempts) {
    const result = spawnSync(cmd, [...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    if (result.status === 0) return;
    errors.push(`${cmd}: ${result.stderr || result.stdout || `exit ${String(result.status)}`}`);
  }
  throw new Error(`Archive extract failed:\n${errors.join('\n')}`);
}

function findFile(root: string, name: string): string | null {
  for (const entry of readdirSync(root)) {
    const path = join(root, entry);
    if (statSync(path).isDirectory()) {
      const nested = findFile(path, name);
      if (nested !== null) return nested;
    } else if (entry === name) {
      return path;
    }
  }
  return null;
}

function findBinDir(extractRoot: string): string {
  // BtbN layout: <archive-stem>/bin/ffmpeg.exe
  const ffmpegExe = findFile(extractRoot, 'ffmpeg.exe');
  if (ffmpegExe === null) throw new Error('ffmpeg.exe not found inside archive');
  return dirname(ffmpegExe);
}

async function main(): Promise<void> {
  if (alreadyFetched()) {
    console.log(`✓ vendor/ffmpeg already at ${FFMPEG_PIN.sha256.slice(0, 12)}…`);
    return;
  }

  mkdirSync(vendorDir, { recursive: true });
  const workDir = mkdtempSync(join(tmpdir(), 'ofa-ffmpeg-'));
  const archivePath = join(workDir, FFMPEG_PIN.archiveName);

  try {
    console.log(`Downloading ${FFMPEG_PIN.archiveName}…`);
    await download(FFMPEG_PIN.url, archivePath);

    const digest = sha256File(archivePath);
    if (digest !== FFMPEG_PIN.sha256) {
      throw new Error(
        `SHA-256 mismatch for ${FFMPEG_PIN.archiveName}\n  expected: ${FFMPEG_PIN.sha256}\n  actual:   ${digest}`,
      );
    }
    console.log('✓ SHA-256 verified');

    const extractDir = join(workDir, 'extract');
    mkdirSync(extractDir);
    extractArchive(archivePath, extractDir);

    const binDir = findBinDir(extractDir);
    for (const name of BINARIES) {
      const from = join(binDir, name);
      if (!existsSync(from)) throw new Error(`Missing ${name} in archive bin/`);
      // Always copy+unlink: Windows CI often has Temp on C: and the workspace on D:
      // (`rename` then fails with EXDEV).
      const to = join(vendorDir, name);
      copyFileSync(from, to);
      unlinkSync(from);
    }

    writeFileSync(stampPath, `${FFMPEG_PIN.sha256}\n`, 'utf8');
    writeFileSync(
      join(vendorDir, 'VERSION.txt'),
      [
        `version=${FFMPEG_PIN.version}`,
        `releaseTag=${FFMPEG_PIN.releaseTag}`,
        `license=${FFMPEG_PIN.license}`,
        `url=${FFMPEG_PIN.url}`,
        `sha256=${FFMPEG_PIN.sha256}`,
        '',
      ].join('\n'),
      'utf8',
    );
    console.log(`✓ Installed ffmpeg + ffprobe → ${vendorDir}`);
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
