// SPDX-License-Identifier: GPL-3.0-only
// SYNC-3: keeps the small angle on the big one and lies over it as the "swap" button. The <video>
// itself stays in the angle stack, so swapping never reloads it.
import { angleCovers, frameDurationMs, masterToSourceMs, sourceToMasterMs } from '@ofa/core';
import type { VideoSourceDto } from '@ofa/ipc';
import { useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { followVideo, type Follow } from './follow-video';
import { PIP_BOX } from './pip-box';
import { usePlayerController } from './use-player-controller';

export interface PipFrameProps {
  source: VideoSourceDto;
  /** Identifies both mounted players: a retry or a finished download replaces the element. */
  playersKey: string;
  /** The video could not be loaded. */
  failed: boolean;
}

export function PipFrame({ source, playersKey, failed }: PipFrameProps): React.JSX.Element {
  const { t } = useTranslation();
  const { active, currentMs, noPicture, angleSwitch, setActiveId } = usePlayerController();
  const { videoPool, holdRef, isPending, abandoned } = angleSwitch;
  const offsets = useRef({ active: 0, small: source });
  useLayoutEffect(() => {
    offsets.current = { active: active?.offsetMs ?? 0, small: source };
  });
  const follow = useRef<Follow | null>(null);
  const activeId = active?.id ?? null;
  const { id } = source;
  const frameMs = frameDurationMs(source.fps);

  // Layout effect: it has to let go in the same commit in which the small angle becomes the big
  // one, or the pause of the old big one would still stop it.
  useLayoutEffect(() => {
    const leader = activeId === null ? undefined : videoPool.current.get(activeId);
    const follower = videoPool.current.get(id);
    if (!leader || !follower) return;
    const current = followVideo(leader, follower, {
      frameMs,
      enabled: () => !isPending(id),
      toFollowerMs: (leaderMs) => {
        const { active: offsetMs, small } = offsets.current;
        // Without a picture of its own (or still loading) the big one is not where the playhead is.
        const masterMs = holdRef.current?.masterMs ?? sourceToMasterMs(leaderMs, { offsetMs });
        return angleCovers(masterMs, small) ? masterToSourceMs(masterMs, small) : null;
      },
    });
    follow.current = current;
    return () => {
      current.stop();
      follow.current = null;
    };
  }, [activeId, id, playersKey, frameMs, videoPool, holdRef, isPending]);

  // No event of the big player tells about these: a held playhead that moves, an undone offset,
  // a switch to this angle that was called off.
  const heldMs = noPicture ? currentMs : null;
  const activeOffsetMs = active?.offsetMs ?? 0;
  useLayoutEffect(() => {
    follow.current?.sync();
  }, [heldMs, activeOffsetMs, source.offsetMs, abandoned]);

  return (
    <button
      type="button"
      className={`${PIP_BOX} z-20 flex flex-col justify-end hover:border-accent`}
      aria-label={t('player.pip.swap', { angle: source.label })}
      title={t('player.pip.swap', { angle: source.label })}
      data-testid="pip-swap"
      onClick={(event) => {
        // Space must keep playing instead of swapping again.
        event.currentTarget.blur();
        setActiveId(id);
      }}
    >
      {(failed || !angleCovers(currentMs, source)) && (
        <span
          className="flex flex-1 items-center justify-center bg-bg px-2 text-xs text-fg-muted"
          data-testid={failed ? 'pip-failed' : 'pip-no-picture'}
        >
          {failed
            ? t('player.pip.failed', { angle: source.label })
            : t('player.angle.noPicture', { angle: source.label })}
        </span>
      )}
      <span className="max-w-full self-start truncate rounded-sm bg-surface-1 px-1.5 py-0.5 text-2xs">
        {source.label}
      </span>
    </button>
  );
}
