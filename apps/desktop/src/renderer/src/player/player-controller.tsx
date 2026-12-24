// SPDX-License-Identifier: GPL-3.0-only
// Shared SRC-1 player state for the video pane + transport dock.
import {
  angleCovers,
  computeLiveDvrState,
  formatTimecode,
  masterSpanMs,
  masterToSourceMs,
  nextShuttleRate,
  parseYouTubeUrl,
  resolveLiveDurationMs,
  seekByFrames,
  seekByMs,
  sourceToMasterMs,
  type ActionId,
  type KeymapOverrides,
} from '@ofa/core';
import type { VideoSourceDto } from '@ofa/ipc';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useHotkeys } from '../hotkeys/use-hotkeys';
import { isHlsUrl } from '../live/live-status';
import { onLiveRecordingsFinished, useLiveStatus } from '../live/use-live-status';
import type { MediaAdapter } from './media-adapter';
import { PlayerContext, PlayerSeekContext, type PlayerControllerValue } from './player-context';
import { useAngleSwitch, type AngleSwitchState } from './use-angle-switch';
import { usePip } from './use-pip';
import { useMediaClock } from './use-media-clock';

/** ~20 seeks per second: smooth enough for reverse shuttle, light on the decoder. */
const REVERSE_SHUTTLE_TICK_MS = 50;
/** Re-read the live edge while paused so the delay badge keeps growing. */
const LIVE_EDGE_POLL_MS = 250;
const NO_SOURCES: AngleSwitchState = {
  sources: [],
  active: null,
  currentMs: 0,
  rate: 1,
  atLiveEdge: false,
  knownEndMs: 0,
};

export interface PlayerProviderProps {
  keymap: KeymapOverrides;
  readOnly?: boolean;
  children: ReactNode;
}

function msFromSec(sec: number | undefined): number {
  return typeof sec === 'number' && Number.isFinite(sec) && sec > 0 ? Math.round(sec * 1000) : 0;
}

/** Other angles only extend a known length; they must not cap a recording that still grows. */
function timelineEndMs(
  sourceLimitMs: number,
  active: VideoSourceDto | null,
  knownEndMs: number,
): number {
  if (!active || sourceLimitMs <= 0) return 0;
  return Math.max(sourceToMasterMs(sourceLimitMs, active), knownEndMs);
}

export function PlayerProvider({
  keymap,
  readOnly = false,
  children,
}: PlayerProviderProps): React.JSX.Element {
  const adapterRef = useRef<MediaAdapter | null>(null);
  const [adapterEpoch, setAdapterEpoch] = useState(0);
  const [sources, setSources] = useState<VideoSourceDto[]>([]);
  const switchState = useRef<AngleSwitchState>(NO_SOURCES);
  const angles = useAngleSwitch(switchState, adapterRef);
  const {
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
  } = angles;
  const [importOpen, setImportOpen] = useState(false);
  const [youtubePrefill, setYoutubePrefill] = useState('');
  const [playbackRate, setPlaybackRate] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [shuttle, setShuttle] = useState<{ direction: 1 | -1; rate: number } | null>(null);
  const [liveEdgeMs, setLiveEdgeMs] = useState(0);
  const [adapterDurationMs, setAdapterDurationMs] = useState(0);
  const shuttleTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const active = sources.find((source) => source.id === activeId) ?? sources[0] ?? null;
  const pip = usePip(sources, active);
  const offsetMs = active?.offsetMs ?? 0;
  const clockMs = useMediaClock(adapterRef, offsetMs, adapterEpoch);
  const currentMs = hold?.masterMs ?? clockMs;
  const liveStatus = useLiveStatus();
  // DVR stays available while the source is still the local EVENT playlist, including the
  // stop/finalise window: durationMs remains 0 until the MP4 replaces the HLS URL.
  const activeRecording =
    liveStatus?.recordings.find((recording) => recording.sourceId === active?.id) ?? null;
  const liveRecording = active?.origin?.kind === 'live' && isHlsUrl(active.mediaUrl);
  const recordedDurationMs = activeRecording?.durationMs ?? 0;

  // Latest values for hotkey/transport handlers without stale closures.
  const stateRef = useRef({
    active,
    currentMs,
    playbackRate,
    shuttle,
    liveRecording,
    recordedDurationMs,
    liveEdgeMs,
    adapterDurationMs,
  });
  useEffect(() => {
    stateRef.current = {
      active,
      currentMs,
      playbackRate,
      shuttle,
      liveRecording,
      recordedDurationMs,
      liveEdgeMs,
      adapterDurationMs,
    };
  }, [
    active,
    currentMs,
    playbackRate,
    shuttle,
    liveRecording,
    recordedDurationMs,
    liveEdgeMs,
    adapterDurationMs,
  ]);

  const attachAdapter = useCallback((adapter: MediaAdapter | null): void => {
    adapterRef.current = adapter;
    // Together with the new player, so "playing" never blinks off during an angle switch.
    setPlaying(adapter !== null && !adapter.paused);
    setAdapterEpoch((n) => n + 1);
  }, []);

  // Until hls.js reports a real edge, the recorder clock (ahead of anything playable) must not
  // make the badge claim "behind live": an unknown edge (0) is never behind.
  const dvr = liveRecording
    ? computeLiveDvrState(masterToSourceMs(currentMs, { offsetMs }), liveEdgeMs)
    : { delayMs: 0, behindLive: false };
  // A running recording has no stored length yet, but the recorder knows how far it is.
  const recordings = liveStatus?.recordings;
  const knownEndMs = useMemo(
    () =>
      masterSpanMs(
        sources.map((source) => ({
          offsetMs: source.offsetMs,
          durationMs:
            source.durationMs ||
            (recordings?.find((recording) => recording.sourceId === source.id)?.durationMs ?? 0),
        })),
      ),
    [sources, recordings],
  );
  const effectiveRate = shuttle?.direction === 1 ? shuttle.rate : playbackRate;
  useEffect(() => {
    switchState.current = {
      sources,
      active,
      currentMs,
      rate: effectiveRate,
      atLiveEdge: liveRecording && !dvr.behindLive,
      knownEndMs,
    };
  }, [sources, active, currentMs, effectiveRate, liveRecording, dvr.behindLive, knownEndMs]);

  const refreshSources = useCallback(
    (preferId?: string): void => {
      void window.ofa.source.list().then((list) => {
        setSources((known) => (JSON.stringify(known) === JSON.stringify(list) ? known : list));
        setActiveIdRaw((current) => {
          if (preferId && list.some((source) => source.id === preferId)) return preferId;
          if (current && list.some((source) => source.id === current)) return current;
          // The main video comes first.
          return list[0]?.id ?? null;
        });
      });
    },
    [setActiveIdRaw],
  );

  useEffect(() => {
    refreshSources();
  }, [refreshSources]);

  // Undo and redo can change names and offsets of the angles.
  useEffect(
    () =>
      window.ofa.edit.onHistoryChange(() => {
        refreshSources();
      }),
    [refreshSources],
  );

  useEffect(() => {
    const onPaste = (event: ClipboardEvent): void => {
      const text = event.clipboardData?.getData('text') ?? '';
      if (!parseYouTubeUrl(text)) return;
      const target = event.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable) return;
      }
      event.preventDefault();
      setYoutubePrefill(text.trim());
      setImportOpen(true);
    };
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('paste', onPaste);
    };
  }, []);

  // Copy-import finishes as a main-process job; refresh when it succeeds (e2e + UI).
  useEffect(() => {
    return window.ofa.jobs.onProgress((event) => {
      if (
        (event.type === 'source.copy' ||
          event.type === 'source.drive-download' ||
          event.type === 'source.youtube-download') &&
        event.status === 'succeeded'
      ) {
        refreshSources();
      }
    });
  }, [refreshSources]);

  // A finalised live recording swaps its source to the MP4: reload the list so the video pane
  // remounts (same source id, new mediaUrl) and keeps the playhead.
  useEffect(
    () =>
      onLiveRecordingsFinished(() => {
        refreshSources();
      }),
    [refreshSources],
  );

  useEffect(() => {
    adapterRef.current?.setRate(effectiveRate);
  }, [effectiveRate, adapterEpoch]);

  const syncLiveBounds = useCallback((): void => {
    const adapter = adapterRef.current;
    if (!adapter) {
      setLiveEdgeMs(0);
      setAdapterDurationMs(0);
      return;
    }
    // Delay is vs the safe playable edge (liveSyncPosition). The seekable end sits further
    // ahead on an EVENT playlist and would mark ordinary LIVE playback as behind.
    setLiveEdgeMs(msFromSec(adapter.liveEdgeSec?.()));
    setAdapterDurationMs(msFromSec(adapter.durationSec()));
  }, []);

  useEffect(() => {
    const adapter = adapterRef.current;
    if (!adapter) {
      setLiveEdgeMs(0);
      setAdapterDurationMs(0);
      return;
    }
    const offTime = adapter.subscribe('time', syncLiveBounds);
    const offReady = adapter.subscribe('ready', syncLiveBounds);
    syncLiveBounds();
    return () => {
      offTime();
      offReady();
    };
  }, [adapterEpoch, syncLiveBounds]);

  // live:status polls every 1 s while recording; also refresh the edge while paused.
  useEffect(() => {
    if (!liveRecording) return;
    syncLiveBounds();
    const timer = setInterval(syncLiveBounds, LIVE_EDGE_POLL_MS);
    return () => {
      clearInterval(timer);
    };
  }, [liveRecording, recordedDurationMs, adapterEpoch, syncLiveBounds]);

  const clearShuttle = (): void => {
    if (shuttleTimer.current !== null) {
      clearInterval(shuttleTimer.current);
      shuttleTimer.current = null;
    }
    setShuttle(null);
  };

  useEffect(
    () => () => {
      if (shuttleTimer.current !== null) clearInterval(shuttleTimer.current);
    },
    [],
  );

  useEffect(() => {
    const adapter = adapterRef.current;
    if (!adapter) {
      setPlaying(false);
      return;
    }
    const onPlay = (): void => {
      setPlaying(true);
    };
    const onPause = (): void => {
      setPlaying(false);
    };
    const offPlay = adapter.subscribe('play', onPlay);
    const offPause = adapter.subscribe('pause', onPause);
    setPlaying(!adapter.paused);
    return () => {
      offPlay();
      offPause();
    };
  }, [adapterEpoch]);

  /** Length of the active source in its own time, 0 while unknown. */
  const sourceLimitMs = (): number => {
    const adapter = adapterRef.current;
    const current = stateRef.current.active;
    if (!current) return 0;
    if (current.durationMs > 0) return current.durationMs;
    const recorded = stateRef.current.recordedDurationMs;
    const adapterMs = Math.max(
      msFromSec(adapter?.durationSec()),
      msFromSec(adapter?.seekableEndSec?.()),
      stateRef.current.adapterDurationMs,
    );
    const edgeMs = Math.max(msFromSec(adapter?.liveEdgeSec?.()), stateRef.current.liveEdgeMs);
    if (stateRef.current.liveRecording) {
      return resolveLiveDurationMs(0, adapterMs, edgeMs, recorded);
    }
    return Math.max(adapterMs, edgeMs);
  };

  /** End of the master timeline, 0 while the active angle is still open-ended. */
  const seekLimitMs = (): number =>
    timelineEndMs(sourceLimitMs(), stateRef.current.active, switchState.current.knownEndMs);

  // Only refs inside: stable for the whole session (PlayerSeekContext relies on it).
  const seekToMs = useCallback(
    (ms: number): void => {
      const adapter = adapterRef.current;
      const { active: current } = stateRef.current;
      if (!adapter || !current) return;
      const sourceLimit = sourceLimitMs();
      const limitMs = timelineEndMs(sourceLimit, current, switchState.current.knownEndMs);
      const target = Math.max(0, limitMs > 0 ? Math.min(limitMs, ms) : ms);
      const held = holdRef.current;
      if (held?.kind === 'loading') {
        moveLoading(target);
        return;
      }
      if (!angleCovers(target, current)) {
        // No picture here: the playhead still goes there, so tags and other angles fit.
        const resume = held ? held.resume : !adapter.paused;
        adapter.pause();
        clearShuttle();
        enterGap(target, resume);
        return;
      }
      const sourceMs = masterToSourceMs(target, current);
      adapter.seek((sourceLimit > 0 ? Math.min(sourceLimit, sourceMs) : sourceMs) / 1000);
      if (held) {
        setHold(null);
        if (held.resume) {
          setPlaying(true);
          void adapter.play();
        }
      }
    },
    [enterGap, holdRef, moveLoading, setHold],
  );

  // An alignment change (also by undo) can give the held playhead a picture again.
  useEffect(() => {
    if (hold?.kind === 'gap' && active && angleCovers(hold.masterMs, active)) {
      seekToMs(hold.masterMs);
    }
  }, [active, hold, seekToMs]);

  const playFrom = (ms: number): boolean => {
    const adapter = adapterRef.current;
    const { active: current } = stateRef.current;
    const target = Math.max(0, ms);
    if (!adapter || !current) return false;
    clearShuttle();
    if (!angleCovers(target, current)) {
      const other = sources.find((source) => angleCovers(target, source));
      if (!other) return false;
      adapter.pause();
      setHold({ kind: 'loading', masterMs: target, resume: true });
      selectAngle(other.id);
      return true;
    }
    seekToMs(target);
    if (holdRef.current) setResume(true);
    else void adapter.play();
    return true;
  };

  /**
   * Where the playhead is heading. The rendered time lags behind a running seek, so fast key
   * presses counted from it would swallow each other.
   */
  const playheadMs = (): number => {
    const adapter = adapterRef.current;
    const { active: current, currentMs } = stateRef.current;
    if (holdRef.current) return holdRef.current.masterMs;
    if (!adapter || !current) return currentMs;
    return Math.max(0, sourceToMasterMs(Math.round(adapter.currentTimeSec() * 1000), current));
  };

  const applySeekDelta = (deltaMs: number): void => {
    const { active: current } = stateRef.current;
    if (!current) return;
    const now = playheadMs();
    const durationMs = seekLimitMs();
    // A still-unknown live duration must not collapse a −5 s seek onto 0.
    const bound = durationMs > 0 ? durationMs : Math.max(now, now + Math.max(0, deltaMs));
    seekToMs(seekByMs(now, deltaMs, bound));
  };

  const applyFrameStep = (frames: number): void => {
    const adapter = adapterRef.current;
    const { active: current } = stateRef.current;
    if (!adapter || !current) return;
    const now = playheadMs();
    if (current.origin?.kind === 'youtube' && current.streaming) return;
    adapter.pause();
    clearShuttle();
    setResume(false);
    const durationMs = seekLimitMs();
    const bound = durationMs > 0 ? durationMs : Math.max(now, 1);
    seekToMs(seekByFrames(now, frames, current.fps, bound));
  };

  const setRate = (rate: number): void => {
    clearShuttle();
    setPlaybackRate(rate);
    adapterRef.current?.setRate(rate);
  };

  const togglePlayPause = (): void => {
    const adapter = adapterRef.current;
    const { active: current } = stateRef.current;
    if (!adapter) return;
    clearShuttle();
    const held = holdRef.current;
    if (held && current) {
      setResume(!held.resume);
      // Before the angle starts: play from its first picture. After its end the wish is kept
      // for the next seek or angle.
      if (held.kind === 'gap' && !held.resume && held.masterMs < current.offsetMs) {
        seekToMs(current.offsetMs);
      }
      return;
    }
    if (adapter.paused) {
      adapter.setRate(stateRef.current.playbackRate);
      void adapter.play();
    } else {
      adapter.pause();
    }
  };

  // Only refs inside, like seekToMs.
  const pause = useCallback((): void => {
    clearShuttle();
    setResume(false);
    adapterRef.current?.pause();
  }, [setResume]);

  const backToLive = (): void => {
    const adapter = adapterRef.current;
    if (!adapter || !stateRef.current.liveRecording) return;
    clearShuttle();
    setPlaybackRate(1);
    adapter.setRate(1);
    const edgeSec = adapter.liveEdgeSec?.() ?? adapter.seekableEndSec?.() ?? 0;
    if (holdRef.current?.kind === 'gap') setHold(null);
    if (edgeSec > 0) adapter.seek(edgeSec);
    void adapter.play();
  };

  const startReverseShuttle = (rate: number): void => {
    const adapter = adapterRef.current;
    const { active: current } = stateRef.current;
    if (!adapter || !current) return;
    adapter.pause();
    if (shuttleTimer.current !== null) clearInterval(shuttleTimer.current);
    // Browsers cannot play backwards: seek back by `rate` × the real elapsed time per tick, so
    // 2× reverse covers 2 s of video per second regardless of tick jitter or slow seeks.
    let lastTick = performance.now();
    shuttleTimer.current = setInterval(() => {
      const el = adapterRef.current;
      const live = stateRef.current.active;
      if (!el || !live) return;
      const tick = performance.now();
      // Start from the adapter time each tick so a ±5 s seek during the shuttle is kept.
      const durationMs = sourceLimitMs();
      const bound = durationMs > 0 ? durationMs : Math.max(el.currentTimeSec() * 1000, 1);
      // In source time; an angle that started earlier stops at master time 0.
      const firstMs = Math.max(0, masterToSourceMs(0, live));
      const positionMs = Math.max(
        firstMs,
        seekByMs(el.currentTimeSec() * 1000, -(tick - lastTick) * rate, bound),
      );
      lastTick = tick;
      el.seek(positionMs / 1000);
      if (positionMs <= firstMs) clearShuttle();
    }, REVERSE_SHUTTLE_TICK_MS);
  };

  const applyShuttle = (direction: 1 | -1): void => {
    const adapter = adapterRef.current;
    const { active: current, shuttle: currentShuttle } = stateRef.current;
    if (!adapter || !current) return;
    const held = holdRef.current;
    if (held?.kind === 'loading') return;
    if (held) {
      // Run into the footage from where it is missing; away from it there is nothing to play.
      const before = held.masterMs < current.offsetMs;
      if (before !== (direction === 1)) return;
      setResume(false);
      seekToMs(before ? current.offsetMs : current.offsetMs + current.durationMs);
    }
    const nextRate =
      currentShuttle?.direction === direction
        ? nextShuttleRate(currentShuttle.rate)
        : nextShuttleRate(null);
    setShuttle({ direction, rate: nextRate });
    if (direction === 1) {
      if (shuttleTimer.current !== null) {
        clearInterval(shuttleTimer.current);
        shuttleTimer.current = null;
      }
      adapter.setRate(nextRate);
      void adapter.play();
    } else {
      startReverseShuttle(nextRate);
    }
  };

  const selectAngleAt = (index: number): void => {
    const source = sources[index];
    if (source) selectAngle(source.id);
  };

  const onAction = (actionId: ActionId): void => {
    switch (actionId) {
      case 'player.playPause':
        togglePlayPause();
        break;
      case 'player.shuttleBack':
        applyShuttle(-1);
        break;
      case 'player.shuttleForward':
        applyShuttle(1);
        break;
      case 'player.seekBack5':
        applySeekDelta(-5000);
        break;
      case 'player.seekForward5':
        applySeekDelta(5000);
        break;
      case 'player.seekBack10':
        applySeekDelta(-10_000);
        break;
      case 'player.seekForward10':
        applySeekDelta(10_000);
        break;
      case 'player.seekBack30':
        applySeekDelta(-30_000);
        break;
      case 'player.frameBack':
        applyFrameStep(-1);
        break;
      case 'player.frameForward':
        applyFrameStep(1);
        break;
      case 'player.backToLive':
        backToLive();
        break;
      case 'player.angle1':
        selectAngleAt(0);
        break;
      case 'player.angle2':
        selectAngleAt(1);
        break;
      case 'player.angle3':
        selectAngleAt(2);
        break;
      case 'player.angle4':
        selectAngleAt(3);
        break;
      case 'player.togglePip':
        pip.toggle();
        break;
      case 'player.speed025':
        setRate(0.25);
        break;
      case 'player.speed05':
        setRate(0.5);
        break;
      case 'player.speed1':
        setRate(1);
        break;
      case 'player.speed2':
        setRate(2);
        break;
      default:
        break;
    }
  };

  // KEY-3 transport: every action id is dispatched through the keymap registry.
  const onTransportHotkey = ({ actionId }: { actionId: ActionId }): void => {
    onAction(actionId);
  };

  useHotkeys({
    overrides: keymap,
    activeScopes: ['player'],
    handlers: {
      'player.playPause': onTransportHotkey,
      'player.shuttleBack': onTransportHotkey,
      'player.shuttleForward': onTransportHotkey,
      'player.seekBack5': onTransportHotkey,
      'player.seekForward5': onTransportHotkey,
      'player.seekBack10': onTransportHotkey,
      'player.seekForward10': onTransportHotkey,
      'player.seekBack30': onTransportHotkey,
      'player.frameBack': onTransportHotkey,
      'player.frameForward': onTransportHotkey,
      'player.backToLive': onTransportHotkey,
      'player.angle1': onTransportHotkey,
      'player.angle2': onTransportHotkey,
      'player.angle3': onTransportHotkey,
      'player.angle4': onTransportHotkey,
      'player.togglePip': onTransportHotkey,
      'player.speed025': onTransportHotkey,
      'player.speed05': onTransportHotkey,
      'player.speed1': onTransportHotkey,
      'player.speed2': onTransportHotkey,
    },
  });

  // Delay is measured against the safe playable edge (liveSyncPosition), not the recorder
  // clock: hls.js sits a few segments behind, and that gap is still LIVE (3 s tolerance).
  const effectiveLiveEdgeMs = liveRecording && liveEdgeMs <= 0 ? recordedDurationMs : liveEdgeMs;
  const sourceDurationMs = active?.durationMs ?? 0;
  const liveDurationMs = liveRecording
    ? resolveLiveDurationMs(
        sourceDurationMs,
        adapterDurationMs,
        effectiveLiveEdgeMs,
        recordedDurationMs,
      )
    : sourceDurationMs;
  const activeEndMs =
    sourceDurationMs > 0 ? Math.max(0, sourceToMasterMs(sourceDurationMs, { offsetMs })) : 0;
  const spanMs = Math.max(
    knownEndMs,
    liveDurationMs > 0 ? sourceToMasterMs(liveDurationMs, { offsetMs }) : 0,
  );

  const value: PlayerControllerValue = {
    adapterRef,
    sources,
    active,
    currentMs,
    noPicture: hold?.kind === 'gap',
    playbackRate,
    shuttle,
    readOnly,
    keymap,
    setActiveId: selectAngle,
    refreshSources,
    importOpen,
    setImportOpen: (open: boolean) => {
      setImportOpen(open);
      if (!open) setYoutubePrefill('');
    },
    youtubePrefill,
    onImported: (list) => {
      setSources(list);
      // Main video first, then by age: the last one is the newest.
      showFromStart(list[list.length - 1]?.id ?? null);
    },
    togglePlayPause,
    pause,
    setRate,
    applyFrameStep,
    applySeekDelta,
    seekToMs,
    playFrom,
    backToLive,
    durationMs: activeEndMs,
    displayDurationMs: spanMs,
    // Without a running picture the button shows what the user asked for.
    playing: hold ? hold.resume : playing,
    timecode: formatTimecode(currentMs),
    durationCode: formatTimecode(spanMs),
    liveDvr: {
      active: liveRecording,
      behindLive: dvr.behindLive,
      delayMs: dvr.delayMs,
    },
    attachAdapter,
    angleSwitch: angles,
    pip,
  };

  const hasVideo = active !== null;
  const seekValue = useMemo(() => ({ seekToMs, hasVideo }), [seekToMs, hasVideo]);

  return (
    <PlayerContext.Provider value={value}>
      <PlayerSeekContext.Provider value={seekValue}>{children}</PlayerSeekContext.Provider>
    </PlayerContext.Provider>
  );
}
