// SPDX-License-Identifier: GPL-3.0-only
import { parseLiveUrl, parseYouTubeUrl } from '@ofa/core';
import type {
  DrivePickResult,
  JobProgressEvent,
  SourceImportResult,
  VideoSourceDto,
} from '@ofa/ipc';
import { Button, Dialog, DialogContent, Input } from '@ofa/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { refreshLiveStatus } from '../live/use-live-status';
import { refreshWebstreamStatus } from '../live/use-webstream-status';

export interface ImportVideoDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: (sources: VideoSourceDto[]) => void;
  /** Project is read-only: Drive import is disabled. */
  readOnly?: boolean;
  youtubePrefill?: string;
  /** Opens the window picker after this dialog closed. */
  onCaptureWindow: () => void;
}

interface DriveFailure {
  name: string;
  error: string;
}

function errorKey(code: string): string {
  return `player.import.errors.${code}`;
}

export function ImportVideoDialog({
  open,
  onOpenChange,
  onImported,
  readOnly = false,
  youtubePrefill = '',
  onCaptureWindow,
}: ImportVideoDialogProps): React.JSX.Element {
  const { t } = useTranslation();
  const [copyIntoProject, setCopyIntoProject] = useState(true);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [drivePending, setDrivePending] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [driveFailures, setDriveFailures] = useState<DriveFailure[]>([]);
  const [youtubeUrl, setYoutubeUrl] = useState(youtubePrefill);
  const [youtubeError, setYoutubeError] = useState<string | null>(null);

  const [liveUrl, setLiveUrl] = useState('');
  const [liveError, setLiveError] = useState<string | null>(null);

  const [webUrl, setWebUrl] = useState('');
  const [webError, setWebError] = useState<string | null>(null);

  const resetTransient = (): void => {
    setBusy(false);
    setProgress(null);
    setError(null);
    setDragOver(false);
    setCopyIntoProject(true);
    setDriveError(null);
    setDriveFailures([]);
    setYoutubeUrl('');
    setYoutubeError(null);
    setLiveUrl('');
    setLiveError(null);
    setWebUrl('');
    setWebError(null);
  };

  const requestClose = (): void => {
    if (busy) return;
    if (drivePending) void window.ofa.drive.cancelPick();
    resetTransient();
    onOpenChange(false);
  };

  const finishWithList = async (): Promise<void> => {
    const sources = await window.ofa.source.list();
    onImported(sources);
    resetTransient();
    onOpenChange(false);
  };

  const waitForJob = (jobId: string): Promise<JobProgressEvent> =>
    new Promise((resolve, reject) => {
      const off = window.ofa.jobs.onProgress((event) => {
        if (event.jobId !== jobId) return;
        setProgress(event.progress);
        if (event.status === 'succeeded') {
          off();
          resolve(event);
        } else if (event.status === 'failed' || event.status === 'cancelled') {
          off();
          reject(new Error(event.error ?? event.status));
        }
      });
    });

  const handleResult = async (result: SourceImportResult | null): Promise<void> => {
    if (result === null) return; // cancelled dialog
    if (!result.ok) {
      setError(t(errorKey(result.error), { defaultValue: result.error }));
      return;
    }
    if (result.result.kind === 'source') {
      await finishWithList();
      return;
    }
    setProgress(0);
    try {
      await waitForJob(result.result.jobId);
      await finishWithList();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const run = async (action: () => Promise<SourceImportResult | null>): Promise<void> => {
    setBusy(true);
    setError(null);
    setProgress(null);
    try {
      await handleResult(await action());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const onPick = (): void => {
    void run(() => window.ofa.source.pickAndImport(copyIntoProject));
  };

  const onAddYoutube = async (): Promise<void> => {
    const parsed = parseYouTubeUrl(youtubeUrl);
    if (!parsed) {
      setYoutubeError(t('player.import.youtube.invalid'));
      return;
    }
    setYoutubeError(null);
    setBusy(true);
    try {
      const result = await window.ofa.youtube.add(parsed.videoId);
      if (!result.ok) {
        setYoutubeError(
          t(`player.import.youtube.errors.${result.error}`, {
            defaultValue: t('player.import.youtube.errors.invalid'),
          }),
        );
        return;
      }
      await finishWithList();
    } catch {
      setYoutubeError(t('player.import.youtube.errors.invalid'));
    } finally {
      setBusy(false);
    }
  };

  const onStartLive = async (): Promise<void> => {
    if (busy || drivePending || readOnly) return;
    if (parseLiveUrl(liveUrl) === null) {
      setLiveError(t('live.start.errors.invalid'));
      return;
    }
    setLiveError(null);
    setBusy(true);
    try {
      // The full URL goes to main only; it is never stored or shown here.
      const result = await window.ofa.live.start({ url: liveUrl.trim() });
      if (!result.ok) {
        setLiveError(
          t(`live.start.errors.${result.error}`, {
            defaultValue: t('live.start.errors.unreachable'),
          }),
        );
        return;
      }
      void refreshLiveStatus();
      await finishWithList();
    } catch {
      setLiveError(t('live.start.errors.unreachable'));
    } finally {
      setBusy(false);
    }
  };

  const onOpenWebstream = async (): Promise<void> => {
    if (busy || drivePending || readOnly || webUrl.trim() === '') return;
    setWebError(null);
    setBusy(true);
    try {
      // The page URL goes to main only; the panel then shows what the page plays.
      const result = await window.ofa.webstream.open(webUrl.trim());
      if (!result.ok) {
        setWebError(t(`webstream.openErrors.${result.error}`));
        return;
      }
      void refreshWebstreamStatus();
      resetTransient();
      onOpenChange(false);
    } catch {
      setWebError(t('webstream.openErrors.failed'));
    } finally {
      setBusy(false);
    }
  };

  const onPickDrive = async (): Promise<void> => {
    setDrivePending(true);
    setDriveError(null);
    setDriveFailures([]);
    let result: DrivePickResult;
    try {
      result = await window.ofa.drive.pick();
    } catch {
      setDriveError(t('player.import.drive.errors.failed'));
      setDrivePending(false);
      return;
    }
    setDrivePending(false);
    if (!result.ok) {
      if (result.error === 'cancelled') return;
      setDriveError(
        t(`player.import.drive.errors.${result.error}`, {
          defaultValue: t('player.import.drive.errors.failed'),
        }),
      );
      return;
    }
    const sources = await window.ofa.source.list();
    onImported(sources);
    if (result.failed.length === 0) {
      resetTransient();
      onOpenChange(false);
      return;
    }
    // Some files failed: keep the dialog open so the analyst sees which ones and why.
    setDriveFailures(result.failed);
  };

  const onDrop = (event: React.DragEvent): void => {
    event.preventDefault();
    setDragOver(false);
    const file = event.dataTransfer.files[0];
    if (!file || busy || drivePending) return;
    void run(() => window.ofa.source.importFile(file, copyIntoProject));
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) requestClose();
        else onOpenChange(true);
      }}
    >
      <DialogContent
        title={t('player.import.title')}
        description={t('player.import.description')}
        closeLabel={t('actions.close')}
        footer={
          <>
            <Button variant="ghost" disabled={busy} onClick={requestClose}>
              {t('actions.cancel')}
            </Button>
            <Button
              variant="secondary"
              data-testid="import-drive"
              disabled={busy || drivePending || readOnly}
              onClick={() => void onPickDrive()}
            >
              {t('player.import.drive.open')}
            </Button>
            <Button variant="primary" disabled={busy || drivePending} onClick={onPick}>
              {t('player.import.chooseFile')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 rounded-sm border border-border bg-surface-2"
              checked={copyIntoProject}
              disabled={busy}
              onChange={(event) => {
                setCopyIntoProject(event.target.checked);
              }}
            />
            {t('player.import.copyIntoProject')}
          </label>

          <div
            role="button"
            tabIndex={0}
            data-testid="import-dropzone"
            className={
              dragOver
                ? 'flex min-h-28 items-center justify-center rounded-md border border-accent bg-surface-2 px-4 text-center text-sm'
                : 'flex min-h-28 items-center justify-center rounded-md border border-dashed border-border bg-surface-2 px-4 text-center text-sm text-fg-muted'
            }
            onDragEnter={(event) => {
              event.preventDefault();
              setDragOver(true);
            }}
            onDragOver={(event) => {
              event.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => {
              setDragOver(false);
            }}
            onDrop={onDrop}
          >
            {t('player.import.dropHint')}
          </div>

          {progress !== null && (
            <div
              className="h-1.5 overflow-hidden rounded-sm bg-surface-3"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(progress * 100)}
              aria-label={t('player.import.progress')}
            >
              <div
                className="h-full bg-accent transition-[width] duration-[var(--duration-fast)]"
                style={{ width: `${String(Math.round(progress * 100))}%` }}
              />
            </div>
          )}

          <div className="flex flex-col gap-2">
            <label className="text-sm text-fg" htmlFor="youtube-link">
              {t('player.import.youtube.label')}
            </label>
            <div className="flex items-center gap-2">
              <Input
                id="youtube-link"
                data-testid="import-youtube-url"
                value={youtubeUrl}
                disabled={busy || drivePending || readOnly}
                placeholder={t('player.import.youtube.placeholder')}
                onChange={(event) => {
                  setYoutubeUrl(event.target.value);
                  setYoutubeError(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void onAddYoutube();
                  }
                }}
              />
              <Button
                variant="secondary"
                data-testid="import-youtube-add"
                disabled={busy || drivePending || readOnly}
                onClick={() => void onAddYoutube()}
              >
                {t('player.import.youtube.add')}
              </Button>
            </div>
            {youtubeError && (
              <p
                className="text-sm text-rating-bad"
                role="alert"
                data-testid="import-youtube-error"
              >
                {youtubeError}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <label className="text-sm text-fg" htmlFor="live-link">
              {t('live.start.label')}
            </label>
            <div className="flex items-center gap-2">
              <Input
                id="live-link"
                data-testid="live-url-input"
                value={liveUrl}
                disabled={busy || drivePending || readOnly}
                placeholder={t('live.start.placeholder')}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => {
                  setLiveUrl(event.target.value);
                  setLiveError(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void onStartLive();
                  }
                }}
              />
              <Button
                variant="secondary"
                data-testid="live-start"
                disabled={busy || drivePending || readOnly || liveUrl.trim() === ''}
                onClick={() => void onStartLive()}
              >
                {t('live.start.button')}
              </Button>
            </div>
            <p className="text-xs text-fg-muted">{t('live.start.hint')}</p>
            {liveError && (
              <p className="text-sm text-rating-bad" role="alert" data-testid="live-start-error">
                {liveError}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <label className="text-sm text-fg" htmlFor="webstream-link">
              {t('webstream.label')}
            </label>
            <div className="flex items-center gap-2">
              <Input
                id="webstream-link"
                data-testid="webstream-url-input"
                value={webUrl}
                disabled={busy || drivePending || readOnly}
                placeholder={t('webstream.placeholder')}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => {
                  setWebUrl(event.target.value);
                  setWebError(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void onOpenWebstream();
                  }
                }}
              />
              <Button
                variant="secondary"
                data-testid="webstream-open"
                disabled={busy || drivePending || readOnly || webUrl.trim() === ''}
                onClick={() => void onOpenWebstream()}
              >
                {t('webstream.button')}
              </Button>
            </div>
            <p className="text-xs text-fg-muted">{t('webstream.hint')}</p>
            {webError && (
              <p
                className="text-sm text-rating-bad"
                role="alert"
                data-testid="webstream-open-error"
              >
                {webError}
              </p>
            )}
          </div>

          <div className="flex flex-col items-start gap-2">
            <span className="text-sm text-fg">{t('windowCapture.title')}</span>
            <Button
              variant="secondary"
              data-testid="window-capture-open"
              disabled={busy || drivePending || readOnly}
              onClick={() => {
                requestClose();
                onCaptureWindow();
              }}
            >
              {t('windowCapture.open')}
            </Button>
            <p className="text-xs text-fg-muted">{t('windowCapture.importHint')}</p>
          </div>

          {drivePending && (
            <div
              className="flex items-center justify-between gap-3 rounded-sm border border-border bg-surface-2 px-3 py-2 text-sm"
              role="status"
              data-testid="drive-pick-pending"
            >
              <span>{t('player.import.drive.pending')}</span>
              <Button
                size="sm"
                data-testid="drive-pick-cancel"
                onClick={() => {
                  void window.ofa.drive.cancelPick();
                }}
              >
                {t('actions.cancel')}
              </Button>
            </div>
          )}

          {driveError && (
            <p className="text-sm text-rating-bad" role="alert" data-testid="drive-pick-error">
              {driveError}
            </p>
          )}

          {driveFailures.length > 0 && (
            <ul
              className="flex flex-col gap-1 text-xs text-rating-bad"
              data-testid="drive-pick-failed"
            >
              {driveFailures.map((failure, index) => (
                <li key={`${failure.name}-${String(index)}`}>
                  <span className="font-medium">{failure.name}</span>
                  {' – '}
                  {t(`player.import.drive.errors.${failure.error}`, {
                    defaultValue: t('player.import.drive.errors.failed'),
                  })}
                </li>
              ))}
            </ul>
          )}

          {error && (
            <p className="text-sm text-rating-bad" role="alert">
              {error}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
