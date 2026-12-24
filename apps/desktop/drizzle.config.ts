// SPDX-License-Identifier: GPL-3.0-only
import { defineConfig } from 'drizzle-kit';

// Migrations are forward-only and committed; never edit a generated migration (CONTRIBUTING.md).
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/main/db/schema.ts',
  out: './src/main/db/migrations',
});
