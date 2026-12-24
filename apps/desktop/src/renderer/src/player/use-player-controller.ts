// SPDX-License-Identifier: GPL-3.0-only
import { useContext } from 'react';
import {
  PlayerContext,
  PlayerSeekContext,
  type PlayerControllerValue,
  type PlayerSeekValue,
} from './player-context';

export type { PlayerControllerValue };

export function usePlayerController(): PlayerControllerValue {
  const value = useContext(PlayerContext);
  if (!value) throw new Error('usePlayerController requires PlayerProvider');
  return value;
}

export function usePlayerSeek(): PlayerSeekValue {
  const value = useContext(PlayerSeekContext);
  if (!value) throw new Error('usePlayerSeek requires PlayerProvider');
  return value;
}
