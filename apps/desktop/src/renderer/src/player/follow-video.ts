// SPDX-License-Identifier: GPL-3.0-only
// Keeps one local <video> on another: align view (SYNC-2) and picture-in-picture (SYNC-3).
import { followAction } from '@ofa/core';

/** Frames per measurement. */
const SAMPLE_FRAMES = 7;
/** A start, seek or speed change needs a moment until frames show its real effect. */
const SETTLE_MS = 400;
/** While playing, smaller errors are left to the measurement instead of a visible seek. */
const SEEK_WHILE_PLAYING_MS = 300;
/** First guess how long a seek takes while the leader runs on; then learned from the result. */
const SEEK_LEAD_MS = 80;
const MAX_SEEK_LEAD_MS = 1500;

export interface FollowOptions {
  /** Where the follower belongs when the leader is at `leaderMs`; null = no picture there. */
  toFollowerMs: (leaderMs: number) => number | null;
  /** False while someone else moves the follower. */
  enabled: () => boolean;
  /** Frame length of the follower. */
  frameMs: number;
}

export interface Follow {
  /** Call after anything changed that `toFollowerMs` depends on. */
  sync: () => void;
  /** Lets go of the follower without pausing it. */
  stop: () => void;
}

export function followVideo(
  leader: HTMLVideoElement,
  follower: HTMLVideoElement,
  { toFollowerMs, enabled, frameMs }: FollowOptions,
): Follow {
  let leaderFrame: VideoFrameCallbackMetadata | null = null;
  let errors: number[] = [];
  let measureFrom = 0;
  let pulse: ReturnType<typeof setTimeout> | undefined;
  let seekLeadMs = SEEK_LEAD_MS;
  let afterSeek = false;

  /** Paused, or a stream waiting for data: the follower must not run on alone. */
  const leaderRuns = (): boolean =>
    !leader.paused && leader.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA;

  const settle = (afterMs = 0): void => {
    errors = [];
    measureFrom = performance.now() + afterMs + SETTLE_MS;
  };
  const normalSpeed = (): void => {
    clearTimeout(pulse);
    pulse = undefined;
    if (follower.playbackRate !== leader.playbackRate) follower.playbackRate = leader.playbackRate;
  };
  const followerMs = (): number => follower.currentTime * 1000;
  const target = (): number | null => toFollowerMs(leader.currentTime * 1000);
  /** The file can be a little shorter than its stored length; play() would restart it at 0. */
  const atItsEnd = (ms: number): boolean => follower.ended && ms >= followerMs();

  const sync = (): void => {
    if (!enabled()) return;
    normalSpeed();
    settle();
    // The pitch filter delays speed changes by an unknown time.
    follower.preservesPitch = false;
    afterSeek = false;
    const ms = target();
    if (ms === null) {
      follower.pause();
      return;
    }
    const running = leaderRuns();
    if (!running) follower.pause();
    const finished = atItsEnd(ms);
    const off = Math.abs(followerMs() - ms);
    if (off > (running ? SEEK_WHILE_PLAYING_MS : 1) && !finished) {
      follower.currentTime = ms / 1000;
    }
    if (running && follower.paused && !finished) {
      void follower.play().catch(() => undefined);
    }
  };

  /** The follower's picture can begin or end while the leader plays. */
  const onTime = (): void => {
    if (!enabled() || !leaderRuns()) return;
    const ms = target();
    const shouldRun = ms !== null && !atItsEnd(ms);
    if (shouldRun === follower.paused) sync();
  };

  const onLeaderFrame: VideoFrameRequestCallback = (_now, frame) => {
    leaderFrame = frame;
    leaderHandle = leader.requestVideoFrameCallback(onLeaderFrame);
  };
  const onFollowerFrame: VideoFrameRequestCallback = (now, frame) => {
    followerHandle = follower.requestVideoFrameCallback(onFollowerFrame);
    if (leaderFrame === null || now < measureFrom || !enabled()) return;
    if (!leaderRuns() || leader.seeking || follower.paused || follower.seeking) return;
    const rate = leader.playbackRate;
    // Where the leader is at the moment this frame is on screen.
    const sinceLeaderFrame = frame.expectedDisplayTime - leaderFrame.expectedDisplayTime;
    const should = toFollowerMs(leaderFrame.mediaTime * 1000 + sinceLeaderFrame * rate);
    if (should === null) return;
    errors.push(should - frame.mediaTime * 1000);
    if (errors.length < SAMPLE_FRAMES) return;
    const action = followAction(errors, frameMs, rate);
    if (afterSeek) {
      // What is still missing after a seek is what it took longer than expected.
      const missing = [...errors].sort((a, b) => a - b)[SAMPLE_FRAMES >> 1] ?? 0;
      seekLeadMs = Math.max(0, Math.min(MAX_SEEK_LEAD_MS, seekLeadMs + missing / rate));
      afterSeek = false;
    }
    errors = [];
    if (action.type === 'seek') {
      const ms = toFollowerMs(leader.currentTime * 1000 + seekLeadMs * rate);
      if (ms !== null) {
        follower.currentTime = ms / 1000;
        afterSeek = true;
      }
      settle();
    } else if (action.type === 'pulse') {
      follower.playbackRate = rate * action.factor;
      pulse = setTimeout(normalSpeed, action.durationMs);
      settle(action.durationMs);
    }
  };
  let leaderHandle = leader.requestVideoFrameCallback(onLeaderFrame);
  let followerHandle = follower.requestVideoFrameCallback(onFollowerFrame);

  const events = [
    ...['play', 'pause', 'ended', 'seeking', 'seeked', 'ratechange'],
    ...['waiting', 'playing'],
  ];
  for (const event of events) leader.addEventListener(event, sync);
  leader.addEventListener('timeupdate', onTime);
  follower.addEventListener('loadedmetadata', sync);
  sync();

  return {
    sync,
    stop: () => {
      for (const event of events) leader.removeEventListener(event, sync);
      leader.removeEventListener('timeupdate', onTime);
      follower.removeEventListener('loadedmetadata', sync);
      leader.cancelVideoFrameCallback(leaderHandle);
      follower.cancelVideoFrameCallback(followerHandle);
      normalSpeed();
      follower.preservesPitch = true;
    },
  };
}
