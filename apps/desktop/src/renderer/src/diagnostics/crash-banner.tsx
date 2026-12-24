// SPDX-License-Identifier: GPL-3.0-only
// SYS-4: after a crash, a line below the top bar. No dialog: the match may be running.
import type { CrashReport } from '@ofa/ipc';
import { Button } from '@ofa/ui';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CrashReportDialog } from './crash-report-dialog';

export function CrashBanner({ enabled }: { enabled: boolean }): React.JSX.Element | null {
  const { t } = useTranslation();
  const [report, setReport] = useState<CrashReport | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    void window.ofa.diagnostics.crashReport().then(setReport, () => undefined);
  }, [enabled]);
  if (!report || !enabled) return null;

  const dismiss = (): void => {
    setReport(null);
    void window.ofa.diagnostics.dismissCrash();
  };
  return (
    <div
      role="status"
      data-testid="crash-banner"
      className="flex shrink-0 items-center gap-2 border-b border-border bg-surface-2 px-3 py-1.5 text-sm text-fg"
    >
      <span className="min-w-0 flex-1">{t('diagnostics.crash.banner')}</span>
      <Button
        size="sm"
        onClick={() => {
          setOpen(true);
        }}
      >
        {t('diagnostics.crash.view')}
      </Button>
      <Button size="sm" variant="ghost" onClick={dismiss}>
        {t('diagnostics.crash.dismiss')}
      </Button>
      {open && (
        <CrashReportDialog
          report={report}
          onClose={() => {
            setOpen(false);
          }}
          onReported={dismiss}
        />
      )}
    </div>
  );
}
