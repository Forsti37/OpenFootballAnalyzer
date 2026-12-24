// SPDX-License-Identifier: GPL-3.0-only
// Typed translation keys: t('settings.title') is checked at compile time.
import 'i18next';
import type { defaultNS, resources } from './i18n';

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: typeof defaultNS;
    resources: (typeof resources)['en'];
  }
}
