// SPDX-License-Identifier: GPL-3.0-only
// SYS-3 section of the settings dialog: version, automatic updates, "Check now", what is new.
import type { AppSettings, UpdateStatus } from '@ofa/ipc';
import { Button } from '@ofa/ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useUpdateStatus } from './use-update-status';

export function UpdateSettings({
  autoUpdate,
  onSettingsChange,
}: {
  autoUpdate: boolean;
  onSettingsChange?: ((settings: AppSettings) => void) | undefined;
}): React.JSX.Element | null {
  const { t } = useTranslation();
  const hintId = useId();
  const pushed = useUpdateStatus();
  /** Answer to a click that changed nothing in main, e.g. "a recording is running". */
  const [refused, setRefused] = useState<{ answer: UpdateStatus; to: UpdateStatus | null } | null>(
    null,
  );
  const [enabled, setEnabled] = useState(autoUpdate);
  const [saveFailed, setSaveFailed] = useState(false);
  // Any newer status from main replaces that answer.
  const status = refused?.to === pushed ? refused.answer : pushed;
  if (!status) return null;
  const { phase, error, currentVersion, newVersion, notes } = status;
  const busy = phase === 'checking' || phase === 'downloading';

  const save = async (next: boolean): Promise<void> => {
    setSaveFailed(false);
    try {
      const saved = await window.ofa.settings.update({ autoUpdate: next });
      setEnabled(saved.autoUpdate);
      onSettingsChange?.(saved);
    } catch {
      setSaveFailed(true);
    }
  };
  const check = async (): Promise<void> => {
    setRefused(null);
    const answer = await window.ofa.updates.checkNow();
    if (answer.error === 'recording') setRefused({ answer, to: pushed });
  };

  return (
    <div className="flex flex-col gap-2 border-t border-border pt-4" data-testid="settings-updates">
      <span className="text-xs font-medium text-fg-muted">{t('settings.updates.title')}</span>
      <p className="text-sm text-fg">
        {t('settings.updates.version')} <span className="font-mono">{currentVersion}</span>
      </p>
      <label className="flex min-h-8 items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={enabled}
          aria-describedby={hintId}
          data-testid="settings-auto-update"
          onChange={(event) => void save(event.target.checked)}
        />
        {t('settings.updates.automatic')}
      </label>
      {saveFailed && (
        <p role="alert" className="text-xs text-rating-bad">
          {t('settings.saveFailed')}
        </p>
      )}
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          disabled={busy || phase === 'unsupported'}
          data-testid="settings-update-check"
          onClick={() => void check().catch(() => undefined)}
        >
          {t('settings.updates.check')}
        </Button>
        <span
          role={error ? 'alert' : 'status'}
          data-testid="settings-update-status"
          className={error ? 'text-xs text-rating-bad' : 'text-xs text-fg-muted'}
        >
          {error
            ? t(`settings.updates.error.${error}`)
            : phase !== 'idle' && phase !== 'failed'
              ? t(`settings.updates.phase.${phase}`, { version: newVersion })
              : null}
        </span>
      </div>
      {newVersion && notes && (
        <pre
          tabIndex={0}
          aria-label={t('settings.updates.notes', { version: newVersion })}
          className="max-h-40 overflow-auto rounded-sm border border-border bg-surface-2 p-2 font-sans text-xs whitespace-pre-wrap text-fg"
        >
          {notes}
        </pre>
      )}
      <p id={hintId} className="text-xs text-fg-faint">
        {t('settings.updates.hint')}
      </p>
    </div>
  );
}
