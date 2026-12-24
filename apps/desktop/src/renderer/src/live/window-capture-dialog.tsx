// SPDX-License-Identifier: GPL-3.0-only
// SRC-5: pick a window of this PC and record it like a live stream.
import type { CaptureWindow, VideoSourceDto, WindowCaptureFps } from '@ofa/ipc';
import { WINDOW_CAPTURE_FPS } from '@ofa/ipc';
import { Button, Dialog, DialogContent } from '@ofa/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { refreshLiveStatus } from './use-live-status';
import { setSilentCapture } from './use-silent-capture';
import { reselectWindow } from './window-capture';

export interface WindowCaptureDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called with the full source list after the recording started (selects the newest one). */
  onRecorded: (sources: VideoSourceDto[]) => void;
  readOnly?: boolean;
}

/** Mounted per opening, so every opening starts from a fresh list and default options. */
export function WindowCaptureDialog(props: WindowCaptureDialogProps): React.JSX.Element | null {
  return props.open ? <CapturePicker {...props} /> : null;
}

function CapturePicker({
  onOpenChange,
  onRecorded,
  readOnly = false,
}: WindowCaptureDialogProps): React.JSX.Element {
  const { t } = useTranslation();
  const [windows, setWindows] = useState<CaptureWindow[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [listFailed, setListFailed] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [audio, setAudio] = useState(true);
  const [fps, setFps] = useState<WindowCaptureFps>(30);
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  const selected = useRef<CaptureWindow | null>(null);

  const load = useCallback((): Promise<void> => {
    const current = ++request.current;
    // State is only set in the promise callbacks, so the effect below may call this.
    return window.ofa.windowCapture.list().then(
      (result) => {
        if (current !== request.current) return;
        const id = reselectWindow(selected.current, result.windows);
        selected.current = result.windows.find((w) => w.id === id) ?? null;
        setWindows(result.windows);
        setSelectedId(id);
        setLoading(false);
      },
      () => {
        if (current !== request.current) return;
        selected.current = null;
        setWindows(null);
        setSelectedId(null);
        setListFailed(true);
        setLoading(false);
      },
    );
  }, []);

  // Not inside load(): the first run starts in the loading state already.
  const reload = async (): Promise<void> => {
    setLoading(true);
    setListFailed(false);
    await load();
  };

  useEffect(() => {
    void load();
  }, [load]);

  const close = (): void => {
    if (!busy) onOpenChange(false);
  };

  const canStart = !busy && !loading && !readOnly && selectedId !== null;

  const start = async (): Promise<void> => {
    if (!canStart) return;
    setBusy(true);
    setStartError(null);
    try {
      const result = await window.ofa.windowCapture.start({
        id: selectedId,
        audio,
        fps,
        label: t('windowCapture.recording'),
      });
      if (!result.ok) {
        setStartError(result.error);
        setBusy(false);
        if (result.error === 'not_found') await reload();
        return;
      }
      if (audio && !result.audio) setSilentCapture(result.source.id);
      void refreshLiveStatus();
      // The recording runs from here on: a failed source reload must not read as a failed start.
      await window.ofa.source.list().then(onRecorded, () => undefined);
      onOpenChange(false);
    } catch {
      setStartError('capture_failed');
      setBusy(false);
    }
  };

  const errorText = startError
    ? t(`windowCapture.errors.${startError}`, {
        defaultValue: t('windowCapture.errors.capture_failed'),
      })
    : listFailed
      ? t('windowCapture.listFailed')
      : null;

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <DialogContent
        size="lg"
        data-testid="window-capture-dialog"
        title={t('windowCapture.title')}
        description={t('windowCapture.description')}
        closeLabel={t('actions.close')}
        footer={
          <>
            <Button variant="ghost" disabled={busy} onClick={close}>
              {t('actions.cancel')}
            </Button>
            <Button
              variant="primary"
              data-testid="window-capture-start"
              disabled={!canStart}
              onClick={() => void start()}
            >
              {busy ? t('windowCapture.starting') : t('windowCapture.start')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4 text-sm">
          <div className="flex items-center justify-between gap-3">
            <span id="window-capture-list-label" className="font-medium">
              {t('windowCapture.windows')}
            </span>
            <Button
              size="sm"
              data-testid="window-capture-refresh"
              disabled={loading || busy}
              onClick={() => {
                setStartError(null);
                void reload();
              }}
            >
              {t('windowCapture.refresh')}
            </Button>
          </div>

          {errorText && (
            <p className="text-rating-bad" role="alert" data-testid="window-capture-error">
              {errorText}
            </p>
          )}

          {loading && (
            <p className="text-fg-muted" role="status">
              {t('windowCapture.loading')}
            </p>
          )}

          {!loading && windows?.length === 0 && (
            <p className="text-fg-muted" data-testid="window-capture-empty">
              {t('windowCapture.empty')}
            </p>
          )}

          {!loading && windows && windows.length > 0 && (
            <div
              role="radiogroup"
              aria-labelledby="window-capture-list-label"
              className="grid max-h-72 grid-cols-2 gap-2 overflow-y-auto p-1 sm:grid-cols-3"
            >
              {windows.map((entry) => (
                <label
                  key={entry.id}
                  data-testid={`window-capture-item-${entry.id}`}
                  title={entry.title}
                  className="flex min-w-0 flex-col gap-1 rounded-sm border border-border bg-surface-2 p-2 hover:bg-surface-3 has-checked:border-accent has-checked:bg-surface-3 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent"
                >
                  {entry.thumbnail ? (
                    <img
                      src={entry.thumbnail}
                      alt=""
                      className="aspect-video w-full object-contain"
                    />
                  ) : (
                    <span className="flex aspect-video w-full items-center justify-center text-center text-xs text-fg-faint">
                      {t('windowCapture.noPreview')}
                    </span>
                  )}
                  <span className="flex min-w-0 items-center gap-2">
                    <input
                      type="radio"
                      name="window-capture-window"
                      className="size-4 shrink-0 accent-accent"
                      checked={selectedId === entry.id}
                      disabled={busy}
                      onChange={() => {
                        selected.current = entry;
                        setSelectedId(entry.id);
                        setStartError(null);
                      }}
                    />
                    <span className="min-w-0 truncate">{entry.title}</span>
                  </span>
                  {entry.isWebstream && (
                    <span className="self-start rounded-sm border border-border bg-surface-1 px-1.5 py-0.5 text-2xs text-fg-muted">
                      {t('windowCapture.webstream')}
                    </span>
                  )}
                </label>
              ))}
            </div>
          )}

          <div className="flex flex-col gap-1">
            <label className="flex min-h-8 items-center gap-2">
              <input
                type="checkbox"
                className="size-4 rounded-sm accent-accent"
                data-testid="window-capture-audio"
                checked={audio}
                disabled={busy}
                onChange={(event) => {
                  setAudio(event.target.checked);
                }}
              />
              {t('windowCapture.audio')}
            </label>
            <p className="text-xs text-fg-muted">{t('windowCapture.audioHint')}</p>
          </div>

          <fieldset className="flex items-center gap-4">
            <legend className="float-left mr-4">{t('windowCapture.fps')}</legend>
            {WINDOW_CAPTURE_FPS.map((value) => (
              <label key={value} className="flex min-h-8 items-center gap-2">
                <input
                  type="radio"
                  name="window-capture-fps"
                  className="size-4 accent-accent"
                  data-testid={`window-capture-fps-${String(value)}`}
                  checked={fps === value}
                  disabled={busy}
                  onChange={() => {
                    setFps(value);
                  }}
                />
                <span className="font-mono">{value} fps</span>
              </label>
            ))}
          </fieldset>

          <ul className="flex flex-col gap-1 text-xs text-fg-muted">
            <li>{t('windowCapture.hintVisible')}</li>
            <li>{t('windowCapture.hintDrm')}</li>
          </ul>
        </div>
      </DialogContent>
    </Dialog>
  );
}
