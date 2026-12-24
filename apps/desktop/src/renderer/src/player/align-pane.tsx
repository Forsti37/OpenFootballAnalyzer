// SPDX-License-Identifier: GPL-3.0-only
// One half of the align view: video, scrubber and its own time. Clicking it takes control and sound.
import { formatTimecode, frameDurationMs } from '@ofa/core';
import type { VideoSourceDto } from '@ofa/ipc';
import { cn } from '@ofa/ui';
import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';

export interface AlignPaneProps {
  heading: string;
  source: VideoSourceDto;
  videoRef: RefObject<HTMLVideoElement | null>;
  selected: boolean;
  onSelect: () => void;
  positionMs: number;
  onSeek: (sourceMs: number) => void;
  /** The linked angle has no picture at this moment. */
  missing?: boolean;
  /** The video could not be loaded. */
  failed: boolean;
  onFailed: () => void;
  testId: string;
}

export function AlignPane({
  heading,
  source,
  videoRef,
  selected,
  onSelect,
  positionMs,
  onSeek,
  missing = false,
  failed,
  onFailed,
  testId,
}: AlignPaneProps): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <section
      className={cn(
        'flex min-w-0 flex-col gap-2 rounded-md border bg-bg p-2',
        selected ? 'border-accent' : 'border-border',
      )}
      aria-label={`${heading}: ${source.label}`}
    >
      <button
        type="button"
        className="relative block w-full"
        aria-pressed={selected}
        aria-label={t('player.align.select', { angle: source.label })}
        data-testid={`${testId}-select`}
        onClick={onSelect}
      >
        <video
          ref={videoRef}
          src={source.mediaUrl}
          preload="auto"
          muted={!selected}
          className={cn('aspect-video w-full object-contain', missing && 'invisible')}
          data-testid={testId}
          onError={onFailed}
        />
        {missing && (
          <span className="absolute inset-0 flex items-center justify-center text-sm text-fg-muted">
            {t('player.align.noPicture')}
          </span>
        )}
      </button>
      {failed && (
        <p role="alert" className="text-sm text-rating-bad">
          {t('player.align.videoError', { angle: source.label })}
        </p>
      )}
      <input
        type="range"
        min={0}
        max={source.durationMs}
        step={Math.max(1, Math.round(frameDurationMs(source.fps)))}
        value={Math.min(positionMs, source.durationMs)}
        aria-label={t('player.align.position', { angle: source.label })}
        aria-valuetext={formatTimecode(positionMs)}
        className="h-8 w-full accent-accent"
        onPointerDown={onSelect}
        onFocus={onSelect}
        onChange={(event) => {
          onSeek(event.target.valueAsNumber);
        }}
        // Hotkeys are off while an input has focus: hand the keyboard back after dragging.
        onPointerUp={(event) => {
          event.currentTarget.blur();
        }}
      />
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="min-w-0 truncate" title={source.label}>
          <span className="text-fg-muted">{heading}</span> {source.label}
        </span>
        <span className="font-mono tabular-nums" data-testid={`${testId}-time`}>
          {formatTimecode(positionMs)}
        </span>
      </div>
    </section>
  );
}
