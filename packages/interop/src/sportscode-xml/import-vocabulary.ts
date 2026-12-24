// SPDX-License-Identifier: GPL-3.0-only
// Reverse lookups for the fixed de/en wording written by the exporter (vocabulary.ts), so the
// importer can map our own label groups back to rating / zone / note / players / links.
import { PITCH_CHANNELS, PITCH_THIRDS, type PitchChannel, type PitchThird } from '@ofa/core';
import { SPORTSCODE_LANGUAGES, VOCABULARY } from './vocabulary';

export type OwnGroup = 'players' | 'rating' | 'zone' | 'leadsTo' | 'note';
export type Rating = 'good' | 'neutral' | 'bad';

/** Case-insensitive comparison key (both languages, locale independent). */
export function foldKey(value: string): string {
  return value.trim().toLowerCase();
}

function build<T>(entries: (lang: (typeof SPORTSCODE_LANGUAGES)[number]) => [string, T][]) {
  const map = new Map<string, T>();
  for (const lang of SPORTSCODE_LANGUAGES) {
    for (const [word, value] of entries(lang)) map.set(foldKey(word), value);
  }
  return map;
}

const GROUP_KEYS: OwnGroup[] = ['players', 'rating', 'zone', 'leadsTo', 'note'];

export const OWN_GROUPS = build<OwnGroup>((lang) =>
  GROUP_KEYS.map((key): [string, OwnGroup] => [VOCABULARY[lang][key], key]),
);

export const RATING_WORDS = build<Rating>((lang) =>
  (['good', 'neutral', 'bad'] as const).map((r): [string, Rating] => [
    VOCABULARY[lang].ratings[r],
    r,
  ]),
);

const THIRD_WORDS = build<PitchThird>((lang) =>
  PITCH_THIRDS.map((t): [string, PitchThird] => [VOCABULARY[lang].thirds[t], t]),
);
const CHANNEL_WORDS = build<PitchChannel>((lang) =>
  PITCH_CHANNELS.map((c): [string, PitchChannel] => [VOCABULARY[lang].channels[c], c]),
);

/** Parses "Angriffsdrittel · linker Flügel" (either language) to the centre of that zone cell. */
export function zoneCentre(text: string): { x: number; y: number } | null {
  const parts = text.split('·');
  if (parts.length !== 2) return null;
  const third = THIRD_WORDS.get(foldKey(parts[0] ?? ''));
  const channel = CHANNEL_WORDS.get(foldKey(parts[1] ?? ''));
  if (!third || !channel) return null;
  const x = (PITCH_THIRDS.indexOf(third) + 0.5) / PITCH_THIRDS.length;
  const y = (PITCH_CHANNELS.indexOf(channel) + 0.5) / PITCH_CHANNELS.length;
  return { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 };
}
