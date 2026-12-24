// SPDX-License-Identifier: GPL-3.0-only
// One <video> of the angle stack. Local angles stay mounted, paused and muted while hidden, so
// F1–F4 only has to seek (SYNC-3). Sound always comes from the visible angle.
import type { VideoSourceDto } from '@ofa/ipc';
import { useCallback, type RefObject } from 'react';
import { isHlsUrl } from '../live/live-status';
import { PIP_BOX } from './pip-box';

export interface AngleVideoProps {
  source: VideoSourceDto;
  active: boolean;
  /** Shown small over the active angle. */
  small: boolean;
  /** False while the angle has no picture at the current master time. */
  visible: boolean;
  pool: RefObject<Map<string, HTMLVideoElement>>;
  onError: () => void;
}

export function AngleVideo({
  source,
  active,
  small,
  visible,
  pool,
  onError,
}: AngleVideoProps): React.JSX.Element {
  const { id } = source;
  const register = useCallback(
    (element: HTMLVideoElement | null) => {
      if (!element) return;
      const videos = pool.current;
      videos.set(id, element);
      return () => {
        if (videos.get(id) === element) videos.delete(id);
      };
    },
    [id, pool],
  );
  return (
    <video
      ref={register}
      className={
        small
          ? `${PIP_BOX} z-10 bg-bg object-contain`
          : `absolute inset-0 m-auto max-h-full max-w-full bg-bg ${
              active && visible ? '' : 'invisible'
            }`
      }
      // hls.js owns the src of live playlists (MSE blob), so React must not set it.
      src={isHlsUrl(source.mediaUrl) ? undefined : source.mediaUrl}
      preload="auto"
      controls={false}
      muted={!active}
      onError={onError}
      data-testid={active ? 'video-element' : small ? 'video-pip' : 'video-standby'}
      data-source-id={id}
      data-fps-num={source.fps.num}
      data-fps-den={source.fps.den}
    />
  );
}
