// SPDX-License-Identifier: GPL-3.0-only
// SYS-4: shows the whole report before anything leaves the PC. OFA itself sends nothing.
import type { CrashReport } from '@ofa/ipc';
import { Button, Dialog, DialogContent } from '@ofa/ui';
import { useTranslation } from 'react-i18next';

export function CrashReportDialog({
  report,
  onClose,
  onReported,
}: {
  report: CrashReport;
  onClose: () => void;
  onReported: () => void;
}): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        title={t('diagnostics.crash.dialogTitle')}
        description={t('diagnostics.crash.dialogHint')}
        closeLabel={t('actions.close')}
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              {t('actions.close')}
            </Button>
            <Button
              variant="primary"
              data-testid="crash-report-github"
              onClick={() => void window.ofa.diagnostics.reportOnGithub().then(onReported)}
            >
              {t('diagnostics.crash.github')}
            </Button>
          </>
        }
      >
        <pre
          tabIndex={0}
          data-testid="crash-report-text"
          className="max-h-96 overflow-auto rounded-sm border border-border bg-surface-2 p-2 font-mono text-xs whitespace-pre-wrap text-fg select-text"
        >
          {report.text}
        </pre>
      </DialogContent>
    </Dialog>
  );
}
