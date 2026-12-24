// SPDX-License-Identifier: GPL-3.0-only
import type { TemplateError } from '@ofa/ipc';

export const TEMPLATE_ERROR_KEYS: Record<TemplateError, `tag.errors.${TemplateError}`> = {
  invalid: 'tag.errors.invalid',
  not_found: 'tag.errors.not_found',
  builtin_delete: 'tag.errors.builtin_delete',
  no_project: 'tag.errors.no_project',
  read_only: 'tag.errors.read_only',
  failed: 'tag.errors.failed',
};
