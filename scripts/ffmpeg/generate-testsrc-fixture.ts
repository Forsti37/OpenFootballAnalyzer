#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
/**
 * Regenerates apps/desktop/test/fixtures/testsrc-5s.mp4 (5 s H.264/AAC @ 25 fps).
 * Uses system ffmpeg (or FFMPEG env). The committed fixture is the source of truth for tests.
 *
 * Usage: node scripts/ffmpeg/generate-testsrc-fixture.ts
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const outPath = join(repoRoot, 'apps', 'desktop', 'test', 'fixtures', 'testsrc-5s.mp4');
const ffmpeg = process.env.FFMPEG ?? 'ffmpeg';

mkdirSync(dirname(outPath), { recursive: true });

const args = [
  '-y',
  '-hide_banner',
  '-loglevel',
  'error',
  '-f',
  'lavfi',
  '-i',
  'testsrc=duration=5:size=320x240:rate=25',
  '-f',
  'lavfi',
  '-i',
  'sine=frequency=440:duration=5',
  '-c:v',
  'libx264',
  '-pix_fmt',
  'yuv420p',
  '-preset',
  'ultrafast',
  '-crf',
  '28',
  '-c:a',
  'aac',
  '-b:a',
  '64k',
  '-shortest',
  outPath,
];

const result = spawnSync(ffmpeg, args, { stdio: 'inherit' });
if (result.status !== 0) {
  console.error(`ffmpeg failed with exit ${String(result.status)}`);
  process.exit(result.status ?? 1);
}
console.log(`✓ Wrote ${outPath}`);
