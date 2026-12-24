// SPDX-License-Identifier: GPL-3.0-only
// Fake yt-dlp for e2e: copies the fixture MP4 to the -o path and prints progress lines.
import { copyFileSync } from 'node:fs';

const args = process.argv.slice(2);
const outIndex = args.indexOf('-o');
const output = outIndex >= 0 ? args[outIndex + 1] : undefined;
const fixture = process.env.OFA_E2E_YTDLP_FIXTURE;
if (!output || !fixture) {
  console.error('fake yt-dlp needs -o and OFA_E2E_YTDLP_FIXTURE');
  process.exit(1);
}
console.log('download:  10.0%');
console.log('download:  55.0%');
copyFileSync(fixture, output);
console.log('download: 100.0%');
