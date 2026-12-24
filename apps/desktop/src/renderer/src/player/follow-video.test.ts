// SPDX-License-Identifier: GPL-3.0-only
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { followVideo } from './follow-video';

/** Just enough of a <video>: state is set by the test, events and frames are fired by hand. */
class FakeVideo extends EventTarget {
  currentTime = 0;
  paused = true;
  ended = false;
  seeking = false;
  playbackRate = 1;
  preservesPitch = true;
  readyState = 4;
  private callback: VideoFrameRequestCallback | null = null;
  play(): Promise<void> {
    this.paused = false;
    return Promise.resolve();
  }
  pause(): void {
    this.paused = true;
  }
  requestVideoFrameCallback(callback: VideoFrameRequestCallback): number {
    this.callback = callback;
    return 1;
  }
  cancelVideoFrameCallback(): void {
    this.callback = null;
  }
  fire(...types: string[]): void {
    for (const type of types) this.dispatchEvent(new Event(type));
  }
  frame(now: number, mediaMs: number): void {
    this.callback?.(now, {
      expectedDisplayTime: now,
      mediaTime: mediaMs / 1000,
    } as VideoFrameCallbackMetadata);
  }
}

let leader: FakeVideo;
let follower: FakeVideo;
let range: { from: number; to: number };
let enabled: boolean;

/** The follower started 4 s after the leader. */
const start = () =>
  followVideo(leader as unknown as HTMLVideoElement, follower as unknown as HTMLVideoElement, {
    frameMs: 40,
    enabled: () => enabled,
    toFollowerMs: (ms) => (ms - 4000 >= range.from && ms - 4000 <= range.to ? ms - 4000 : null),
  });

/** Seven frames of both, the follower `errorMs` behind. */
const measure = (errorMs: number): void => {
  vi.advanceTimersByTime(500);
  for (let i = 0; i < 7; i += 1) {
    const now = performance.now() + i;
    leader.frame(now, 10_000);
    follower.frame(now, 6000 - errorMs);
  }
};

const playBoth = (): void => {
  leader.currentTime = 10;
  leader.paused = false;
  leader.fire('play', 'playing');
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('HTMLMediaElement', { HAVE_FUTURE_DATA: 3 });
  leader = new FakeVideo();
  follower = new FakeVideo();
  range = { from: 0, to: 60_000 };
  enabled = true;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('followVideo', () => {
  it('goes to the same moment, plays and pauses along', () => {
    leader.currentTime = 10;
    start();
    expect(follower).toMatchObject({ currentTime: 6, paused: true });
    playBoth();
    expect(follower.paused).toBe(false);
    leader.currentTime = 12;
    leader.paused = true;
    leader.fire('pause');
    expect(follower).toMatchObject({ currentTime: 8, paused: true });
  });

  it('closes a small error with one pulse and returns to normal speed', () => {
    start();
    playBoth();
    measure(60);
    expect(follower.playbackRate).toBeCloseTo(1.15);
    vi.advanceTimersByTime(401);
    expect(follower.playbackRate).toBe(1);
    measure(10);
    expect(follower.playbackRate).toBe(1);
  });

  it('never keeps the pulse speed after a pause, a speed change or letting go', () => {
    const follow = start();
    playBoth();
    measure(60);
    leader.playbackRate = 0.5;
    leader.fire('ratechange');
    expect(follower.playbackRate).toBe(0.5);
    measure(60);
    expect(follower.playbackRate).not.toBe(0.5);
    follow.stop();
    expect(follower).toMatchObject({ playbackRate: 0.5, preservesPitch: true, paused: false });
  });

  it('seeks ahead for large errors and learns how long a seek takes', () => {
    start();
    playBoth();
    measure(1000);
    expect(follower.currentTime).toBeCloseTo(6.08);
    // Still 400 ms short: the next seek aims that much further.
    measure(400);
    expect(follower.currentTime).toBeCloseTo(6.48);
  });

  it('waits while a streaming leader has no data', () => {
    start();
    playBoth();
    leader.readyState = 2;
    leader.fire('waiting');
    expect(follower.paused).toBe(true);
    leader.readyState = 4;
    leader.fire('playing');
    expect(follower.paused).toBe(false);
  });

  it('starts and stops where its picture begins and ends while the leader plays', () => {
    range = { from: 0, to: 3000 };
    leader.currentTime = 2;
    leader.paused = false;
    start();
    expect(follower.paused).toBe(true);
    leader.currentTime = 4.1;
    leader.fire('timeupdate');
    expect(follower.paused).toBe(false);
    leader.currentTime = 7.5;
    leader.fire('timeupdate');
    expect(follower.paused).toBe(true);
  });

  it('does not restart a file that is shorter than its stored length', () => {
    start();
    playBoth();
    follower.currentTime = 6;
    follower.paused = true;
    follower.ended = true;
    leader.fire('timeupdate');
    expect(follower.paused).toBe(true);
    // Back inside its range it plays again.
    leader.currentTime = 5;
    leader.fire('seeking');
    expect(follower).toMatchObject({ currentTime: 1, paused: false });
  });

  it('keeps its hands off while disabled', () => {
    start();
    enabled = false;
    playBoth();
    expect(follower.paused).toBe(true);
  });
});
