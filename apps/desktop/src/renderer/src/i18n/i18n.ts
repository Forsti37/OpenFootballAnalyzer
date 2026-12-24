// SPDX-License-Identifier: GPL-3.0-only
import type { Language } from '@ofa/ipc';
import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import de from './locales/de/common.json';
import en from './locales/en/common.json';

export const defaultNS = 'common';
export const resources = { de: { common: de }, en: { common: en } } as const;

export async function initI18n(language: Language): Promise<void> {
  await i18next.use(initReactI18next).init({
    lng: language,
    fallbackLng: 'en',
    defaultNS,
    resources,
    // React already escapes output.
    interpolation: { escapeValue: false },
    returnNull: false,
  });
  document.documentElement.lang = language;
}

export async function changeLanguage(language: Language): Promise<void> {
  await i18next.changeLanguage(language);
  document.documentElement.lang = language;
}
