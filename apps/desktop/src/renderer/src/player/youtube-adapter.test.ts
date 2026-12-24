// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { createYoutubeAdapter, parseYoutubeMessage } from './youtube-adapter';

describe('parseYoutubeMessage', () => {
  it('reads JSON strings and infoDelivery payloads', () => {
    expect(parseYoutubeMessage('{"event":"onReady"}')).toEqual({ event: 'onReady' });
    expect(
      parseYoutubeMessage({ event: 'infoDelivery', info: { currentTime: 1.5, duration: 10 } }),
    ).toEqual({ event: 'infoDelivery', info: { currentTime: 1.5, duration: 10 } });
    expect(parseYoutubeMessage('nope')).toBeNull();
  });
});

describe('createYoutubeAdapter', () => {
  it('seeks and plays through postMessage and interpolates time while playing', () => {
    const sent: string[] = [];
    let now = 1_000;
    const adapter = createYoutubeAdapter({
      target: {
        postMessage: (message) => {
          sent.push(message);
        },
      },
      origin: 'https://www.youtube-nocookie.com',
      now: () => now,
    });
    adapter.handleMessage(
      { event: 'infoDelivery', info: { currentTime: 2, duration: 20, playerState: 2 } },
      'https://www.youtube-nocookie.com',
    );
    expect(adapter.currentTimeSec()).toBe(2);
    expect(adapter.durationSec()).toBe(20);
    adapter.seek(5);
    expect(sent.some((line) => line.includes('seekTo'))).toBe(true);
    void adapter.play();
    expect(adapter.paused).toBe(false);
    now = 2_000;
    expect(adapter.currentTimeSec()).toBeCloseTo(6);
    adapter.pause();
    expect(adapter.paused).toBe(true);
    adapter.setRate(8);
    expect(sent.some((line) => line.includes('setPlaybackRate'))).toBe(true);
  });

  it('ignores messages from another origin', () => {
    const adapter = createYoutubeAdapter({
      target: { postMessage: () => undefined },
      origin: 'https://www.youtube-nocookie.com',
    });
    adapter.handleMessage(
      { event: 'infoDelivery', info: { currentTime: 9, duration: 10 } },
      'https://evil.example',
    );
    expect(adapter.currentTimeSec()).toBe(0);
  });
});
