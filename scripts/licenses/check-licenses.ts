// SPDX-License-Identifier: GPL-3.0-only
// `pnpm licenses:check` — fails if a shipped dependency has a disallowed license or a direct
// runtime dependency is missing from docs/THIRD_PARTY.md. Runs in CI.
import { execSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  findDisallowed,
  findUndocumented,
  flattenReport,
  type PnpmLicenseReport,
} from './license-policy.ts';

const root = join(import.meta.dirname, '..', '..');

// Shipped in the installer although declared as devDependencies (bundled at build time).
const ALWAYS_DOCUMENTED = ['electron'];

function directRuntimeDependencies(): string[] {
  const manifests = ['apps', 'packages'].flatMap((group) =>
    readdirSync(join(root, group)).map((name) => join(root, group, name, 'package.json')),
  );
  const names = new Set(ALWAYS_DOCUMENTED);
  for (const manifest of manifests) {
    const pkg = JSON.parse(readFileSync(manifest, 'utf8')) as {
      dependencies?: Record<string, string>;
    };
    for (const [name, version] of Object.entries(pkg.dependencies ?? {})) {
      if (!version.startsWith('workspace:')) names.add(name);
    }
  }
  return [...names].sort();
}

function readLicenseReport(): PnpmLicenseReport {
  // The JSON includes paths and descriptions of every package: allow far more than the 1 MB default.
  const output = execSync('pnpm -r licenses list --json --prod', {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  }).trim();
  // pnpm prints plain text instead of JSON when there is nothing to list.
  if (output === '' || output.startsWith('No licenses')) return {};
  // Anything else that is not JSON throws: a garbled report must fail the check, not pass it.
  return JSON.parse(output) as PnpmLicenseReport;
}

const report = readLicenseReport();

const disallowed = findDisallowed(flattenReport(report));
const undocumented = findUndocumented(
  directRuntimeDependencies(),
  readFileSync(join(root, 'docs', 'THIRD_PARTY.md'), 'utf8'),
);

for (const pkg of disallowed) console.error(`✗ ${pkg.name}: license "${pkg.license}" not allowed`);
for (const name of undocumented) console.error(`✗ ${name}: missing in docs/THIRD_PARTY.md`);

if (disallowed.length > 0 || undocumented.length > 0) process.exit(1);
console.log(`✓ ${String(flattenReport(report).length)} production packages, licenses OK`);
