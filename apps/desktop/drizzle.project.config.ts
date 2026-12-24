// SPDX-License-Identifier: GPL-3.0-only
import { defineConfig } from 'drizzle-kit';

// Project databases (project.sqlite in every .ofa folder) have their own migration history.
// Forward-only and committed; never edit a generated migration (CONTRIBUTING.md).
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/main/project/project-schema.ts',
  out: './src/main/project/migrations',
});
