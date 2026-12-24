// SPDX-License-Identifier: GPL-3.0-only
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';
import type { Plugin } from 'vite';

// Workspace packages export TypeScript sources, so they must be bundled, not require()d at runtime.
// Sandboxed preload cannot resolve node_modules for transitive deps either — bundle zod with ipc.
const bundledWorkspacePackages = ['@ofa/core', '@ofa/ipc', '@ofa/interop', 'zod'];

// Source folder → folder next to the main bundle (main resolves them via __dirname).
const MIGRATION_DIRS = {
  migrations: resolve(__dirname, 'src/main/db/migrations'),
  'project-migrations': resolve(__dirname, 'src/main/project/migrations'),
};

function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? listFiles(path) : [path];
  });
}

/** Ships Drizzle's SQL migrations next to the main bundle (out/main/{migrations,project-migrations}). */
function copyMigrations(): Plugin {
  return {
    name: 'ofa-copy-migrations',
    generateBundle() {
      for (const [target, sourceDir] of Object.entries(MIGRATION_DIRS)) {
        for (const file of listFiles(sourceDir)) {
          this.emitFile({
            type: 'asset',
            fileName: join(target, relative(sourceDir, file)).replaceAll('\\', '/'),
            source: readFileSync(file),
          });
        }
      }
    },
  };
}

/** The empty page of the hidden capture window (SRC-5), loaded from next to the main bundle. */
function copyCapturePage(): Plugin {
  return {
    name: 'ofa-copy-capture-page',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'capture.html',
        source: readFileSync(resolve(__dirname, 'src/preload-capture/capture.html')),
      });
    },
  };
}

export default defineConfig({
  main: {
    plugins: [copyMigrations(), copyCapturePage()],
    build: { externalizeDeps: { exclude: bundledWorkspacePackages } },
  },
  preload: {
    build: {
      externalizeDeps: { exclude: bundledWorkspacePackages },
      rolldownOptions: {
        // Two independent preloads. They must not share code: a sandboxed preload cannot load chunks.
        input: {
          index: resolve(__dirname, 'src/preload/index.ts'),
          capture: resolve(__dirname, 'src/preload-capture/capture.ts'),
        },
      },
    },
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    plugins: [react(), tailwindcss()],
  },
});
