// SPDX-License-Identifier: GPL-3.0-only
// SYNC-2: two independent players in the align view. First each is set to the same moment on its
// own; then they are linked by an offset and run together for checking and fine-tuning.
import {
  frameDurationMs,
  masterToSourceMs,
  offsetFromSameMoment,
  seekByFrames,
  seekByMs,
  sourceToMasterMs,
} from '@ofa/core';
import { MAX_ANGLE_OFFSET_MS, type VideoSourceDto } from '@ofa/ipc';
import { followVideo, type Follow } from './follow-video';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

export type AlignSide = 'main' | 'angle';

export interface Align {
  mainRef: RefObject<HTMLVideoElement | null>;
  angleRef: RefObject<HTMLVideoElement | null>;
  side: AlignSide;
  setSide: (side: AlignSide) => void;
  /** Null until both videos were put on the same moment. */
  offsetMs: number | null;
  playing: boolean;
  /** Positions in each video's own time. */
  mainMs: number;
  angleMs: number;
  /** Linked, but the angle has no picture at this moment. */
  angleMissing: boolean;
  seekTo: (side: AlignSide, sourceMs: number) => void;
  seekBy: (deltaMs: number) => void;
  stepFrames: (frames: number) => void;
  togglePlay: () => void;
  link: () => void;
  unlink: () => void;
  /** Shifts the picture of the angle against the main video. */
  nudge: (deltaMs: number) => void;
  /** Take back or repeat the last link, unlink or shift; nothing is stored before saving. */
  undo: () => void;
  redo: () => void;
}

const positionMs = (video: HTMLVideoElement): number => Math.round(video.currentTime * 1000);

export function useAlign(main: VideoSourceDto, angle: VideoSourceDto, startMs: number): Align {
  const mainRef = useRef<HTMLVideoElement | null>(null);
  const angleRef = useRef<HTMLVideoElement | null>(null);
  const [side, setSide] = useState<AlignSide>('angle');
  const [offsetMs, setOffsetState] = useState<number | null>(angle.synced ? angle.offsetMs : null);
  const offsetRef = useRef(offsetMs);
  const [playing, setPlaying] = useState(false);
  const [positions, setPositions] = useState({ mainMs: 0, angleMs: 0 });
  /**
   * Last known positions. A video that is still loading, or whose file was replaced (finished
   * download), says 0; it counts as being here and goes here once it is ready.
   */
  const last = useRef({
    main: seekByMs(startMs, 0, main.durationMs),
    angle: seekByMs(masterToSourceMs(startMs, angle), 0, angle.durationMs),
  });
  const history = useRef<{ past: (number | null)[]; future: (number | null)[] }>({
    past: [],
    future: [],
  });

  const applyOffset = (next: number | null): void => {
    offsetRef.current = next;
    setOffsetState(next);
  };
  const setOffset = (next: number | null): void => {
    history.current.past.push(offsetRef.current);
    history.current.future = [];
    applyOffset(next);
  };

  const videoOf = useCallback(
    (which: AlignSide): HTMLVideoElement | null =>
      which === 'main' ? mainRef.current : angleRef.current,
    [],
  );
  const positionOf = useCallback(
    (which: AlignSide): number => {
      const video = videoOf(which);
      return video && video.readyState > 0 ? positionMs(video) : last.current[which];
    },
    [videoOf],
  );
  const place = useCallback(
    (which: AlignSide, ms: number): void => {
      last.current[which] = ms;
      const video = videoOf(which);
      if (video && video.readyState > 0) video.currentTime = ms / 1000;
    },
    [videoOf],
  );

  /** Where the linked angle belongs now; null when it has no picture there. */
  const angleTarget = useCallback((): number | null => {
    if (offsetRef.current === null) return null;
    const target = masterToSourceMs(positionOf('main'), { offsetMs: offsetRef.current });
    return target >= 0 && target <= angle.durationMs ? target : null;
  }, [angle.durationMs, positionOf]);

  const follow = useRef<Follow | null>(null);
  const placeAngle = useCallback((): void => {
    if (offsetRef.current === null) return;
    const target = angleTarget();
    if (target === null) angleRef.current?.pause();
    else place('angle', target);
    follow.current?.sync();
  }, [angleTarget, place]);

  // Both open at the playhead of the main window; an estimated offset is a good first guess.
  useEffect(() => {
    const cleanups = (['main', 'angle'] as const).map((which) => {
      const video = videoOf(which);
      const restore = (): void => {
        place(which, last.current[which]);
      };
      restore();
      video?.addEventListener('loadedmetadata', restore);
      return () => {
        video?.removeEventListener('loadedmetadata', restore);
      };
    });
    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  }, [place, videoOf]);

  useEffect(() => {
    const mainVideo = mainRef.current;
    const angleVideo = angleRef.current;
    if (!mainVideo || !angleVideo) return;
    const sync = (): void => {
      last.current = { main: positionOf('main'), angle: positionOf('angle') };
      setPositions({ mainMs: last.current.main, angleMs: last.current.angle });
      setPlaying(!mainVideo.paused || !angleVideo.paused);
    };
    const events = ['timeupdate', 'seeked', 'play', 'pause', 'ended'] as const;
    for (const video of [mainVideo, angleVideo]) {
      for (const event of events) video.addEventListener(event, sync);
    }
    const linked = followVideo(mainVideo, angleVideo, {
      frameMs: frameDurationMs(angle.fps),
      enabled: () => offsetRef.current !== null,
      toFollowerMs: (mainMs) => {
        if (offsetRef.current === null) return null;
        const ms = masterToSourceMs(mainMs, { offsetMs: offsetRef.current });
        return ms >= 0 && ms <= angle.durationMs ? ms : null;
      },
    });
    follow.current = linked;
    return () => {
      linked.stop();
      follow.current = null;
      for (const video of [mainVideo, angleVideo]) {
        for (const event of events) video.removeEventListener(event, sync);
      }
    };
    // The players stay the same elements for the whole life of the view.
  }, [angle.fps, angle.durationMs, positionOf]);

  const pauseBoth = (): void => {
    mainRef.current?.pause();
    angleRef.current?.pause();
  };

  /** Linked, everything follows the main video. */
  const driver = (): AlignSide => (offsetRef.current === null ? side : 'main');
  const sourceOf = (which: AlignSide): VideoSourceDto => (which === 'main' ? main : angle);

  const seekTo = (which: AlignSide, sourceMs: number): void => {
    // Linked, dragging the angle moves the pair.
    const linkedOffset = offsetRef.current;
    const target = linkedOffset === null ? which : 'main';
    const ms =
      linkedOffset !== null && which === 'angle'
        ? sourceToMasterMs(sourceMs, { offsetMs: linkedOffset })
        : sourceMs;
    place(target, seekByMs(ms, 0, sourceOf(target).durationMs));
    placeAngle();
  };

  const seekBy = (deltaMs: number): void => {
    const which = driver();
    seekTo(which, positionOf(which) + deltaMs);
  };

  const stepFrames = (frames: number): void => {
    const which = driver();
    const { fps, durationMs } = sourceOf(which);
    pauseBoth();
    seekTo(which, seekByFrames(positionOf(which), frames, fps, durationMs));
  };

  const togglePlay = (): void => {
    if (playing) {
      pauseBoth();
      placeAngle();
      return;
    }
    const which = driver();
    placeAngle();
    void videoOf(which)
      ?.play()
      .catch(() => undefined);
    if (offsetRef.current !== null && angleTarget() !== null) {
      void angleRef.current?.play().catch(() => undefined);
    }
  };

  const link = (): void => {
    // Already linked: the key must not replace a fine-tuned offset.
    if (offsetRef.current !== null) return;
    pauseBoth();
    setOffset(offsetFromSameMoment(positionOf('main'), positionOf('angle')));
  };

  const unlink = (): void => {
    pauseBoth();
    setOffset(null);
  };

  const nudge = (deltaMs: number): void => {
    if (offsetRef.current === null) return;
    // The picture of the angle goes forward when its offset gets smaller.
    const next = offsetRef.current - deltaMs;
    if (Math.abs(next) > MAX_ANGLE_OFFSET_MS) return;
    setOffset(next);
    placeAngle();
  };

  const travel = (from: 'past' | 'future', to: 'past' | 'future'): void => {
    const steps = history.current;
    if (steps[from].length === 0) return;
    steps[to].push(offsetRef.current);
    applyOffset(steps[from].pop() ?? null);
    placeAngle();
  };

  const target = offsetMs === null ? null : masterToSourceMs(positions.mainMs, { offsetMs });
  return {
    mainRef,
    angleRef,
    side,
    setSide,
    offsetMs,
    playing,
    ...positions,
    angleMissing: target !== null && (target < 0 || target > angle.durationMs),
    seekTo,
    seekBy,
    stepFrames,
    togglePlay,
    link,
    unlink,
    nudge,
    undo: () => {
      travel('past', 'future');
    },
    redo: () => {
      travel('future', 'past');
    },
  };
}
