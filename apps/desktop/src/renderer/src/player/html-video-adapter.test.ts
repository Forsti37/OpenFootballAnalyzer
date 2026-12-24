// SPDX-License-Identifier: GPL-3.0-only
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Handler = (event: string, data: unknown) => void;

const fake = vi.hoisted(() => ({
  handlers: new Map<string, Handler[]>(),
  loadSource: vi.fn(),
  startLoad: vi.fn(),
  recoverMediaError: vi.fn(),
  destroy: vi.fn(),
  liveSyncPosition: null as number | null,
}));

vi.mock('hls.js', () => {
  class FakeHls {
    static isSupported = (): boolean => true;
    static Events = {
      ERROR: 'error',
      MANIFEST_PARSED: 'manifest',
      FRAG_BUFFERED: 'frag',
    };
    static ErrorTypes = { NETWORK_ERROR: 'network', MEDIA_ERROR: 'media' };
    static ErrorDetails = { MANIFEST_LOAD_ERROR: 'manifestLoadError' };
    on(event: string, handler: Handler): void {
      fake.handlers.set(event, [...(fake.handlers.get(event) ?? []), handler]);
    }
    attachMedia = vi.fn();
    loadSource = fake.loadSource;
    startLoad = fake.startLoad;
    recoverMediaError = fake.recoverMediaError;
    destroy = fake.destroy;
    get liveSyncPosition(): number | null {
      return fake.liveSyncPosition;
    }
  }
  return { default: FakeHls };
});

import { createHtmlVideoAdapter } from './html-video-adapter';

function fatal(type: string, details: string): void {
  for (const handler of fake.handlers.get('error') ?? []) {
    handler('error', { fatal: true, type, details });
  }
}

function makeVideo(): { video: HTMLVideoElement; errors: () => number } {
  const target = new EventTarget();
  let errors = 0;
  target.addEventListener('error', () => {
    errors += 1;
  });
  const video = Object.assign(target, {
    paused: true,
    readyState: 0,
    currentTime: 0,
    duration: 0,
    seekable: {
      length: 0,
      end: () => 0,
    },
  }) as unknown as HTMLVideoElement;
  return { video, errors: () => errors };
}

describe('hls.js error handling (live recording playback)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('HTMLMediaElement', { HAVE_METADATA: 1 });
    fake.handlers.clear();
    fake.liveSyncPosition = null;
    for (const fn of [fake.loadSource, fake.startLoad, fake.recoverMediaError, fake.destroy]) {
      fn.mockClear();
    }
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('retries a missing manifest 20 times, 1 s apart, then reports an error', () => {
    const { video, errors } = makeVideo();
    createHtmlVideoAdapter(video, { mediaUrl: 'ofa-media://x/recordings/r/index.m3u8' });
    expect(fake.loadSource).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 20; i++) {
      fatal('network', 'manifestLoadError');
      vi.advanceTimersByTime(1000);
    }
    expect(fake.loadSource).toHaveBeenCalledTimes(21);
    expect(errors()).toBe(0);
    fatal('network', 'manifestLoadError');
    vi.advanceTimersByTime(5000);
    expect(fake.loadSource).toHaveBeenCalledTimes(21);
    expect(errors()).toBe(1);
  });

  it('recovers network and media errors at most 3 times with a delay', () => {
    const { video, errors } = makeVideo();
    createHtmlVideoAdapter(video, { mediaUrl: 'ofa-media://x/recordings/r/index.m3u8' });
    fatal('network', 'levelLoadError');
    expect(fake.startLoad).not.toHaveBeenCalled(); // delayed, not immediate
    vi.advanceTimersByTime(1000);
    expect(fake.startLoad).toHaveBeenCalledTimes(1);
    fatal('media', 'bufferStalled');
    vi.advanceTimersByTime(1000);
    expect(fake.recoverMediaError).toHaveBeenCalledTimes(1);
    fatal('network', 'levelLoadError');
    vi.advanceTimersByTime(1000);
    fatal('network', 'levelLoadError');
    vi.advanceTimersByTime(1000);
    expect(fake.startLoad).toHaveBeenCalledTimes(2);
    expect(errors()).toBe(1);
  });

  it('cancels pending retries on destroy', () => {
    const { video } = makeVideo();
    const adapter = createHtmlVideoAdapter(video, {
      mediaUrl: 'ofa-media://x/recordings/r/index.m3u8',
    });
    fatal('network', 'manifestLoadError');
    adapter.destroy();
    vi.advanceTimersByTime(5000);
    expect(fake.loadSource).toHaveBeenCalledTimes(1);
    expect(fake.destroy).toHaveBeenCalled();
  });
});

describe('live edge and seekable end', () => {
  beforeEach(() => {
    vi.stubGlobal('HTMLMediaElement', { HAVE_METADATA: 1 });
    fake.handlers.clear();
    fake.liveSyncPosition = null;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns the finite seekable end, else a finite duration', () => {
    const { video } = makeVideo();
    Object.assign(video, {
      duration: 40,
      seekable: { length: 1, end: () => 36.5 },
    });
    const adapter = createHtmlVideoAdapter(video, { mediaUrl: 'ofa-media://x/clip.mp4' });
    expect(adapter.seekableEndSec?.()).toBe(36.5);
    Object.assign(video, { duration: 12, seekable: { length: 0, end: () => 0 } });
    expect(adapter.seekableEndSec?.()).toBe(12);
    Object.assign(video, { duration: Number.POSITIVE_INFINITY, seekable: { length: 0 } });
    expect(adapter.seekableEndSec?.()).toBe(0);
    adapter.destroy();
  });

  it('prefers hls.js liveSyncPosition on a live playlist and falls back to seekable end', () => {
    const { video } = makeVideo();
    Object.assign(video, {
      duration: Number.POSITIVE_INFINITY,
      seekable: { length: 1, end: () => 18 },
    });
    const adapter = createHtmlVideoAdapter(video, {
      mediaUrl: 'ofa-media://x/recordings/r/index.m3u8',
    });
    fake.liveSyncPosition = 16.2;
    expect(adapter.liveEdgeSec?.()).toBe(16.2);
    fake.liveSyncPosition = Number.NaN;
    expect(adapter.liveEdgeSec?.()).toBe(18);
    fake.liveSyncPosition = 0;
    expect(adapter.liveEdgeSec?.()).toBe(18);
    fake.liveSyncPosition = null;
    expect(adapter.liveEdgeSec?.()).toBe(18);
    adapter.destroy();
  });

  it('uses the seekable end as the live edge for a non-HLS source', () => {
    const { video } = makeVideo();
    Object.assign(video, { duration: 9, seekable: { length: 1, end: () => 9 } });
    const adapter = createHtmlVideoAdapter(video, { mediaUrl: 'ofa-media://x/clip.mp4' });
    expect(adapter.liveEdgeSec?.()).toBe(9);
    adapter.destroy();
  });
});
