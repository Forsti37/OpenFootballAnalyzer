// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import {
  findDisallowed,
  findUndocumented,
  flattenReport,
  isLicenseAllowed,
} from './license-policy.ts';

describe('isLicenseAllowed', () => {
  it('accepts permissive and GPL-compatible licenses', () => {
    for (const license of ['MIT', 'Apache-2.0', 'ISC', 'BSD-3-Clause', 'OFL-1.1', 'MPL-2.0']) {
      expect(isLicenseAllowed(license)).toBe(true);
    }
  });

  it('rejects AGPL, non-commercial and unknown licenses', () => {
    for (const license of ['AGPL-3.0-only', 'CC-BY-NC-4.0', 'SSPL-1.0', 'UNKNOWN', '']) {
      expect(isLicenseAllowed(license)).toBe(false);
    }
  });

  it('evaluates OR / AND expressions', () => {
    expect(isLicenseAllowed('(MIT OR AGPL-3.0-only)')).toBe(true);
    expect(isLicenseAllowed('MIT AND AGPL-3.0-only')).toBe(false);
    expect(isLicenseAllowed('(MIT AND ISC)')).toBe(true);
  });

  it('respects grouping in compound expressions', () => {
    expect(isLicenseAllowed('(MIT OR ISC) AND (ISC OR AGPL-3.0-only)')).toBe(true);
    expect(isLicenseAllowed('(MIT OR ISC) AND (SSPL-1.0 OR AGPL-3.0-only)')).toBe(false);
  });

  it('judges WITH exceptions by their base license', () => {
    expect(isLicenseAllowed('Apache-2.0 WITH LLVM-exception')).toBe(true);
    expect(isLicenseAllowed('AGPL-3.0-only WITH Classpath-exception-2.0')).toBe(false);
  });

  it('maps the deprecated "+" suffix to -or-later', () => {
    expect(isLicenseAllowed('GPL-2.0+')).toBe(true);
    expect(isLicenseAllowed('GPL-2.0-only')).toBe(false);
  });
});

describe('report helpers', () => {
  it('flags disallowed packages from a pnpm report', () => {
    const packages = flattenReport({
      MIT: [{ name: 'react', versions: ['19.3.1'] }],
      'AGPL-3.0-only': [{ name: 'ultralytics', versions: ['1.0.0'] }],
    });
    expect(findDisallowed(packages)).toEqual([{ name: 'ultralytics', license: 'AGPL-3.0-only' }]);
  });

  it('finds direct dependencies missing from THIRD_PARTY.md', () => {
    const md = '| `react` | MIT | UI |\n| `zod` | MIT | validation |';
    expect(findUndocumented(['react', 'zod', 'i18next'], md)).toEqual(['i18next']);
  });
});
