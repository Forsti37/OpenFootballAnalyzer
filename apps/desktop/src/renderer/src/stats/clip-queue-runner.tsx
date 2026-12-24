// SPDX-License-Identifier: GPL-3.0-only
// TAG-9 ▶: plays a clip queue back to back. Renders nothing; it is the only stats component
// that subscribes to the player clock, and only while a queue is playing.
import { clipQueueStep, type Clip } from '@ofa/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePlayerController } from '../player/use-player-controller';

const SEEK_ARRIVED_MS = 400;
/** Give up waiting for the playhead after a seek and carry on (e.g. paused, clamped seek). */
const SEEK_GUARD_TIMEOUT_MS = 1500;

export function ClipQueueRunner({
  queue,
  onDone,
}: {
  queue: readonly Clip[];
  onDone: () => void;
}): null {
  const { currentMs, playing, playFrom, pause, adapterRef, displayDurationMs } =
    usePlayerController();
  const index = useRef(0);
  const started = useRef(false);
  // After a seek the clock still reports the old position for a frame or two; step only once
  // the playhead has arrived near the target, or a clip could be skipped at once.
  const seekTarget = useRef<number | null>(null);
  const guardTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // True between our own "start playing" request and the player reporting it.
  const awaitingPlay = useRef(false);
  const playingRef = useRef(playing);
  const [, setGuardTick] = useState(0);
  // Latest player handles for the start effect, which must run once per queue only.
  const player = useRef({ playFrom, onDone });
  useEffect(() => {
    player.current = { playFrom, onDone };
    playingRef.current = playing;
  });

  const effective = useMemo(
    () =>
      displayDurationMs > 0
        ? queue.map((c) => ({ ...c, endMs: Math.min(c.endMs, displayDurationMs) }))
        : queue,
    [displayDurationMs, queue],
  );

  /** Plays clip `from`, or the next one that any angle has a picture for; else the queue is over. */
  const playClip = useCallback((clips: readonly Clip[], from: number): void => {
    for (let i = from; i < clips.length; i += 1) {
      const clip = clips[i];
      if (!clip) continue;
      const wasPlaying = playingRef.current;
      if (!player.current.playFrom(clip.startMs)) continue;
      index.current = i;
      awaitingPlay.current = !wasPlaying;
      seekTarget.current = clip.startMs;
      if (guardTimer.current) clearTimeout(guardTimer.current);
      guardTimer.current = setTimeout(() => {
        seekTarget.current = null;
        setGuardTick((n) => n + 1);
      }, SEEK_GUARD_TIMEOUT_MS);
      return;
    }
    started.current = false;
    player.current.onDone();
  }, []);

  // Start: jump to the first clip and play.
  useEffect(() => {
    started.current = true;
    playClip(queue, 0);
  }, [playClip, queue]);

  // Leaving the stats tab unmounts us: never leave the video running past the last clip.
  useEffect(() => {
    return () => {
      if (guardTimer.current) clearTimeout(guardTimer.current);
      if (started.current) pause();
      started.current = false;
    };
  }, [pause]);

  // The angle reached its end.
  useEffect(() => {
    const adapter = adapterRef.current;
    if (!adapter) return;
    return adapter.subscribe('ended', () => {
      // The shown angle may end before the clip or the match does: go on with the next clip.
      if (started.current) playClip(effective, index.current + 1);
    });
  }, [adapterRef, currentMs, effective, playClip]);

  // The user paused: the queue is over (our own start request is excluded).
  useEffect(() => {
    if (!started.current) return;
    if (playing) {
      awaitingPlay.current = false;
    } else if (!awaitingPlay.current) {
      started.current = false;
      onDone();
    }
  }, [onDone, playing]);

  useEffect(() => {
    if (!started.current) return;
    if (seekTarget.current !== null) {
      if (Math.abs(currentMs - seekTarget.current) > SEEK_ARRIVED_MS) return;
      seekTarget.current = null;
    }
    const action = clipQueueStep(effective, index.current, currentMs);
    if (action.type === 'seek') {
      playClip(effective, action.index);
    } else if (action.type === 'done') {
      started.current = false;
      pause();
      onDone();
    }
  });

  return null;
}
