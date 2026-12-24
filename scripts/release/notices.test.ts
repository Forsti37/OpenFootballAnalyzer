// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { buildNotices, isLicenseFile } from './notices.ts';

describe('licence notices', () => {
  it('recognises the usual licence file names only', () => {
    for (const name of ['LICENSE', 'license.md', 'LICENCE.txt', 'COPYING', 'NOTICE', 'LICENSE-MIT'])
      expect(isLicenseFile(name)).toBe(true);
    for (const name of ['README.md', 'licenses.js', 'package.json'])
      expect(isLicenseFile(name)).toBe(false);
  });

  it('lists packages sorted, with their own or the standard text, never without one', () => {
    const packages = [
      { name: 'zod', version: '4.0.0', license: 'MIT', texts: [] },
      { name: 'clsx', version: '2.0.0', license: 'MIT', texts: ['MIT License\r\nCopyright X\r\n'] },
    ];
    const text = buildNotices(packages, { MIT: 'Standard MIT text' });
    expect(text.indexOf('clsx 2.0.0')).toBeLessThan(text.indexOf('zod 4.0.0'));
    expect(text).toContain('MIT License\nCopyright X');
    expect(text).toContain('Copyright (c) the authors of zod\n\nStandard MIT text');
    expect(() => buildNotices(packages, {})).toThrow('zod');
  });
});
