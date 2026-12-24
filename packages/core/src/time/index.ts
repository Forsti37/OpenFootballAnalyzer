// SPDX-License-Identifier: GPL-3.0-only
export {
  angleCovers,
  masterSpanMs,
  masterToSourceMs,
  offsetFromSameMoment,
  sourceToMasterMs,
  type AngleTiming,
} from './angle-time';
export { followAction, type FollowAction } from './follow';
export {
  SHUTTLE_RATES,
  clampMediaMs,
  formatTimecode,
  frameDurationMs,
  frameIndexAt,
  parseClockInput,
  frameStepMs,
  needsCodecWarning,
  nextShuttleRate,
  seekByFrames,
  seekByMs,
  type RationalFps,
  type ShuttleRate,
} from './timecode';
