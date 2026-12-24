// SPDX-License-Identifier: GPL-3.0-only
// `pnpm test:installed` — installs, upgrades and removes the real MSI. See the spec for the rules.
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e-installed',
  timeout: 360_000,
  workers: 1,
  reporter: process.env.CI ? [['github'], ['list', { printSteps: true }]] : 'list',
});
