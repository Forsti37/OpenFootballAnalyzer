// SPDX-License-Identifier: GPL-3.0-only
// Non-blocking recording notices (stalled/silent window capture, recordings that ended) (below the top bar, never over the video).
import { Button } from '@ofa/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  type CaptureEndNotice,
  captureEndNotices,
  hasStalledCapture,
  isActiveRecording,
  noticeKey,
  watchCaptures,
} from './live-status';
import { useLiveStatus } from './use-live-status';
import { setSilentCapture, useSilentCapture } from './use-silent-capture';

const BANNER = 'shrink-0 border-b border-border bg-surface-2 px-3 py-1.5 text-sm text-fg';

const NOTICE_TEXT = {
  window_closed: 'windowCapture.closed',
  capture_failed: 'windowCapture.failed',
  ffmpeg_failed: 'windowCapture.failed',
  finalise_failed: 'windowCapture.notSaved',
  connection_lost: 'live.ended.connectionLost',
  stream_changed: 'live.ended.streamChanged',
} as const satisfies Record<CaptureEndNotice['error'], string>;

/** Mount with a key per project: only recordings of this mount raise an "ended" notice. */
export function LiveWindowBanner(): React.JSX.Element {
  const { t } = useTranslation();
  const status = useLiveStatus();
  const silentSourceId = useSilentCapture();
  const [since] = useState(() => Date.now());
  const [watched, setWatched] = useState<ReadonlySet<string>>(new Set());
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());

  // Adjusted during render (not in an effect); a no-op once every recording is known.
  const nextWatched = watchCaptures(watched, status);
  if (nextWatched !== watched) setWatched(nextWatched);

  const silent =
    status?.recordings.some((r) => r.sourceId === silentSourceId && isActiveRecording(r)) ?? false;

  return (
    <>
      {hasStalledCapture(status) && (
        <div role="status" data-testid="live-window-stalled" className={BANNER}>
          {t('windowCapture.stalled')}
        </div>
      )}
      {silent && (
        <div
          role="status"
          data-testid="window-capture-no-audio"
          className={`${BANNER} flex items-center justify-between gap-3`}
        >
          <span>{t('windowCapture.noAudio')}</span>
          <Button
            size="sm"
            onClick={() => {
              setSilentCapture(null);
            }}
          >
            {t('windowCapture.dismiss')}
          </Button>
        </div>
      )}
      {captureEndNotices(status, watched, dismissed, since).map((notice) => (
        <div
          key={notice.sourceId}
          role="alert"
          data-testid={
            notice.error === 'connection_lost' || notice.error === 'stream_changed'
              ? 'live-stream-ended'
              : 'live-window-closed'
          }
          className={`${BANNER} flex items-center justify-between gap-3`}
        >
          <span>{t(NOTICE_TEXT[notice.error])}</span>
          <Button
            size="sm"
            onClick={() => {
              setDismissed((prev) => new Set([...prev, noticeKey(notice)]));
            }}
          >
            {t('windowCapture.dismiss')}
          </Button>
        </div>
      ))}
    </>
  );
}
