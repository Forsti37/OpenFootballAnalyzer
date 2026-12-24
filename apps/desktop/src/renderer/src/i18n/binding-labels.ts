// SPDX-License-Identifier: GPL-3.0-only
// Names of the keys in the app language ("Strg" for Ctrl), for `formatBindingLabel`.
import type { BindingLabels } from '@ofa/core';
import type { TFunction } from 'i18next';

export function bindingLabels(t: TFunction): BindingLabels {
  return t('keymap.binding', { returnObjects: true });
}
