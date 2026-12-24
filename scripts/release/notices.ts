// SPDX-License-Identifier: GPL-3.0-only
// Builds the text file with the licences of all npm packages shipped in the installer. MIT, BSD and
// Apache-2.0 all require their text to travel with the binaries. Pure: files are passed in.

export interface NoticePackage {
  name: string;
  version: string;
  license: string;
  /** Content of the package's licence files; empty when it ships none. */
  texts: string[];
}

const RULE = '-'.repeat(78);

export function isLicenseFile(fileName: string): boolean {
  return /^(licen[cs]e|copying|notice)([-._].*)?$/i.test(fileName);
}

/**
 * Some packages name their licence but forget its text. `standardTexts` (by SPDX id) fills in;
 * a licence without one throws, so that nothing ships without its text unnoticed.
 */
export function buildNotices(
  packages: readonly NoticePackage[],
  standardTexts: Readonly<Record<string, string>>,
): string {
  const sections = [...packages]
    .sort((a, b) => a.name.localeCompare(b.name, 'en') || a.version.localeCompare(b.version, 'en'))
    .map(({ name, version, license, texts }) => {
      const body = texts.map((text) => text.replaceAll('\r\n', '\n').trim()).filter(Boolean);
      if (body.length === 0) {
        const standard = standardTexts[license];
        if (standard === undefined) throw new Error(`No licence text for ${name} (${license})`);
        body.push(`Copyright (c) the authors of ${name}\n\n${standard.trim()}`);
      }
      const shown = body.join('\n\n');
      return `${RULE}\n${name} ${version}\nLicense: ${license}\n\n${shown}\n`;
    });
  return `npm packages shipped with OpenFootballAnalyzer\n\n${sections.join('\n')}`;
}
