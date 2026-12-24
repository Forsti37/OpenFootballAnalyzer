// SPDX-License-Identifier: GPL-3.0-only
import type { LibraryError } from '@ofa/ipc';

/** i18n key per error, so tests can check every code has a message in de and en. */
export const LIBRARY_ERROR_KEYS = {
  not_found: 'library.errors.not_found',
  invalid: 'library.errors.invalid',
  not_own_team: 'library.errors.not_own_team',
  not_opponent: 'library.errors.not_opponent',
  has_dependencies: 'library.errors.has_dependencies',
  failed: 'library.errors.failed',
} as const satisfies Record<LibraryError, string>;
