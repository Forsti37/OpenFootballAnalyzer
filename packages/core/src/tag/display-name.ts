// SPDX-License-Identifier: GPL-3.0-only
import type { LocalizedName } from './schema';

/** Pick the UI language from a bilingual template name (falls back to de, then en). */
export function pickLocalizedName(
  name: LocalizedName,
  language: string | null | undefined,
): string {
  const lang = (language ?? 'de').toLowerCase();
  if (lang.startsWith('en')) return name.en;
  return name.de;
}
