// SPDX-License-Identifier: GPL-3.0-only
// Wraps HTMLVideoElement and keeps requestVideoFrameCallback for frame-accurate time.
import Hls from 'hls.js';
import { isHlsUrl } from '../live/live-status';
import type { MediaAdapter, MediaAdapterEvent } from './media-adapter';

type Listener = () => void;

export interface HtmlVideoAdapterOptions {
  /** Media URL of the active source; an .m3u8 path is played through hls.js (live recording). */
  mediaUrl?: string;
}

const MANIFEST_RETRY_MS = 1000;
const MANIFEST_RETRY_MAX = 20;
const RECOVER_DELAY_MS = 1000;
const RECOVER_MAX = 3;

interface HlsHandle {
  hls: Hls;
  /** Cancels pending retries and destroys hls.js. */
  destroy: () => void;
}

/**
 * hls.js for a growing EVENT playlist written by the local recorder. No worker: the renderer CSP
 * has no worker-src, and the playlist is local so parsing on the main thread is cheap.
 * Fatal errors are retried a bounded number of times, then surfaced as a video 'error'.
 */
function attachHls(video: HTMLVideoElement, url: string): HlsHandle | null {
  if (!Hls.isSupported()) return null;
  const hls = new Hls({
    enableWorker: false,
    lowLatencyMode: false,
    liveSyncDurationCount: 3,
    startPosition: -1,
  });
  let destroyed = false;
  let manifestRetries = 0;
  let recoveries = 0;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (delayMs: number, action: () => void): void => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      if (!destroyed) action();
    }, delayMs);
    timers.add(timer);
  };
  const fail = (): void => {
    video.dispatchEvent(new Event('error'));
  };
  hls.on(Hls.Events.MANIFEST_PARSED, () => {
    manifestRetries = 0;
  });
  // Playback making progress again means the earlier hiccup is over.
  hls.on(Hls.Events.FRAG_BUFFERED, () => {
    recoveries = 0;
  });
  hls.on(Hls.Events.ERROR, (_event, data) => {
    if (!data.fatal) return;
    if (data.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR) {
      // The recorder writes index.m3u8 only after ffmpeg finished its first segment, so the
      // first load right after "start" can 404. startLoad() would not re-request the manifest.
      if (manifestRetries >= MANIFEST_RETRY_MAX) {
        fail();
        return;
      }
      manifestRetries += 1;
      later(MANIFEST_RETRY_MS, () => {
        hls.loadSource(url);
      });
    } else if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
      if (recoveries >= RECOVER_MAX) {
        fail();
        return;
      }
      recoveries += 1;
      later(RECOVER_DELAY_MS, () => {
        hls.startLoad();
      });
    } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
      if (recoveries >= RECOVER_MAX) {
        fail();
        return;
      }
      recoveries += 1;
      later(RECOVER_DELAY_MS, () => {
        hls.recoverMediaError();
      });
    } else {
      fail();
    }
  });
  hls.attachMedia(video);
  hls.loadSource(url);
  return {
    hls,
    destroy: () => {
      destroyed = true;
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
      hls.destroy();
    },
  };
}

function finitePositive(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** End of the last seekable range, or the finite media duration when ranges are empty. */
export function readSeekableEndSec(video: HTMLVideoElement): number {
  try {
    if (video.seekable.length > 0) {
      const end = finitePositive(video.seekable.end(video.seekable.length - 1));
      if (end > 0) return end;
    }
  } catch {
    // Some engines throw before metadata; fall through to duration.
  }
  return finitePositive(video.duration);
}

export function createHtmlVideoAdapter(
  video: HTMLVideoElement,
  options: HtmlVideoAdapterOptions = {},
): MediaAdapter {
  const hlsHandle =
    options.mediaUrl !== undefined && isHlsUrl(options.mediaUrl)
      ? attachHls(video, options.mediaUrl)
      : null;
  const seekableEndSec = (): number => readSeekableEndSec(video);
  const liveEdgeSec = (): number => {
    const sync = hlsHandle?.hls.liveSyncPosition;
    if (typeof sync === 'number' && Number.isFinite(sync) && sync > 0) return sync;
    return seekableEndSec();
  };
  const listeners = new Map<MediaAdapterEvent, Set<Listener>>();
  let frameHandle = 0;
  let mediaTimeSec = video.currentTime;
  let destroyed = false;

  const emit = (event: MediaAdapterEvent): void => {
    const set = listeners.get(event);
    if (!set) return;
    for (const cb of set) cb();
  };

  const stopFrames = (): void => {
    if (frameHandle !== 0 && typeof video.cancelVideoFrameCallback === 'function') {
      video.cancelVideoFrameCallback(frameHandle);
      frameHandle = 0;
    }
  };

  const onFrame: VideoFrameRequestCallback = (_now, metadata) => {
    if (destroyed) return;
    mediaTimeSec = metadata.mediaTime;
    emit('time');
    frameHandle = video.requestVideoFrameCallback(onFrame);
  };

  const startFrames = (): void => {
    if (destroyed) return;
    if (typeof video.requestVideoFrameCallback === 'function') {
      stopFrames();
      frameHandle = video.requestVideoFrameCallback(onFrame);
    }
  };

  const syncFromElement = (): void => {
    mediaTimeSec = video.currentTime;
    emit('time');
  };

  const onPlay = (): void => {
    emit('play');
    startFrames();
  };
  const onPause = (): void => {
    stopFrames();
    mediaTimeSec = video.currentTime;
    emit('pause');
    emit('time');
  };
  const onEnded = (): void => {
    stopFrames();
    emit('ended');
  };
  const onError = (): void => {
    emit('error');
  };
  const onReady = (): void => {
    syncFromElement();
    emit('ready');
  };

  video.addEventListener('play', onPlay);
  video.addEventListener('pause', onPause);
  video.addEventListener('ended', onEnded);
  video.addEventListener('error', onError);
  video.addEventListener('seeked', syncFromElement);
  video.addEventListener('loadedmetadata', onReady);
  if (!video.paused) startFrames();
  if (video.readyState >= HTMLMediaElement.HAVE_METADATA) onReady();

  return {
    // During a seek the last frame is from before it; `currentTime` already is the target.
    currentTimeSec: () =>
      video.paused || video.seeking || frameHandle === 0 ? video.currentTime : mediaTimeSec,
    durationSec: () => (Number.isFinite(video.duration) ? video.duration : 0),
    liveEdgeSec,
    seekableEndSec,
    get paused() {
      return video.paused;
    },
    play: () => video.play(),
    pause: () => {
      video.pause();
    },
    seek: (sec) => {
      video.currentTime = sec;
    },
    setRate: (rate) => {
      video.playbackRate = rate;
    },
    subscribe: (event, cb) => {
      let set = listeners.get(event);
      if (!set) {
        set = new Set();
        listeners.set(event, set);
      }
      set.add(cb);
      return () => {
        set.delete(cb);
      };
    },
    destroy: () => {
      destroyed = true;
      hlsHandle?.destroy();
      stopFrames();
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('ended', onEnded);
      video.removeEventListener('error', onError);
      video.removeEventListener('seeked', syncFromElement);
      video.removeEventListener('loadedmetadata', onReady);
      listeners.clear();
    },
  };
}
