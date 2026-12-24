// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { PACKAGE_NAME } from './index';

// Smoke test: keeps the package wired into the test run until real logic lands.
describe('@ofa/core', () => {
  it('exports its package name', () => {
    expect(PACKAGE_NAME).toBe('@ofa/core');
  });
});
