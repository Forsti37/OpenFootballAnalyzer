// SPDX-License-Identifier: GPL-3.0-only
import type { VideoSourceDto } from '@ofa/ipc';
import { Button } from '@ofa/ui';
import { angleCovers, masterToSourceMs } from '@ofa/core';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { WebstreamPanel } from '../live/webstream-panel';
import { WindowCaptureDialog } from '../live/window-capture-dialog';
import { AngleVideo } from './angle-video';
import { createHtmlVideoAdapter } from './html-video-adapter';
import { ImportVideoDialog } from './import-video-dialog';
import { PipFrame } from './pip-frame';
import { SourceBar } from './source-bar';
import { usePlayerController } from './use-player-controller';
import { createYoutubeAdapter } from './youtube-adapter';

/** F1–F4. Every loaded angle costs a decoder and buffer, so further videos load on switching. */
const MAX_LOADED_ANGLES = 4;

export function VideoPane({ overlay }: { overlay?: ReactNode }): React.JSX.Element {
  const { t } = useTranslation();
  const {
    attachAdapter,
    sources,
    active,
    noPicture,
    angleSwitch,
    pip,
    importOpen,
    setImportOpen,
    onImported,
    applyFrameStep,
    readOnly,
    refreshSources,
    youtubePrefill,
  } = usePlayerController();
  // Bumped by "Erneut versuchen": remounts the <video> so the stream request starts over.
  const [retries, setRetries] = useState<Readonly<Record<string, number>>>({});
  const [captureOpen, setCaptureOpen] = useState(false);
  const openCapture = (): void => {
    setCaptureOpen(true);
  };
  const [failedKeys, setFailedKeys] = useState<ReadonlySet<string>>(new Set());
  const keyOf = (source: VideoSourceDto): string =>
    `${source.id}:${source.mediaUrl}:${String(retries[source.id] ?? 0)}`;
  const videoKey = active ? keyOf(active) : null;
  const videoFailed = videoKey !== null && failedKeys.has(videoKey);
  const retryActive = (): void => {
    if (!active) return;
    const { id } = active;
    setRetries((all) => ({ ...all, [id]: (all[id] ?? 0) + 1 }));
  };
  const activeId = active?.id ?? null;
  const activeMediaUrl = active?.mediaUrl ?? null;
  const { videoPool, takeHandoff, rememberPosition, releaseLoading, enterGap } = angleSwitch;

  // Latest source for effects that must not remount the player when only its offset or name changes.
  const activeRef = useRef(active);
  const noPictureRef = useRef(noPicture);
  useLayoutEffect(() => {
    activeRef.current = active;
    noPictureRef.current = noPicture;
  });
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const youtubeStreaming = active !== null && active.origin?.kind === 'youtube' && active.streaming;
  const youtubeMediaUrl = youtubeStreaming ? active.mediaUrl : '';
  const [youtubeError, setYoutubeError] = useState<'offline' | 'embed' | null>(null);

  useLayoutEffect(() => {
    if (youtubeStreaming) return;
    const source = activeRef.current;
    const video = activeId === null ? undefined : videoPool.current.get(activeId);
    if (!video || !source) {
      attachAdapter(null);
      return;
    }
    const adapter = createHtmlVideoAdapter(
      video,
      activeMediaUrl ? { mediaUrl: activeMediaUrl } : {},
    );
    attachAdapter(adapter);
    // Another angle, a retry or a finished download: take over the playhead and play state.
    const handoff = takeHandoff(source.id);
    let offTime: (() => void) | undefined;
    let disposed = false;
    const arrive = (): void => {
      if (!handoff) {
        // An angle that started before the main video begins at master time 0, not earlier.
        if (source.offsetMs < 0) adapter.seek(-source.offsetMs / 1000);
        return;
      }
      let requestedMs: number | null = null;
      const finish = (): void => {
        offTime?.();
        if (!handoff.playing) {
          adapter.pause();
          releaseLoading();
          return;
        }
        // Keep the hold until it really runs; the user may still pause or leave until then.
        void adapter
          .play()
          .catch(() => undefined)
          .then(() => {
            if (disposed) return;
            if (!handoff.playing) adapter.pause();
            if (!handoff.atLiveEdge && handoff.masterMs !== requestedMs) {
              // The user seeked while playback was starting.
              offTime = adapter.subscribe('time', step);
              step();
              return;
            }
            releaseLoading();
          });
      };
      if (handoff.prepared) {
        releaseLoading();
        return;
      }
      // The hand-over is read again on every step: the user may seek or pause while loading.
      const step = (): void => {
        if (handoff.atLiveEdge) {
          // hls.js jumps to the edge by itself; before that the element still says 0.
          if (video.currentTime > 0) finish();
          return;
        }
        if (requestedMs === handoff.masterMs) {
          if (!video.seeking) finish();
          return;
        }
        requestedMs = handoff.masterMs;
        const sourceMs = Math.max(0, masterToSourceMs(requestedMs, source));
        if (!angleCovers(requestedMs, source)) {
          offTime?.();
          enterGap(requestedMs, handoff.playing);
        }
        adapter.seek(sourceMs / 1000);
      };
      if (noPictureRef.current) {
        // Nothing to show here; stand at the nearest picture until the playhead moves.
        adapter.seek(Math.max(0, masterToSourceMs(handoff.masterMs, source)) / 1000);
        releaseLoading();
        return;
      }
      offTime = adapter.subscribe('time', step);
      step();
    };
    if (video.readyState >= HTMLMediaElement.HAVE_METADATA) arrive();
    else video.addEventListener('loadedmetadata', arrive, { once: true });
    return () => {
      // Never seek/play an element after the source switched away.
      disposed = true;
      video.removeEventListener('loadedmetadata', arrive);
      offTime?.();
      rememberPosition(
        activeRef.current?.id === source.id ? activeRef.current : source,
        video.currentTime,
        !video.paused && !video.ended,
      );
      adapter.destroy();
      video.pause();
      attachAdapter(null);
    };
  }, [
    videoKey,
    activeId,
    activeMediaUrl,
    attachAdapter,
    youtubeStreaming,
    videoPool,
    takeHandoff,
    rememberPosition,
    releaseLoading,
    enterGap,
  ]);

  useLayoutEffect(() => {
    if (!youtubeStreaming || activeId === null) return;
    const iframe = iframeRef.current;
    const source = activeRef.current;
    if (!iframe || !source) return;
    let origin = 'https://www.youtube-nocookie.com';
    try {
      origin = new URL(youtubeMediaUrl).origin;
    } catch {
      origin = 'https://www.youtube-nocookie.com';
    }
    let detach: (() => void) | undefined;
    const mount = (): void => {
      detach?.();
      const target = iframe.contentWindow;
      if (!target) return;
      const adapter = createYoutubeAdapter({ target, origin });
      attachAdapter(adapter);
      setYoutubeError(null);
      const onMessage = (event: MessageEvent): void => {
        if (event.source !== target) return;
        adapter.handleMessage(event.data, event.origin);
      };
      window.addEventListener('message', onMessage);
      // A seek posted before the embed is ready is dropped, so restore the playhead on 'ready'.
      // mount() may run twice (existing contentWindow, then 'load'): an unapplied resume survives.
      const handoff = takeHandoff(activeId);
      let resumeDone = handoff === null;
      const offReady = adapter.subscribe('ready', () => {
        if (!resumeDone && handoff) {
          resumeDone = true;
          adapter.seek(Math.max(0, masterToSourceMs(handoff.masterMs, source)) / 1000);
          if (handoff.playing) void adapter.play();
          releaseLoading();
        }
        const durationMs = Math.round(adapter.reportedDurationSec() * 1000);
        if (durationMs > 0) {
          void window.ofa.source
            .setRemoteMeta({ sourceId: activeId, durationMs })
            .then((result) => {
              if (result.ok) refreshSources(activeId);
            });
        }
      });
      const offError = adapter.subscribe('error', () => {
        const code = adapter.lastErrorCode();
        setYoutubeError(code === 100 || code === 101 || code === 150 ? 'embed' : 'offline');
      });
      const timeout = window.setTimeout(() => {
        if (adapter.durationSec() === 0 && adapter.lastErrorCode() === null) {
          setYoutubeError('offline');
        }
      }, 12_000);
      detach = () => {
        window.clearTimeout(timeout);
        window.removeEventListener('message', onMessage);
        offReady();
        offError();
        // An unapplied hand-over is still stored and wins over this position.
        if (resumeDone) rememberPosition(source, adapter.currentTimeSec(), !adapter.paused);
        adapter.destroy();
        attachAdapter(null);
      };
    };
    iframe.addEventListener('load', mount);
    if (iframe.contentWindow) mount();
    return () => {
      iframe.removeEventListener('load', mount);
      detach?.();
    };
  }, [
    youtubeStreaming,
    activeId,
    youtubeMediaUrl,
    attachAdapter,
    videoKey,
    refreshSources,
    takeHandoff,
    rememberPosition,
    releaseLoading,
  ]);

  // A small angle that is not shown any more would run on unseen.
  const pipId = pip.source?.id ?? null;
  useLayoutEffect(() => {
    for (const [id, video] of videoPool.current) {
      if (id !== activeId && id !== pipId) video.pause();
    }
  }, [activeId, pipId, videoPool]);

  // Local angles stay loaded for fast switching; streams only load while they are shown.
  const loaded = sources.filter(
    (source, index) =>
      (source.id === activeId && !youtubeStreaming) ||
      source.id === pip.source?.id ||
      (index < MAX_LOADED_ANGLES && !source.streaming),
  );

  return (
    <div className="flex h-full min-h-0 flex-col bg-bg" data-testid="video-player">
      <SourceBar />
      <section
        className="relative flex min-h-0 flex-1 items-center justify-center"
        aria-label={t('layout.video')}
        onWheel={(event) => {
          if (!active) return;
          event.preventDefault();
          applyFrameStep(event.deltaY > 0 ? 1 : -1);
        }}
      >
        {loaded.map((source) => {
          const key = keyOf(source);
          return (
            <AngleVideo
              key={key}
              source={source}
              active={source.id === activeId}
              small={source.id === pip.source?.id}
              visible={!noPicture}
              pool={videoPool}
              onError={() => {
                setFailedKeys((keys) => new Set(keys).add(key));
              }}
            />
          );
        })}
        {pip.source && videoKey !== null && (
          <PipFrame
            source={pip.source}
            playersKey={`${videoKey} ${keyOf(pip.source)}`}
            failed={failedKeys.has(keyOf(pip.source))}
          />
        )}
        {overlay}
        {active && noPicture && (
          <p
            className="relative rounded-sm border border-border bg-surface-1 px-3 py-2 text-sm text-fg-muted"
            role="status"
            data-testid="angle-no-picture"
          >
            {t('player.angle.noPicture', { angle: active.label })}
          </p>
        )}
        {active && sources.length > 1 && !videoFailed && (
          <p
            className="absolute right-2 top-2 z-10 max-w-64 truncate rounded-sm border border-border bg-surface-1 px-2 py-1 text-xs"
            aria-label={t('player.angle.badge', { angle: active.label })}
            data-testid="angle-badge"
          >
            {active.label}
          </p>
        )}
        {active && youtubeStreaming ? (
          <iframe
            ref={iframeRef}
            key={videoKey}
            title={active.label}
            className={`h-full w-full bg-bg ${noPicture ? 'invisible' : ''}`}
            src={active.mediaUrl}
            sandbox="allow-scripts allow-same-origin allow-presentation"
            allow="autoplay; encrypted-media"
            data-testid="youtube-element"
            data-source-id={active.id}
          />
        ) : active ? null : (
          <div className="flex flex-col items-center gap-3 px-4 text-center">
            <p className="text-sm text-fg-muted">{t('layout.videoEmpty')}</p>
            <Button
              variant="primary"
              onClick={() => {
                setImportOpen(true);
              }}
            >
              {t('player.import.open')}
            </Button>
          </div>
        )}
        {active && youtubeStreaming && (
          <p
            className="absolute bottom-2 left-2 rounded-sm border border-border bg-surface-1 px-2 py-1 text-2xs text-fg-muted"
            role="status"
          >
            {t('player.youtubeFrameHint')}
          </p>
        )}
        {active && youtubeStreaming && youtubeError && (
          <div
            className="absolute inset-x-2 top-2 flex items-center justify-between gap-3 rounded-sm border border-border bg-surface-1 px-3 py-2 text-sm"
            role="alert"
            data-testid="video-error"
          >
            <span>
              {youtubeError === 'embed'
                ? t('player.videoError.youtubeEmbed')
                : t('player.videoError.youtube')}
            </span>
            <Button
              size="sm"
              data-testid="video-error-retry"
              onClick={() => {
                setYoutubeError(null);
                retryActive();
              }}
            >
              {t('player.videoError.retry')}
            </Button>
          </div>
        )}
        {active && !youtubeStreaming && videoFailed && (
          <div
            className="absolute inset-x-2 top-2 flex items-center justify-between gap-3 rounded-sm border border-border bg-surface-1 px-3 py-2 text-sm"
            role="alert"
            data-testid="video-error"
          >
            <span>
              {active.origin?.kind === 'live'
                ? t('player.videoError.live')
                : active.streaming
                  ? t('player.videoError.drive')
                  : t('player.videoError.local')}
            </span>
            <Button
              size="sm"
              data-testid="video-error-retry"
              onClick={() => {
                retryActive();
              }}
            >
              {t('player.videoError.retry')}
            </Button>
          </div>
        )}
        {active?.codecWarning && (
          <p
            // Next to the small picture, not under it.
            className={`absolute bottom-2 left-2 rounded-sm border border-border bg-surface-1 px-2 py-1 text-2xs text-fg-muted ${
              pip.source ? 'max-w-1/2' : 'right-2'
            }`}
            role="status"
          >
            {t('player.codecWarning', {
              video: active.videoCodec,
              audio: active.audioCodec ?? t('player.noAudio'),
            })}
          </p>
        )}
      </section>

      <WebstreamPanel readOnly={readOnly} onRecorded={onImported} onCaptureWindow={openCapture} />

      <ImportVideoDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={onImported}
        readOnly={readOnly}
        key={youtubePrefill}
        youtubePrefill={youtubePrefill}
        onCaptureWindow={openCapture}
      />

      <WindowCaptureDialog
        open={captureOpen}
        onOpenChange={setCaptureOpen}
        onRecorded={onImported}
        readOnly={readOnly}
      />
    </div>
  );
}
