// SPDX-License-Identifier: GPL-3.0-only
import { SUPPORTED_LANGUAGES, type Language } from '@ofa/ipc';

/** SYS-1: an explicit choice wins; otherwise the OS language if supported, else English. */
export function resolveLanguage(setting: Language | null, osLocale: string): Language {
  if (setting !== null) return setting;
  const base = osLocale.toLowerCase().split(/[-_]/)[0];
  return SUPPORTED_LANGUAGES.find((language) => language === base) ?? 'en';
}
