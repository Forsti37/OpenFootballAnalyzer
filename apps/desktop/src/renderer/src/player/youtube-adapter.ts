// SPDX-License-Identifier: GPL-3.0-only
// YouTube IFrame Player via the postMessage protocol (no remote script in the renderer).
import type { MediaAdapter, MediaAdapterEvent } from './media-adapter';

export interface YoutubePlayerTarget {
  postMessage(message: string, targetOrigin: string): void;
}

export interface YoutubeAdapterOptions {
  target: YoutubePlayerTarget;
  origin: string;
  now?: () => number;
}

type Listener = () => void;

interface InfoDelivery {
  currentTime?: number;
  duration?: number;
  playerState?: number;
  playbackRate?: number;
}

const PLAYING = 1;
const PAUSED = 2;
const ENDED = 0;

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

export interface YoutubePlayerMessage {
  event?: string;
  info?: InfoDelivery | number;
}

export function parseYoutubeMessage(data: unknown): YoutubePlayerMessage | null {
  let parsed: unknown = data;
  if (typeof data === 'string') {
    try {
      parsed = JSON.parse(data) as unknown;
    } catch {
      return null;
    }
  }
  const record = asRecord(parsed);
  if (!record) return null;
  const event = typeof record.event === 'string' ? record.event : undefined;
  const infoRaw = record.info;
  const message: YoutubePlayerMessage = {};
  if (event !== undefined) message.event = event;
  if (typeof infoRaw === 'number') {
    message.info = infoRaw;
    return message;
  }
  const infoObj = asRecord(infoRaw);
  if (!infoObj) return event === undefined ? null : message;
  const info: InfoDelivery = {};
  if (typeof infoObj.currentTime === 'number') info.currentTime = infoObj.currentTime;
  if (typeof infoObj.duration === 'number') info.duration = infoObj.duration;
  if (typeof infoObj.playerState === 'number') info.playerState = infoObj.playerState;
  if (typeof infoObj.playbackRate === 'number') info.playbackRate = infoObj.playbackRate;
  message.info = info;
  return message;
}

export function createYoutubeAdapter(options: YoutubeAdapterOptions): MediaAdapter & {
  handleMessage(data: unknown, origin: string): void;
  lastErrorCode(): number | null;
  reportedDurationSec(): number;
} {
  const now = options.now ?? (() => performance.now());
  const listeners = new Map<MediaAdapterEvent, Set<Listener>>();
  let current = 0;
  let duration = 0;
  let rate = 1;
  let playerState = PAUSED;
  let stamp = now();
  let errorCode: number | null = null;
  let destroyed = false;

  const emit = (event: MediaAdapterEvent): void => {
    const set = listeners.get(event);
    if (!set) return;
    for (const cb of set) cb();
  };

  const interpolated = (): number => {
    if (playerState !== PLAYING) return current;
    return current + ((now() - stamp) / 1000) * rate;
  };

  const applyState = (state: number): void => {
    const wasPlaying = playerState === PLAYING;
    current = interpolated();
    stamp = now();
    playerState = state;
    if (state === PLAYING && !wasPlaying) emit('play');
    if (state !== PLAYING && wasPlaying) emit('pause');
    if (state === ENDED) emit('ended');
    emit('time');
  };

  const command = (func: string, args: unknown[] = []): void => {
    options.target.postMessage(JSON.stringify({ event: 'command', func, args }), options.origin);
  };

  const listening = (): void => {
    options.target.postMessage(
      JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }),
      options.origin,
    );
  };
  listening();

  return {
    currentTimeSec: () => interpolated(),
    durationSec: () => duration,
    get paused() {
      return playerState !== PLAYING;
    },
    play: () => {
      command('playVideo');
      applyState(PLAYING);
      return Promise.resolve();
    },
    pause: () => {
      command('pauseVideo');
      applyState(PAUSED);
    },
    seek: (sec) => {
      current = Math.max(0, sec);
      stamp = now();
      command('seekTo', [current, true]);
      emit('time');
    },
    setRate: (next) => {
      rate = Math.min(2, Math.max(0.25, next));
      command('setPlaybackRate', [rate]);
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
      listeners.clear();
    },
    lastErrorCode: () => errorCode,
    reportedDurationSec: () => duration,
    handleMessage: (data, origin) => {
      if (destroyed) return;
      if (origin !== options.origin && options.origin !== '*') return;
      const message = parseYoutubeMessage(data);
      if (!message) return;
      if (message.event === 'onReady') {
        command('getDuration');
        emit('ready');
        return;
      }
      if (message.event === 'onError' && typeof message.info === 'number') {
        errorCode = message.info;
        emit('error');
        return;
      }
      if (message.event === 'onStateChange' && typeof message.info === 'number') {
        applyState(message.info);
        return;
      }
      if (message.event === 'infoDelivery' && message.info && typeof message.info === 'object') {
        const info = message.info;
        if (typeof info.duration === 'number' && info.duration > 0) {
          const first = duration === 0;
          duration = info.duration;
          if (first) emit('ready');
        }
        if (typeof info.playbackRate === 'number') rate = info.playbackRate;
        if (typeof info.currentTime === 'number') {
          current = info.currentTime;
          stamp = now();
        }
        if (typeof info.playerState === 'number' && info.playerState !== playerState) {
          applyState(info.playerState);
        } else {
          emit('time');
        }
      }
    },
  };
}
