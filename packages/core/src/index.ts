// SPDX-License-Identifier: GPL-3.0-only
// @ofa/core — Pure domain logic: models, time math, tag logic, filters (no Electron, no DOM).
export const PACKAGE_NAME = '@ofa/core';

export type { Player } from './player';
export {
  POSITIONS,
  foldDiacritics,
  isPosition,
  normalisePositionKey,
  parsePositionField,
  parsePositionLabel,
  type Position,
} from './player';
export * from './project/project-layout';
export * from './project/project-lock';
export * from './keymap/index';
export * from './tag/index';
export * from './time/index';
export * from './history/index';
export * from './timeline/index';
export * from './pitch/index';
export * from './stats/index';
export * from './source/youtube-url';
export * from './live/stream-url';
export * from './live/hls-playlist';
export * from './live/dvr';
export * from './live/local-playlist';
export * from './live/reconnect';
export * from './live/angle-offset';
export * from './match/milestones';
export * from './match/clock';
