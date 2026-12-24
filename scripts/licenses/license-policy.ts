// SPDX-License-Identifier: GPL-3.0-only
// License policy for shipped (production) dependencies — CONTRIBUTING.md.
import parse from 'spdx-expression-parse';

/** Compatible with GPL-3.0-only distribution. OFL-1.1 covers the bundled IBM Plex fonts. */
export const ALLOWED_LICENSES: ReadonlySet<string> = new Set([
  'MIT',
  'ISC',
  '0BSD',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'Apache-2.0',
  'MPL-2.0',
  'LGPL-2.1-only',
  'LGPL-2.1-or-later',
  'LGPL-3.0-only',
  'LGPL-3.0-or-later',
  'GPL-2.0-or-later',
  'GPL-3.0-only',
  'GPL-3.0-or-later',
  'OFL-1.1',
  'CC0-1.0',
  'Unlicense',
  'BlueOak-1.0.0',
  'MIT-0',
  'Zlib',
  'BSD-3-Clause-Clear',
  'Python-2.0',
  'Artistic-2.0',
  'CC-BY-4.0',
  'WTFPL',
]);

function isAllowedNode(node: parse.Info): boolean {
  if ('conjunction' in node) {
    return node.conjunction === 'or'
      ? isAllowedNode(node.left) || isAllowedNode(node.right)
      : isAllowedNode(node.left) && isAllowedNode(node.right);
  }
  // "WITH <exception>" only adds permissions, so the base license decides.
  // Deprecated "GPL-2.0+" style: accept if the license or its "-or-later" form is allowed.
  return (
    ALLOWED_LICENSES.has(node.license) ||
    (node.plus === true && ALLOWED_LICENSES.has(`${node.license}-or-later`))
  );
}

/**
 * Evaluates an SPDX expression such as "(MIT OR Apache-2.0) AND ISC" with a real SPDX parser.
 * OR: one allowed alternative suffices. AND: all parts must be allowed.
 * Unparseable strings ("UNKNOWN", "SEE LICENSE IN …") are rejected and need a manual look.
 */
export function isLicenseAllowed(expression: string): boolean {
  try {
    return isAllowedNode(parse(expression.trim()));
  } catch {
    return false;
  }
}

export interface PackageLicense {
  name: string;
  license: string;
}

/** Shape of `pnpm licenses list --json`: license → packages. */
export type PnpmLicenseReport = Record<string, { name: string; versions: string[] }[]>;

export function flattenReport(report: PnpmLicenseReport): PackageLicense[] {
  return Object.entries(report).flatMap(([license, packages]) =>
    packages.map((pkg) => ({ name: pkg.name, license })),
  );
}

export function findDisallowed(packages: readonly PackageLicense[]): PackageLicense[] {
  return packages.filter((pkg) => !isLicenseAllowed(pkg.license));
}

/** Direct runtime dependencies that THIRD_PARTY.md does not mention by name. */
export function findUndocumented(
  directDependencies: readonly string[],
  thirdPartyMd: string,
): string[] {
  return directDependencies.filter((name) => !thirdPartyMd.includes(`\`${name}\``));
}
