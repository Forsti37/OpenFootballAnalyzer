// SPDX-License-Identifier: GPL-3.0-only
// Source switcher + Drive origin badge + "download streamed source" action (SRC-3).
import type { SourceDownloadError } from '@ofa/ipc';
import { Button, Dialog, DialogContent } from '@ofa/ui';
import { Pencil } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatMb } from '../live/live-status';
import { refreshLiveStatus, useLiveStatus } from '../live/use-live-status';
import { AngleDialog } from './angle-dialog';
import { AlignAction } from './align-action';
import { AngleStrip } from './angle-strip';
import { PipAction } from './pip-action';
import { usePlayerController } from './use-player-controller';

const DOWNLOAD_JOBS = new Set(['source.drive-download', 'source.youtube-download']);
const DOWNLOAD_JOB_ERRORS: readonly SourceDownloadError[] = [
  'unavailable',
  'private',
  'offline',
  'failed',
];

function isDownloadJobError(value: string | undefined): value is SourceDownloadError {
  return DOWNLOAD_JOB_ERRORS.some((code) => code === value);
}

export function SourceBar(): React.JSX.Element | null {
  const { t } = useTranslation();
  const { sources, active, readOnly } = usePlayerController();
  const [renameId, setRenameId] = useState<string | null>(null);
  const jobId = useRef<string | null>(null);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<SourceDownloadError | 'job' | null>(null);
  const [rightsOpen, setRightsOpen] = useState(false);
  const [dontAsk, setDontAsk] = useState(false);
  const liveStatus = useLiveStatus();
  const [segmentsOpen, setSegmentsOpen] = useState(false);
  const [segmentsError, setSegmentsError] = useState(false);
  const [freedBytes, setFreedBytes] = useState<number | null>(null);

  useEffect(() => {
    return window.ofa.jobs.onProgress((event) => {
      if (!DOWNLOAD_JOBS.has(event.type)) return;
      // The first events can arrive before download() resolved with the job id.
      if (jobId.current !== null && event.jobId !== jobId.current) return;
      if (event.status === 'queued' || event.status === 'running') {
        setProgress(event.progress);
        return;
      }
      jobId.current = null;
      setCancelId(null);
      setProgress(null);
      // Success refreshes the sources in the player controller; cancelling is not an error.
      if (event.status === 'failed') {
        setError(isDownloadJobError(event.error) ? event.error : 'job');
      }
    });
  }, []);

  if (!active) return null;
  const renaming = sources.find((source) => source.id === renameId);

  const download = async (): Promise<void> => {
    setError(null);
    if (active.origin?.kind === 'youtube') {
      const rights = await window.ofa.youtube.rightsSkip();
      if (!rights.skip) {
        setRightsOpen(true);
        return;
      }
    }
    await startDownload();
  };

  const startDownload = async (): Promise<void> => {
    setError(null);
    setProgress(0);
    try {
      const result = await window.ofa.source.download(active.id);
      if (result.ok) {
        jobId.current = result.jobId;
        setCancelId(result.jobId);
      } else {
        setProgress(null);
        setError(result.error);
      }
    } catch {
      setProgress(null);
      setError('failed');
    }
  };

  const liveRecording = liveStatus?.recordings.find((r) => r.sourceId === active.id) ?? null;
  const reconnecting = liveRecording?.state === 'reconnecting';
  const liveStreaming = reconnecting || liveRecording?.state === 'recording';
  const canDeleteSegments =
    active.origin?.kind === 'live' &&
    liveRecording?.state === 'finalized' &&
    liveRecording.segmentsKept;

  const deleteSegments = async (): Promise<void> => {
    setSegmentsOpen(false);
    setSegmentsError(false);
    try {
      const result = await window.ofa.live.deleteSegments(active.id);
      if (result.ok) setFreedBytes(result.freedBytes);
      else setSegmentsError(true);
    } catch {
      setSegmentsError(true);
    }
    await refreshLiveStatus();
  };

  const downloading = progress !== null;
  const percent = String(Math.round((progress ?? 0) * 100));

  return (
    <div
      className="flex min-h-8 shrink-0 items-center gap-2 border-b border-border bg-surface-1 px-2 text-xs"
      data-testid="source-bar"
    >
      {sources.length > 1 ? (
        <AngleStrip />
      ) : (
        <span className="min-w-0 truncate text-fg-muted" title={active.label}>
          {active.label}
        </span>
      )}
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('player.angle.rename')}
        title={t('player.angle.rename')}
        data-testid="angle-rename"
        disabled={readOnly}
        onClick={() => {
          setRenameId(active.id);
        }}
      >
        <Pencil aria-hidden />
      </Button>
      <AlignAction />
      <PipAction />

      {active.origin?.kind === 'youtube' && (
        <span
          className="rounded-sm border border-border bg-surface-2 px-1.5 py-0.5 text-2xs text-fg-muted"
          data-testid="source-youtube-badge"
        >
          {active.streaming ? t('player.source.youtubeStream') : t('player.source.youtubeLocal')}
        </span>
      )}

      {active.origin?.kind === 'live' && (
        <>
          {liveStreaming && (
            <span
              className={`flex items-center gap-1 rounded-sm border border-border bg-surface-2 px-1.5 py-0.5 text-2xs font-semibold ${
                reconnecting ? 'text-fg-muted' : 'text-live'
              }`}
              data-testid="source-live-chip"
            >
              <span
                aria-hidden
                className={`size-1.5 rounded-full ${reconnecting ? 'bg-fg-muted' : 'bg-live'}`}
              />
              {t('live.badge')}
            </span>
          )}
          {canDeleteSegments && (
            <Button
              size="sm"
              data-testid="live-delete-segments"
              disabled={readOnly}
              onClick={() => {
                setSegmentsOpen(true);
              }}
            >
              {t('live.deleteSegments.action')}
            </Button>
          )}
          {freedBytes !== null && !canDeleteSegments && (
            <span className="text-fg-muted" role="status" data-testid="live-segments-freed">
              {t('live.deleteSegments.freed', { mb: formatMb(freedBytes) })}
            </span>
          )}
          {segmentsError && (
            <span role="alert" className="text-rating-bad">
              {t('live.deleteSegments.failed')}
            </span>
          )}
        </>
      )}

      {active.origin?.kind === 'drive' && (
        <span
          className="rounded-sm border border-border bg-surface-2 px-1.5 py-0.5 text-2xs text-fg-muted"
          data-testid="source-drive-badge"
        >
          {active.streaming ? t('player.source.driveStream') : t('player.source.driveLocal')}
        </span>
      )}

      {active.streaming && active.origin?.kind !== 'live' && (
        <div className="ml-auto flex items-center gap-2">
          {error && (
            <span role="alert" className="text-rating-bad" data-testid="source-download-error">
              {t(`player.source.downloadErrors.${error}`, {
                defaultValue: t('player.source.downloadErrors.failed'),
              })}
            </span>
          )}
          {downloading && (
            <>
              <span
                className="font-mono tabular-nums text-fg-muted"
                data-testid="source-download-progress"
                role="status"
                aria-label={t('player.source.downloading')}
              >
                {percent} %
              </span>
              {cancelId !== null && (
                <Button
                  size="sm"
                  data-testid="source-download-cancel"
                  onClick={() => {
                    void window.ofa.jobs.cancel(cancelId);
                  }}
                >
                  {t('actions.cancel')}
                </Button>
              )}
            </>
          )}
          <Button
            size="sm"
            data-testid="source-download"
            disabled={downloading || readOnly}
            onClick={() => void download()}
          >
            {active.origin?.kind === 'youtube'
              ? t('player.source.downloadLocal')
              : t('player.source.download')}
          </Button>
        </div>
      )}
      {renaming && (
        <AngleDialog
          source={renaming}
          onClose={() => {
            setRenameId(null);
          }}
        />
      )}
      <Dialog open={segmentsOpen} onOpenChange={setSegmentsOpen}>
        <DialogContent
          title={t('live.deleteSegments.title')}
          description={t('live.deleteSegments.body')}
          closeLabel={t('actions.close')}
          footer={
            <>
              <Button
                variant="ghost"
                onClick={() => {
                  setSegmentsOpen(false);
                }}
              >
                {t('actions.cancel')}
              </Button>
              <Button
                variant="primary"
                data-testid="live-delete-segments-confirm"
                onClick={() => void deleteSegments()}
              >
                {t('live.deleteSegments.confirm')}
              </Button>
            </>
          }
        >
          <p className="text-sm text-fg-muted">{active.label}</p>
        </DialogContent>
      </Dialog>
      <Dialog open={rightsOpen} onOpenChange={setRightsOpen}>
        <DialogContent
          title={t('player.source.rightsTitle')}
          description={t('player.source.rightsBody')}
          closeLabel={t('actions.close')}
          footer={
            <>
              <Button
                variant="ghost"
                onClick={() => {
                  setRightsOpen(false);
                }}
              >
                {t('actions.cancel')}
              </Button>
              <Button
                variant="primary"
                data-testid="youtube-rights-confirm"
                onClick={() => {
                  void (async () => {
                    if (dontAsk) await window.ofa.youtube.setRightsSkip(true);
                    setRightsOpen(false);
                    await startDownload();
                  })();
                }}
              >
                {t('player.source.rightsConfirm')}
              </Button>
            </>
          }
        >
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 rounded-sm border border-border bg-surface-2"
              checked={dontAsk}
              data-testid="youtube-rights-skip"
              onChange={(event) => {
                setDontAsk(event.target.checked);
              }}
            />
            {t('player.source.rightsSkip')}
          </label>
        </DialogContent>
      </Dialog>
    </div>
  );
}
