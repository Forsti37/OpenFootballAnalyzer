// SPDX-License-Identifier: GPL-3.0-only
// Stream-website section of the settings dialog: delete the saved web sign-ins.
import { Button, Dialog, DialogContent } from '@ofa/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

export function WebstreamSettings(): React.JSX.Element {
  const { t } = useTranslation();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<'done' | 'failed' | null>(null);

  const clear = async (): Promise<void> => {
    setBusy(true);
    try {
      await window.ofa.webstream.clearLogins();
      setResult('done');
    } catch {
      setResult('failed');
    } finally {
      setBusy(false);
      setConfirmOpen(false);
    }
  };

  return (
    <div
      className="flex flex-col gap-2 border-t border-border pt-4"
      data-testid="settings-webstream"
    >
      <span className="text-xs font-medium text-fg-muted">{t('settings.webstream.title')}</span>
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          data-testid="settings-webstream-clear"
          onClick={() => {
            setResult(null);
            setConfirmOpen(true);
          }}
        >
          {t('settings.webstream.clear')}
        </Button>
        {result && (
          <span
            role={result === 'failed' ? 'alert' : 'status'}
            data-testid="settings-webstream-result"
            className={result === 'failed' ? 'text-xs text-rating-bad' : 'text-xs text-fg-muted'}
          >
            {t(`settings.webstream.${result}`)}
          </span>
        )}
      </div>
      <p className="text-xs text-fg-faint">{t('settings.webstream.hint')}</p>
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent
          title={t('settings.webstream.confirmTitle')}
          description={t('settings.webstream.confirmBody')}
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
              <Button
                variant="primary"
                disabled={busy}
                data-testid="settings-webstream-clear-confirm"
                onClick={() => void clear()}
              >
                {t('settings.webstream.confirm')}
              </Button>
            </>
          }
        >
          <p className="text-sm text-fg-muted">{t('settings.webstream.hint')}</p>
        </DialogContent>
      </Dialog>
    </div>
  );
}
