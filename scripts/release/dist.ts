// SPDX-License-Identifier: GPL-3.0-only
// `pnpm dist` — builds the MSI into apps/desktop/release. Publishes nothing.
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { buildNotices, isLicenseFile, type NoticePackage } from './notices.ts';

const root = join(import.meta.dirname, '..', '..');
const desktop = join(root, 'apps', 'desktop');

function run(command: string, cwd: string): void {
  // Released builds carry no Google client: every user enters their own (M7 decision). Set here so
  // that a developer's .env.local can never end up in an installer; the environment wins over it.
  const env = {
    ...process.env,
    MAIN_VITE_GOOGLE_CLIENT_ID: '',
    MAIN_VITE_GOOGLE_CLIENT_SECRET: '',
  };
  execSync(command, { cwd, stdio: 'inherit', env });
}

type LicenseReport = Record<string, { name: string; versions: string[]; paths: string[] }[]>;

function shippedPackages(): NoticePackage[] {
  const report = JSON.parse(
    execSync('pnpm -r licenses list --json --prod', {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    }),
  ) as LicenseReport;
  return Object.entries(report).flatMap(([license, packages]) =>
    packages.flatMap(({ name, versions, paths }) =>
      paths.map((path, index) => ({
        name,
        version: versions[index] ?? '',
        license,
        texts: readdirSync(path)
          .filter(isLicenseFile)
          .map((file) => readFileSync(join(path, file), 'utf8')),
      })),
    ),
  );
}

for (const [file, command] of [
  ['vendor/ffmpeg/ffmpeg.exe', 'pnpm ffmpeg:fetch'],
  ['vendor/ffmpeg/ffprobe.exe', 'pnpm ffmpeg:fetch'],
  ['vendor/yt-dlp/yt-dlp.exe', 'pnpm ytdlp:fetch'],
  ['vendor/yt-dlp/THIRD_PARTY_LICENSES.txt', 'pnpm ytdlp:fetch'],
] as const) {
  if (!existsSync(join(root, file))) {
    console.error(`✗ ${file} is missing. Run: ${command}`);
    process.exit(1);
  }
}

const build = join(desktop, 'build');
mkdirSync(build, { recursive: true });
const standardText = (id: string): string =>
  readFileSync(join(import.meta.dirname, 'license-texts', `${id}.txt`), 'utf8');
writeFileSync(
  join(build, 'npm-licenses.txt'),
  buildNotices(shippedPackages(), {
    MIT: standardText('MIT'),
    'Apache-2.0': standardText('Apache-2.0'),
  }),
);

rmSync(join(desktop, 'out'), { recursive: true, force: true });
run('pnpm exec electron-vite build', desktop);
// CI also builds a "next version" to test the upgrade of an installed app.
const { 'app-version': version } = parseArgs({
  options: { 'app-version': { type: 'string' } },
}).values;
if (version !== undefined && !/^\d+\.\d+\.\d+$/.test(version)) {
  // An MSI version has numbers only; "1.0.0-beta" would silently become 1.0.0.
  console.error(`✗ "${version}" is not a version like 1.2.3`);
  process.exit(1);
}
// That one is never shipped, so it skips the slow compression.
const override =
  version === undefined ? '' : ` -c.extraMetadata.version=${version} -c.compression=store`;
run(`pnpm exec electron-builder --win msi --x64 --publish never${override}`, desktop);
