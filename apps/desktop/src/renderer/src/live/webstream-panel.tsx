// SPDX-License-Identifier: GPL-3.0-only
// Floating card (bottom-left, never over the video centre) with the streams detected in the
// web-stream window. It lives outside the import dialog so it stays usable while the user
// works in the web window.
import type { VideoSourceDto, WebstreamRecordResult } from '@ofa/ipc';
import { Button } from '@ofa/ui';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { refreshLiveStatus } from './use-live-status';
import { refreshWebstreamStatus, useWebstreamStatus } from './use-webstream-status';
import {
  failedStreamCount,
  formatStreamQuality,
  isPanelVisible,
  nextSelection,
} from './webstream-status';
import { showCaptureFallback } from './window-capture';

export interface WebstreamPanelProps {
  readOnly?: boolean;
  /** Called with the full source list after recordings started (select the newest one). */
  onRecorded: (sources: VideoSourceDto[]) => void;
  onCaptureWindow: () => void;
}

export function WebstreamPanel({
  readOnly = false,
  onRecorded,
  onCaptureWindow,
}: WebstreamPanelProps): React.JSX.Element | null {
  const { t } = useTranslation();
  const status = useWebstreamStatus();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const known = useRef<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  const streams = status?.streams;
  useEffect(() => {
    if (!streams) return;
    setSelected((prev) => {
      const next = nextSelection({ selected: prev, known: known.current }, streams);
      known.current = next.known;
      return next.selected;
    });
  }, [streams]);

  if (!status || !isPanelVisible(status)) return null;

  const toggle = (id: string, checked: boolean): void => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const close = (): void => {
    void window.ofa.webstream
      .close()
      .catch(() => undefined)
      .finally(() => void refreshWebstreamStatus());
  };

  const record = async (): Promise<void> => {
    const ids = status.streams.filter((s) => selected.has(s.id) && !s.drm).map((s) => s.id);
    if (busy || readOnly || ids.length === 0) return;
    setBusy(true);
    setError(null);
    setWarning(null);
    try {
      const result: WebstreamRecordResult = await window.ofa.webstream.record(ids);
      if (!result.ok) {
        setError(
          t(`webstream.recordErrors.${result.error}`, {
            defaultValue: t('webstream.recordErrors.failed'),
          }),
        );
        return;
      }
      const failed = failedStreamCount(result);
      if (failed > 0) setWarning(t('webstream.recordErrors.partial', { count: failed }));
      void refreshLiveStatus();
      onRecorded(await window.ofa.source.list());
    } catch {
      setError(t('webstream.recordErrors.failed'));
    } finally {
      setBusy(false);
    }
  };

  const canRecord = !busy && !readOnly && status.streams.some((s) => selected.has(s.id) && !s.drm);

  return (
    <div
      data-testid="webstream-panel"
      className="fixed bottom-3 left-3 z-40 flex w-80 max-w-[calc(100vw-1.5rem)] flex-col gap-2 rounded-md border border-border bg-surface-1 p-3 text-sm text-fg shadow-overlay"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 flex-1 truncate font-medium" data-testid="webstream-host">
          {status.host
            ? t('webstream.panel.title', { host: status.host })
            : t('webstream.panel.titleNoHost')}
        </span>
        <Button size="sm" data-testid="webstream-close" onClick={close}>
          {status.open ? t('webstream.panel.close') : t('webstream.panel.dismiss')}
        </Button>
      </div>

      {status.streams.length === 0 ? (
        <p className="text-xs text-fg-muted" data-testid="webstream-empty">
          {t('webstream.panel.empty')}
        </p>
      ) : (
        <ul className="flex max-h-60 flex-col gap-1 overflow-y-auto">
          {status.streams.map((stream, index) => {
            const quality = formatStreamQuality(stream);
            return (
              <li
                key={stream.id}
                data-testid={`webstream-stream-${stream.id}`}
                className="flex min-h-8 flex-col justify-center rounded-sm px-1 hover:bg-surface-3"
              >
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-4 shrink-0 rounded-sm border border-border bg-surface-2"
                    data-testid={`webstream-check-${stream.id}`}
                    checked={selected.has(stream.id) && !stream.drm}
                    disabled={stream.drm || busy}
                    onChange={(event) => {
                      toggle(stream.id, event.target.checked);
                    }}
                  />
                  <span className="min-w-0 flex-1 truncate">
                    {stream.label || t('webstream.panel.unnamed', { n: index + 1 })}
                  </span>
                  {quality && (
                    <span className="shrink-0 font-mono text-xs text-fg-muted">{quality}</span>
                  )}
                </label>
                {stream.drm && (
                  <p
                    className="pl-6 text-xs text-fg-faint"
                    data-testid={`webstream-drm-${stream.id}`}
                  >
                    {t('webstream.panel.drm')}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {showCaptureFallback(status) && (
        <div className="flex flex-col gap-1">
          <p className="text-xs text-fg-muted">{t('webstream.panel.captureHint')}</p>
          <Button
            data-testid="webstream-capture-window"
            disabled={readOnly}
            onClick={onCaptureWindow}
          >
            {t('windowCapture.open')}
          </Button>
        </div>
      )}

      {warning && (
        <p className="text-xs text-milestone" role="status" data-testid="webstream-record-warning">
          {warning}
        </p>
      )}

      {error && (
        <p className="text-xs text-rating-bad" role="alert" data-testid="webstream-record-error">
          {error}
        </p>
      )}

      {status.streams.length > 0 && (
        <Button
          variant="primary"
          data-testid="webstream-record"
          disabled={!canRecord}
          onClick={() => void record()}
        >
          {busy ? t('webstream.panel.recording') : t('webstream.panel.record')}
        </Button>
      )}
    </div>
  );
}
