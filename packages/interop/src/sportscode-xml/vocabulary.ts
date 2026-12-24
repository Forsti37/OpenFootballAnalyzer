// SPDX-License-Identifier: GPL-3.0-only
// Fixed de/en wording for exported label groups. Deliberately a table in interop (not i18next)
// so golden files are deterministic. Zone words mirror the renderer's `pitch.*` locale keys.
import type { PitchChannel, PitchThird } from '@ofa/core';

export const SPORTSCODE_LANGUAGES = ['de', 'en'] as const;
export type SportscodeLanguage = (typeof SPORTSCODE_LANGUAGES)[number];

interface Vocabulary {
  players: string;
  rating: string;
  zone: string;
  leadsTo: string;
  note: string;
  ratings: Record<'good' | 'neutral' | 'bad', string>;
  thirds: Record<PitchThird, string>;
  channels: Record<PitchChannel, string>;
}

export const VOCABULARY: Record<SportscodeLanguage, Vocabulary> = {
  de: {
    players: 'Spieler',
    rating: 'Bewertung',
    zone: 'Zone',
    leadsTo: 'führt zu',
    note: 'Notiz',
    ratings: { good: 'gut', neutral: 'neutral', bad: 'schlecht' },
    thirds: { defensive: 'Abwehrdrittel', middle: 'Mitteldrittel', attacking: 'Angriffsdrittel' },
    channels: {
      leftWing: 'linker Flügel',
      leftHalf: 'linker Halbraum',
      centre: 'Zentrum',
      rightHalf: 'rechter Halbraum',
      rightWing: 'rechter Flügel',
    },
  },
  en: {
    players: 'Player',
    rating: 'Rating',
    zone: 'Zone',
    leadsTo: 'leads to',
    note: 'Note',
    ratings: { good: 'good', neutral: 'neutral', bad: 'bad' },
    thirds: { defensive: 'defensive third', middle: 'middle third', attacking: 'attacking third' },
    channels: {
      leftWing: 'left wing',
      leftHalf: 'left half-space',
      centre: 'centre',
      rightHalf: 'right half-space',
      rightWing: 'right wing',
    },
  },
};
