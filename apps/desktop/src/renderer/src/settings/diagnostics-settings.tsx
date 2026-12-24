// SPDX-License-Identifier: GPL-3.0-only
// SYS-4/5 section of the settings dialog: crash reports (off by default) and the diagnostics file.
import type { AppSettings, DiagnosticsExportResult } from '@ofa/ipc';
import { Button } from '@ofa/ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

type Message = Exclude<DiagnosticsExportResult, 'cancelled'> | 'settingFailed';

export function DiagnosticsSettings({
  crashReports,
  onSettingsChange,
}: {
  crashReports: boolean;
  onSettingsChange?: ((settings: AppSettings) => void) | undefined;
}): React.JSX.Element {
  const { t } = useTranslation();
  const hintId = useId();
  const [enabled, setEnabled] = useState(crashReports);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);

  const run = async (task: () => Promise<Message | null>, failure: Message): Promise<void> => {
    setBusy(true);
    setMessage(null);
    try {
      setMessage(await task());
    } catch {
      setMessage(failure);
    } finally {
      setBusy(false);
    }
  };
  const failed = message === 'failed' || message === 'settingFailed';

  return (
    <div
      className="flex flex-col gap-2 border-t border-border pt-4"
      data-testid="settings-diagnostics"
    >
      <span className="text-xs font-medium text-fg-muted">{t('settings.diagnostics.title')}</span>
      <label className="flex min-h-8 items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={enabled}
          disabled={busy}
          aria-describedby={hintId}
          data-testid="settings-crash-reports"
          onChange={(event) => {
            const next = event.target.checked;
            void run(async () => {
              const saved = await window.ofa.settings.update({ crashReports: next });
              setEnabled(saved.crashReports);
              onSettingsChange?.(saved);
              return null;
            }, 'settingFailed');
          }}
        />
        {t('settings.diagnostics.crashReports')}
      </label>
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          disabled={busy}
          data-testid="settings-diagnostics-export"
          onClick={() =>
            void run(async () => {
              const result = await window.ofa.diagnostics.exportFile();
              return result === 'cancelled' ? null : result;
            }, 'failed')
          }
        >
          {t('settings.diagnostics.export')}
        </Button>
        {message && (
          <span
            role={failed ? 'alert' : 'status'}
            data-testid="settings-diagnostics-result"
            className={failed ? 'text-xs text-rating-bad' : 'text-xs text-fg-muted'}
          >
            {t(`settings.diagnostics.${message}`)}
          </span>
        )}
      </div>
      <p id={hintId} className="text-xs text-fg-faint">
        {t('settings.diagnostics.hint')}
      </p>
    </div>
  );
}
