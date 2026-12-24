// SPDX-License-Identifier: GPL-3.0-only
// TAG-5 zone names ("Angriffsdrittel · linker Halbraum") for the mini pitch and filter bar.
import { zoneParts, type PitchChannel, type PitchPos, type PitchThird } from '@ofa/core';
import { useTranslation } from 'react-i18next';

export const THIRD_LABEL = {
  defensive: 'pitch.thirds.defensive',
  middle: 'pitch.thirds.middle',
  attacking: 'pitch.thirds.attacking',
} as const satisfies Record<PitchThird, string>;

export const CHANNEL_LABEL = {
  leftWing: 'pitch.channels.leftWing',
  leftHalf: 'pitch.channels.leftHalf',
  centre: 'pitch.channels.centre',
  rightHalf: 'pitch.channels.rightHalf',
  rightWing: 'pitch.channels.rightWing',
} as const satisfies Record<PitchChannel, string>;

export function useZoneLabel(): (pos: PitchPos) => string {
  const { t } = useTranslation();
  return (pos) => {
    const { third, channel } = zoneParts(pos);
    return `${t(THIRD_LABEL[third])} · ${t(CHANNEL_LABEL[channel])}`;
  };
}
