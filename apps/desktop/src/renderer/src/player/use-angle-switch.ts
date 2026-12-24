// SPDX-License-Identifier: GPL-3.0-only
// SYNC-1/3: which angle is shown, and handing the master time over when it changes.
import { angleCovers, masterToSourceMs, sourceToMasterMs } from '@ofa/core';
import type { VideoSourceDto } from '@ofa/ipc';
import { useCallback, useMemo, useRef, useState, type RefObject } from 'react';
import { isHlsUrl } from '../live/live-status';
import type { MediaAdapter } from './media-adapter';
import { prepareAngle } from './prepare-angle';

/** A prepared angle further off than this (the user seeked meanwhile) is seeked again. */
const HANDOFF_TOLERANCE_MS = 250;

/** Position the next mounted player of `sourceId` has to take over. */
export interface AngleHandoff {
  sourceId: string;
  /** Target; changes when the user seeks while the player is still loading. */
  masterMs: number;
  /** Start where the player starts by itself (live edge) instead of at `masterMs`. */
  atLiveEdge: boolean;
  playing: boolean;
  /** The element already stands (or runs) at the right position. */
  prepared: boolean;
}

/** While set, the master playhead stands here and the player's own clock is ignored. */
export interface PlayheadHold {
  /** `gap`: the angle has no picture here. `loading`: its player is still on the way. */
  kind: 'gap' | 'loading';
  masterMs: number;
  /** Continue playing as soon as there is a picture again. */
  resume: boolean;
}

export interface AngleSwitchState {
  sources: readonly VideoSourceDto[];
  active: VideoSourceDto | null;
  currentMs: number;
  /** Playback speed, including a running forward shuttle. */
  rate: number;
  atLiveEdge: boolean;
  /** End of the longest angle, running recordings included. */
  knownEndMs: number;
}

export interface AngleSwitch {
  activeId: string | null;
  setActiveIdRaw: React.Dispatch<React.SetStateAction<string | null>>;
  /** Shows a source from its own start (fresh import, new recording). */
  showFromStart: (id: string | null) => void;
  /** Switches the angle at the current master time. */
  selectAngle: (id: string) => void;
  hold: PlayheadHold | null;
  holdRef: RefObject<PlayheadHold | null>;
  setHold: (hold: PlayheadHold | null) => void;
  /** Moves the target of an angle that is still loading. */
  moveLoading: (masterMs: number) => void;
  /** Play or stay paused once there is a picture again. */
  setResume: (resume: boolean) => void;
  /** The player arrived where its angle has no picture. */
  enterGap: (masterMs: number, resume: boolean) => void;
  videoPool: RefObject<Map<string, HTMLVideoElement>>;
  /** This angle is getting ready to be shown: nobody else may move its player. */
  isPending: (id: string) => boolean;
  /** Counts angles that were made ready but not shown: they may stand anywhere. */
  abandoned: number;
  /** The player pane asks for the position when it mounted a player for `sourceId`. */
  takeHandoff: (sourceId: string) => AngleHandoff | null;
  /** The pane is about to unmount this player (retry, finished download, finalised recording). */
  rememberPosition: (source: VideoSourceDto, timeSec: number, playing: boolean) => void;
  /** The loading player arrived. */
  releaseLoading: () => void;
}

export function useAngleSwitch(
  stateRef: RefObject<AngleSwitchState>,
  adapterRef: RefObject<MediaAdapter | null>,
): AngleSwitch {
  const [activeId, setActiveIdRaw] = useState<string | null>(null);
  const [hold, setHoldState] = useState<PlayheadHold | null>(null);
  const holdRef = useRef<PlayheadHold | null>(null);
  const handoff = useRef<AngleHandoff | null>(null);
  const pending = useRef<{ id: string } | null>(null);
  const [abandoned, setAbandoned] = useState(0);
  const videoPool = useRef(new Map<string, HTMLVideoElement>());

  const setHold = useCallback((next: PlayheadHold | null): void => {
    holdRef.current = next;
    setHoldState(next);
  }, []);

  const showFromStart = useCallback(
    (id: string | null): void => {
      pending.current = null;
      if (id !== stateRef.current.active?.id) {
        handoff.current = null;
        setHold(null);
      }
      setActiveIdRaw(id);
    },
    [setHold, stateRef],
  );

  const selectAngle = useCallback(
    (id: string): void => {
      const position = (): { masterMs: number; playing: boolean } => {
        const { active, currentMs } = stateRef.current;
        const held = holdRef.current;
        if (held) return { masterMs: held.masterMs, playing: held.resume };
        const adapter = adapterRef.current;
        if (!adapter || !active) return { masterMs: currentMs, playing: false };
        const mediaMs = Math.round(adapter.currentTimeSec() * 1000);
        return {
          masterMs: Math.max(0, sourceToMasterMs(mediaMs, active)),
          playing: !adapter.paused,
        };
      };

      const target = stateRef.current.sources.find((source) => source.id === id);
      if (!target || pending.current?.id === id) return;
      if (id === stateRef.current.active?.id) {
        // Back to the visible angle before the other one was ready.
        pending.current = null;
        return;
      }
      const token = { id };
      pending.current = token;

      const video = videoPool.current.get(id);
      const commit = (prepared: boolean): void => {
        pending.current = null;
        const { masterMs, playing } = position();
        const next = { sourceId: id, masterMs, playing, prepared: false };
        const loading: PlayheadHold = { kind: 'loading', masterMs, resume: playing };
        // Both are live and we watch the live edge: stay live instead of at an exact time.
        if (stateRef.current.atLiveEdge && isHlsUrl(target.mediaUrl)) {
          handoff.current = { ...next, atLiveEdge: true };
          setHold(loading);
        } else if (!angleCovers(masterMs, target)) {
          video?.pause();
          handoff.current = { ...next, atLiveEdge: false, playing: false };
          setHold({ kind: 'gap', masterMs, resume: playing });
        } else {
          // The user may have paused or seeked while the new angle was getting ready.
          const inPlace =
            prepared &&
            video?.paused === !playing &&
            Math.abs(video.currentTime * 1000 - masterToSourceMs(masterMs, target)) <=
              HANDOFF_TOLERANCE_MS;
          // It may already run although the user paused; it starts again on arrival if needed.
          if (!inPlace) video?.pause();
          handoff.current = { ...next, atLiveEdge: false, prepared: inPlace };
          // Released by the pane once the new player reports its own state.
          setHold(loading);
        }
        setActiveIdRaw(id);
      };

      const { masterMs, playing } = position();
      if (
        !video ||
        video.error ||
        video.readyState < HTMLMediaElement.HAVE_METADATA ||
        !angleCovers(masterMs, target)
      ) {
        commit(false);
        return;
      }
      void prepareAngle(video, {
        timeSec: masterToSourceMs(masterMs, target) / 1000,
        playing,
        rate: stateRef.current.rate,
      }).then((ready) => {
        if (pending.current === token) {
          commit(ready);
          return;
        }
        // Another angle was chosen meanwhile: stop this one unless it is wanted again.
        if (pending.current?.id !== id && stateRef.current.active?.id !== id) {
          video.pause();
          setAbandoned((count) => count + 1);
        }
      });
    },
    [adapterRef, setHold, stateRef],
  );

  const isPending = useCallback((id: string): boolean => pending.current?.id === id, []);

  const moveLoading = useCallback(
    (masterMs: number): void => {
      if (holdRef.current?.kind !== 'loading') return;
      if (handoff.current) {
        handoff.current.masterMs = masterMs;
        handoff.current.atLiveEdge = false;
      }
      setHold({ ...holdRef.current, masterMs });
    },
    [setHold],
  );

  const setResume = useCallback(
    (resume: boolean): void => {
      const held = holdRef.current;
      if (!held) return;
      if (held.kind === 'loading' && handoff.current) handoff.current.playing = resume;
      setHold({ ...held, resume });
    },
    [setHold],
  );

  const enterGap = useCallback(
    (masterMs: number, resume: boolean): void => {
      handoff.current = null;
      setHold({ kind: 'gap', masterMs, resume });
    },
    [setHold],
  );

  const takeHandoff = useCallback(
    (sourceId: string): AngleHandoff | null => {
      const next = handoff.current;
      if (next?.sourceId !== sourceId) {
        handoff.current = null;
        return null;
      }
      // Stays referenced until the player arrived, so a seek while loading can still move it.
      if (!next.prepared && holdRef.current === null) {
        setHold({ kind: 'loading', masterMs: next.masterMs, resume: next.playing });
      }
      return next;
    },
    [setHold],
  );

  const rememberPosition = useCallback(
    (source: VideoSourceDto, timeSec: number, playing: boolean): void => {
      // A switch or a player that never arrived already knows the better position.
      if (handoff.current !== null || timeSec <= 0) return;
      handoff.current = {
        sourceId: source.id,
        masterMs: sourceToMasterMs(Math.round(timeSec * 1000), source),
        atLiveEdge: false,
        playing,
        prepared: false,
      };
    },
    [],
  );

  const releaseLoading = useCallback((): void => {
    handoff.current = null;
    if (holdRef.current?.kind === 'loading') setHold(null);
  }, [setHold]);

  return useMemo(
    () => ({
      activeId,
      setActiveIdRaw,
      showFromStart,
      selectAngle,
      hold,
      holdRef,
      setHold,
      moveLoading,
      setResume,
      enterGap,
      videoPool,
      isPending,
      abandoned,
      takeHandoff,
      rememberPosition,
      releaseLoading,
    }),
    [
      activeId,
      showFromStart,
      selectAngle,
      hold,
      setHold,
      moveLoading,
      setResume,
      enterGap,
      isPending,
      abandoned,
      takeHandoff,
      rememberPosition,
      releaseLoading,
    ],
  );
}
