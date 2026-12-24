// SPDX-License-Identifier: GPL-3.0-only
// LIVE-5 crash recovery: ask what to do with a recording the app was closed on.
import type { LiveRecordingStatus, LiveRecoverRequest, LiveRecoverResult } from '@ofa/ipc';
import { Button } from '@ofa/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatElapsed, recoverableRecordings } from './live-status';
import { refreshLiveStatus, useLiveStatus } from './use-live-status';

type RecoverError = Extract<LiveRecoverResult, { ok: false }>['error'] | 'failed';

function RecoveryRow({ recording }: { recording: LiveRecordingStatus }): React.JSX.Element {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<RecoverError | null>(null);

  const recover = async (action: LiveRecoverRequest['action']): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const result = await window.ofa.live.recover({ sourceId: recording.sourceId, action });
      if (!result.ok) setError(result.error);
    } catch {
      setError('failed');
    }
    await refreshLiveStatus();
    setBusy(false);
  };

  return (
    <div
      data-testid="live-recovery"
      className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-surface-2 px-3 py-1.5 text-sm text-fg"
    >
      <span role="status" className="min-w-0 flex-1">
        {t('live.recovery.closed')} {t('live.recovery.saved')}{' '}
        <span className="font-mono tabular-nums">{formatElapsed(recording.durationMs)}</span>
        {'. '}
        {t('live.recovery.tags')}
        {!recording.canResume && (
          <span className="text-fg-muted">
            {' '}
            {recording.kind === 'window'
              ? t('live.recovery.noResumeWindow')
              : t('live.recovery.noResumeAddress')}
          </span>
        )}
      </span>
      {error && (
        <span role="alert" className="text-rating-bad">
          {t(`live.recovery.errors.${error}`)}
        </span>
      )}
      {recording.canResume && (
        <Button
          variant="primary"
          data-testid="live-recovery-resume"
          disabled={busy}
          onClick={() => void recover('resume')}
        >
          {t('live.recovery.resume')}
        </Button>
      )}
      <Button data-testid="live-recovery-save" disabled={busy} onClick={() => void recover('save')}>
        {t('live.recovery.save')}
      </Button>
    </div>
  );
}

/** Mount with a key per project; mounting fetches the status even when nothing is polling. */
export function LiveRecoveryBanner(): React.JSX.Element {
  const status = useLiveStatus();
  return (
    <>
      {recoverableRecordings(status).map((recording) => (
        <RecoveryRow key={recording.sourceId} recording={recording} />
      ))}
    </>
  );
}
