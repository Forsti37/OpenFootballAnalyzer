// SPDX-License-Identifier: GPL-3.0-only
import type { KeymapOverrides } from '@ofa/core';
import type { VideoSourceDto } from '@ofa/ipc';
import { createContext, type RefObject } from 'react';
import type { MediaAdapter } from './media-adapter';
import type { AngleSwitch } from './use-angle-switch';
import type { Pip } from './use-pip';

export interface PlayerControllerValue {
  adapterRef: RefObject<MediaAdapter | null>;
  sources: VideoSourceDto[];
  active: VideoSourceDto | null;
  /** Playhead on the master timeline (ADR 0003), whichever angle is shown. */
  currentMs: number;
  /** The active angle has no picture at `currentMs` (started later or ended earlier). */
  noPicture: boolean;
  playbackRate: number;
  shuttle: { direction: 1 | -1; rate: number } | null;
  readOnly: boolean;
  /** User overrides, for hotkey chips that show the real binding. */
  keymap: KeymapOverrides;
  /** Shows another angle at the same master time. */
  setActiveId: (id: string) => void;
  refreshSources: (preferId?: string) => void;
  importOpen: boolean;
  setImportOpen: (open: boolean) => void;
  youtubePrefill: string;
  onImported: (sources: VideoSourceDto[]) => void;
  togglePlayPause: () => void;
  /** Pauses, also an angle that is still loading. */
  pause: () => void;
  setRate: (rate: number) => void;
  applyFrameStep: (frames: number) => void;
  /** Seeks by a signed delta (transport −5/−10/−30 / +5). */
  applySeekDelta: (deltaMs: number) => void;
  /** Seeks to master-timeline ms (clamped); no-op without a video. */
  seekToMs: (ms: number) => void;
  /**
   * Plays from a master time, in another angle when the shown one has no picture there.
   * False (and nothing happens) when no angle has one.
   */
  playFrom: (ms: number) => boolean;
  /** Jumps to the live edge, restores 1× and plays. No-op unless the source is still live HLS. */
  backToLive: () => void;
  /**
   * End of the active angle on the master timeline, 0 without a video or while its length is
   * unknown (the live HLS playlist is still the source).
   */
  durationMs: number;
  /**
   * Transport clock and timeline span: 0 to the end of the angle that ends last, growing with
   * a running recording.
   */
  displayDurationMs: number;
  playing: boolean;
  timecode: string;
  durationCode: string;
  liveDvr: { active: boolean; behindLive: boolean; delayMs: number };
  /** Video pane registers the adapter for the mounted player. */
  attachAdapter: (adapter: MediaAdapter | null) => void;
  /** Hand-over of the playhead between players; for the video pane only. */
  angleSwitch: Pick<
    AngleSwitch,
    | 'videoPool'
    | 'takeHandoff'
    | 'rememberPosition'
    | 'releaseLoading'
    | 'enterGap'
    | 'holdRef'
    | 'isPending'
    | 'abandoned'
  >;
  /** Small second angle (SYNC-3). */
  pip: Pip;
}

export const PlayerContext = createContext<PlayerControllerValue | null>(null);

/**
 * Stable slice for components that only seek (tag list): it does not change on every clock
 * tick, so subscribers don't re-render while the video plays.
 */
export interface PlayerSeekValue {
  seekToMs: (ms: number) => void;
  hasVideo: boolean;
}

export const PlayerSeekContext = createContext<PlayerSeekValue | null>(null);
