#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
/**
 * Downloads the pinned mediamtx Windows build into vendor/mediamtx/ (gitignored).
 * TEST-ONLY: used by the RTSP e2e test, never bundled. Verifies SHA-256 before extracting.
 *
 * Usage: node scripts/mediamtx/fetch-mediamtx.mjs
 */
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PIN = {
  version: 'v1.22.1',
  archiveName: 'mediamtx_v1.22.1_windows_amd64.zip',
  url: 'https://github.com/bluenviron/mediamtx/releases/download/v1.22.1/mediamtx_v1.22.1_windows_amd64.zip',
  sha256: '6e089bab90e6bc95ac1493665935c27c6f0c317df085785f14ed704c366b80a2',
};
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const vendorDir = join(repoRoot, 'vendor', 'mediamtx');
const stampPath = join(vendorDir, '.pin-sha256');
const exePath = join(vendorDir, 'mediamtx.exe');

if (
  existsSync(exePath) &&
  existsSync(stampPath) &&
  readFileSync(stampPath, 'utf8').trim() === PIN.sha256
) {
  console.log(`vendor/mediamtx already at ${PIN.version}`);
  process.exit(0);
}

mkdirSync(vendorDir, { recursive: true });
const workDir = mkdtempSync(join(tmpdir(), 'ofa-mediamtx-'));
try {
  const archive = join(workDir, PIN.archiveName);
  let lastError;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const response = await fetch(PIN.url, { redirect: 'follow' });
      if (!response.ok) throw new Error(`HTTP ${String(response.status)} fetching ${PIN.url}`);
      writeFileSync(archive, Buffer.from(await response.arrayBuffer()));
      lastError = undefined;
      break;
    } catch (error) {
      lastError = error;
      console.warn(`Download attempt ${String(attempt)}/5 failed: ${String(error)}`);
      await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** (attempt - 1)));
    }
  }
  if (lastError) throw lastError;
  const digest = createHash('sha256').update(readFileSync(archive)).digest('hex');
  if (digest !== PIN.sha256) {
    throw new Error(`SHA-256 mismatch\n  expected: ${PIN.sha256}\n  actual:   ${digest}`);
  }
  console.log('SHA-256 verified');
  const extractDir = join(workDir, 'x');
  mkdirSync(extractDir);
  // Windows 10+ ships bsdtar (reads zip); use it explicitly, Git Bash's GNU tar cannot.
  const tarBinary =
    process.platform === 'win32'
      ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
      : 'tar';
  const result = spawnSync(tarBinary, ['-xf', archive, '-C', extractDir], { stdio: 'inherit' });
  if (result.status !== 0) throw new Error('Archive extract failed');
  copyFileSync(join(extractDir, 'mediamtx.exe'), exePath);
  writeFileSync(stampPath, `${PIN.sha256}\n`, 'utf8');
  writeFileSync(
    join(vendorDir, 'VERSION.txt'),
    `version=${PIN.version}\nlicense=MIT\nurl=${PIN.url}\nsha256=${PIN.sha256}\n`,
    'utf8',
  );
  console.log(`Installed mediamtx -> ${vendorDir}`);
} finally {
  rmSync(workDir, { recursive: true, force: true });
}
