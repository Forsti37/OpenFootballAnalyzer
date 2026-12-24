// SPDX-License-Identifier: GPL-3.0-only
// Transport dock per DESIGN.md §3: −30/−10/−5, play, +5, speeds, frame step, LIVE DVR.
import { formatLiveDelay } from '@ofa/core';
import { Button } from '@ofa/ui';
import { Pause, Play } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatSpeed } from './format-speed';
import { usePlayerController } from './use-player-controller';

const PLAYBACK_RATES = [0.25, 0.5, 1, 2] as const;

export function TransportBar(): React.JSX.Element {
  const { t } = useTranslation();
  const {
    active,
    playbackRate,
    shuttle,
    timecode,
    durationCode,
    togglePlayPause,
    setRate,
    setImportOpen,
    playing,
    applySeekDelta,
    applyFrameStep,
    backToLive,
    liveDvr,
  } = usePlayerController();

  const displayedRate = shuttle?.direction === 1 ? shuttle.rate : playbackRate;
  const youtubeStreaming = active?.origin?.kind === 'youtube' && active.streaming;

  return (
    <div
      className="flex h-full min-h-8 flex-wrap items-center gap-2 border-t border-border bg-surface-1 px-3 py-1"
      role="toolbar"
      aria-label={t('layout.transport')}
      data-testid="transport-bar"
    >
      <span className="font-mono text-sm tabular-nums" data-testid="timecode">
        {timecode}
      </span>
      <span className="font-mono text-2xs text-fg-faint">/ {durationCode}</span>
      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          size="sm"
          className="min-w-10 font-mono text-2xs"
          disabled={!active}
          title={t('keymap.actions.player.seekBack30')}
          aria-label={t('keymap.actions.player.seekBack30')}
          data-testid="seek-back-30"
          onClick={() => {
            applySeekDelta(-30_000);
          }}
        >
          {t('player.transport.seekBack30')}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="min-w-10 font-mono text-2xs"
          disabled={!active}
          title={t('keymap.actions.player.seekBack10')}
          aria-label={t('keymap.actions.player.seekBack10')}
          data-testid="seek-back-10"
          onClick={() => {
            applySeekDelta(-10_000);
          }}
        >
          {t('player.transport.seekBack10')}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="min-w-10 font-mono text-2xs"
          disabled={!active}
          title={t('keymap.actions.player.seekBack5')}
          aria-label={t('keymap.actions.player.seekBack5')}
          data-testid="seek-back-5"
          onClick={() => {
            applySeekDelta(-5000);
          }}
        >
          {t('player.transport.seekBack5')}
        </Button>
      </div>
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('keymap.actions.player.playPause')}
        title={t('keymap.actions.player.playPause')}
        disabled={!active}
        onClick={() => {
          togglePlayPause();
        }}
      >
        {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="min-w-10 font-mono text-2xs"
        disabled={!active}
        title={t('keymap.actions.player.seekForward5')}
        aria-label={t('keymap.actions.player.seekForward5')}
        data-testid="seek-forward-5"
        onClick={() => {
          applySeekDelta(5000);
        }}
      >
        {t('player.transport.seekForward5')}
      </Button>
      <div className="flex items-center gap-1">
        {PLAYBACK_RATES.map((rate) => (
          <Button
            key={rate}
            variant={playbackRate === rate && !shuttle ? 'secondary' : 'ghost'}
            size="sm"
            className="min-w-10 text-2xs"
            disabled={!active}
            aria-pressed={playbackRate === rate && !shuttle}
            title={
              rate === 0.25
                ? t('keymap.actions.player.speed025')
                : rate === 0.5
                  ? t('keymap.actions.player.speed05')
                  : rate === 1
                    ? t('keymap.actions.player.speed1')
                    : t('keymap.actions.player.speed2')
            }
            data-testid={`speed-${String(rate).replace('.', '')}`}
            onClick={() => {
              setRate(rate);
            }}
          >
            {formatSpeed(rate)}
          </Button>
        ))}
      </div>
      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          size="icon"
          disabled={!active || youtubeStreaming}
          title={t('keymap.actions.player.frameBack')}
          aria-label={t('keymap.actions.player.frameBack')}
          data-testid="frame-back"
          onClick={() => {
            applyFrameStep(-1);
          }}
        >
          {t('player.transport.frameBack')}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          disabled={!active || youtubeStreaming}
          title={t('keymap.actions.player.frameForward')}
          aria-label={t('keymap.actions.player.frameForward')}
          data-testid="frame-forward"
          onClick={() => {
            applyFrameStep(1);
          }}
        >
          {t('player.transport.frameForward')}
        </Button>
      </div>
      <span className="font-mono text-2xs text-fg-muted" data-testid="playback-rate">
        {shuttle
          ? t('player.shuttle', {
              direction: shuttle.direction === 1 ? '→' : '←',
              rate: formatSpeed(shuttle.rate),
            })
          : formatSpeed(displayedRate)}
      </span>
      {liveDvr.active && (
        <Button
          variant={liveDvr.behindLive ? 'secondary' : 'ghost'}
          size="sm"
          className="min-h-8 gap-1 font-semibold text-live"
          title={t('keymap.actions.player.backToLive')}
          aria-label={t('keymap.actions.player.backToLive')}
          data-testid="back-to-live"
          data-behind-live={liveDvr.behindLive || undefined}
          onClick={() => {
            backToLive();
          }}
        >
          {liveDvr.behindLive ? t('keymap.actions.player.backToLive') : t('live.badge')}
          {liveDvr.behindLive && (
            <span className="font-mono tabular-nums" data-testid="live-delay">
              {formatLiveDelay(liveDvr.delayMs)}
            </span>
          )}
        </Button>
      )}
      <div className="ml-auto flex items-center gap-2">
        {active && (
          <span className="max-w-48 truncate text-2xs text-fg-muted" title={active.label}>
            {active.label}
          </span>
        )}
        <Button
          variant="secondary"
          onClick={() => {
            setImportOpen(true);
          }}
        >
          {t('player.import.open')}
        </Button>
      </div>
    </div>
  );
}
