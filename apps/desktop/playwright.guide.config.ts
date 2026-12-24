// SPDX-License-Identifier: GPL-3.0-only
// `pnpm guide:screenshots` — takes the pictures of docs/guide again. Not part of the tests.
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e-guide',
  timeout: 120_000,
  workers: 2,
  fullyParallel: true,
  reporter: 'list',
});
