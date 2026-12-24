// SPDX-License-Identifier: GPL-3.0-only
import type { ProjectError } from '@ofa/ipc';

/** i18n key per error, so tests can check every code has a message in de and en. */
export const PROJECT_ERROR_KEYS = {
  invalid_name: 'project.errors.invalid_name',
  exists: 'project.errors.exists',
  not_found: 'project.errors.not_found',
  not_a_project: 'project.errors.not_a_project',
  failed: 'project.errors.failed',
} as const satisfies Record<ProjectError, string>;
