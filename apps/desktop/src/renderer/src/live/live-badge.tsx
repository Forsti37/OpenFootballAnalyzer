// SPDX-License-Identifier: GPL-3.0-only
// Top-bar source status (DESIGN.md §3): LIVE dot + mono elapsed time + stop with confirm.
import { Button, Dialog, DialogContent } from '@ofa/ui';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  formatElapsed,
  isAppMutedByCapture,
  pickBadgeRecording,
  reconnectElapsedMs,
} from './live-status';
import { refreshLiveStatus, useLiveStatus } from './use-live-status';

export interface LiveBadgeProps {
  readOnly?: boolean;
  activeSourceId?: string | null;
}

/** Ticks on its own: the status does not change while waiting for the stream. */
function Reconnecting({ since }: { since: number | null }): React.JSX.Element {
  const { t } = useTranslation();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, []);
  return (
    <span className="text-fg-muted" data-testid="live-reconnecting">
      <span role="status">{t('live.reconnecting')}</span>{' '}
      <span className="font-mono tabular-nums">
        {formatElapsed(reconnectElapsedMs(since, now))}
      </span>
    </span>
  );
}

export function LiveBadge({
  readOnly = false,
  activeSourceId = null,
}: LiveBadgeProps): React.JSX.Element | null {
  const { t } = useTranslation();
  const status = useLiveStatus();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [stopError, setStopError] = useState(false);
  const recording = pickBadgeRecording(status, activeSourceId);
  if (!recording) return null;

  const finalizing = recording.state === 'finalizing' || recording.state === 'stopping';
  const stop = async (): Promise<void> => {
    setConfirmOpen(false);
    setStopError(false);
    try {
      const result = await window.ofa.live.stop(recording.sourceId);
      if (!result.ok) setStopError(true);
    } catch {
      setStopError(true);
    }
    await refreshLiveStatus();
  };

  return (
    <div className="flex items-center gap-2 text-sm" data-testid="live-badge">
      {finalizing ? (
        <span className="text-fg-muted" role="status" data-testid="live-finalizing">
          {t('live.finalizing')}
        </span>
      ) : (
        <>
          {recording.state === 'reconnecting' ? (
            <Reconnecting since={recording.reconnectSince} />
          ) : (
            <>
              <span className="flex items-center gap-1.5 font-semibold text-live">
                <span aria-hidden className="size-2 rounded-full bg-live" />
                {t('live.badge')}
              </span>
              <span className="font-mono tabular-nums text-fg" data-testid="live-elapsed">
                {formatElapsed(recording.durationMs)}
              </span>
              <span className="text-fg-muted">{t('live.rec')}</span>
            </>
          )}
          <Button
            size="sm"
            data-testid="live-stop"
            disabled={readOnly}
            onClick={() => {
              setConfirmOpen(true);
            }}
          >
            {t('live.stop')}
          </Button>
        </>
      )}
      {isAppMutedByCapture(status) && (
        <span className="text-xs text-fg-muted" role="status" data-testid="live-app-muted">
          {t('windowCapture.appMuted')}
        </span>
      )}
      {stopError && (
        <span role="alert" className="text-rating-bad">
          {t('live.stopFailed')}
        </span>
      )}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent
          title={t('live.stopConfirmTitle')}
          description={t('live.stopConfirmBody')}
          closeLabel={t('actions.close')}
          footer={
            <>
              <Button
                variant="ghost"
                onClick={() => {
                  setConfirmOpen(false);
                }}
              >
                {t('actions.cancel')}
              </Button>
              <Button variant="primary" data-testid="live-stop-confirm" onClick={() => void stop()}>
                {t('live.stop')}
              </Button>
            </>
          }
        >
          <p className="text-sm text-fg-muted">
            {recording.kind === 'window' ? t('windowCapture.recording') : recording.display}
          </p>
        </DialogContent>
      </Dialog>
    </div>
  );
}
