// SPDX-License-Identifier: GPL-3.0-only
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { builtinModules } from 'node:module';
import { ofaPlugin } from './scripts/eslint/spdx-header.ts';

// Bare builtin specifiers (`fs`, `path/posix`, …) in addition to the `node:` prefix.
const nodeBuiltins = builtinModules.flatMap((name) => [name, `${name}/*`]);

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/out/**',
      '**/dist/**',
      '**/release/**',
      '**/coverage/**',
      '**/test-results/**',
      '**/playwright-report/**',
      // Agent worktrees (Claude Code sessions) are other checkouts, not part of this one.
      '.claude/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: {
          // Root-level tool configs are not part of any package tsconfig.
          allowDefaultProject: ['*.mjs', '*.ts'],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
    },
  },
  {
    files: ['**/*.mjs'],
    ...tseslint.configs.disableTypeChecked,
  },
  {
    // CONTRIBUTING.md: every source file carries the GPL-3.0-only SPDX header.
    files: ['**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}'],
    plugins: { ofa: ofaPlugin },
    rules: { 'ofa/spdx-header': 'error' },
  },
  {
    files: [
      'apps/desktop/src/main/**',
      'apps/desktop/src/preload/**',
      'apps/desktop/e2e/**/*.mjs',
      'scripts/**',
      '**/*.config.*',
    ],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['apps/desktop/src/renderer/**/*.tsx', 'packages/ui/src/**/*.tsx'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
    },
  },
  {
    // Architecture guard (CONTRIBUTING.md): core and interop stay framework-free.
    files: ['packages/core/src/**', 'packages/interop/src/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['electron', 'react', 'react-dom', 'node:*', ...nodeBuiltins],
              message: 'core/interop must stay framework-free.',
            },
          ],
        },
      ],
    },
  },
  {
    // UI talks to Node only through window.ofa (preload).
    files: ['apps/desktop/src/renderer/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['electron', 'node:*', ...nodeBuiltins],
              message: 'Use window.ofa.* from preload.',
            },
          ],
        },
      ],
    },
  },
  prettier,
);
