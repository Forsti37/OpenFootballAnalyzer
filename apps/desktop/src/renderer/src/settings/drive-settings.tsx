// SPDX-License-Identifier: GPL-3.0-only
// Google Drive section of the settings dialog (SRC-3): status, sign-out, own OAuth client.
import { GOOGLE_CLIENT_ID_PATTERN, type DriveStatus } from '@ofa/ipc';
import { Button, Input } from '@ofa/ui';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

export function DriveSettings(): React.JSX.Element {
  const { t } = useTranslation();
  const idFieldId = useId();
  const secretFieldId = useId();
  const [status, setStatus] = useState<DriveStatus | null>(null);
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  // The dialog content mounts when it opens, so this refreshes the status every time.
  useEffect(() => {
    let live = true;
    window.ofa.drive
      .status()
      .then((next) => {
        if (live) setStatus(next);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, []);

  const run = async (action: () => Promise<DriveStatus>): Promise<void> => {
    setBusy(true);
    setFailed(false);
    try {
      setStatus(await action());
      return;
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const idValid = GOOGLE_CLIENT_ID_PATTERN.test(clientId.trim());
  const canSave = idValid && clientSecret.trim().length > 0 && !busy;

  let statusText = t('settings.drive.status.loading');
  if (status) {
    if (status.connected) {
      statusText = t('settings.drive.status.connected', { account: status.account ?? '?' });
    } else if (status.configured) {
      statusText = t('settings.drive.status.notConnected');
    } else {
      statusText = t('settings.drive.status.notConfigured');
    }
  }

  return (
    <div className="flex flex-col gap-2 border-t border-border pt-4" data-testid="settings-drive">
      <span className="text-xs font-medium text-fg-muted">{t('settings.drive.title')}</span>
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-sm" data-testid="settings-drive-status">
          {statusText}
        </span>
        {status?.connected && (
          <Button
            size="sm"
            disabled={busy}
            data-testid="settings-drive-signout"
            onClick={() => void run(() => window.ofa.drive.signOut())}
          >
            {t('settings.drive.signOut')}
          </Button>
        )}
      </div>
      {status?.connected && !status.persistent && (
        <p className="text-xs text-fg-faint" data-testid="settings-drive-session-only">
          {t('settings.drive.sessionOnly')}
        </p>
      )}

      <label htmlFor={idFieldId} className="text-xs text-fg-muted">
        {t('settings.drive.clientId')}
      </label>
      <Input
        id={idFieldId}
        value={clientId}
        placeholder="123456-abc.apps.googleusercontent.com"
        autoComplete="off"
        spellCheck={false}
        data-testid="settings-drive-client-id"
        onChange={(event) => {
          setClientId(event.target.value);
        }}
      />
      <label htmlFor={secretFieldId} className="text-xs text-fg-muted">
        {t('settings.drive.clientSecret')}
      </label>
      <Input
        id={secretFieldId}
        type="password"
        value={clientSecret}
        autoComplete="off"
        data-testid="settings-drive-client-secret"
        onChange={(event) => {
          setClientSecret(event.target.value);
        }}
      />
      {clientId.trim() !== '' && !idValid && (
        <p className="text-xs text-rating-bad">{t('settings.drive.clientIdInvalid')}</p>
      )}
      <div className="flex items-center gap-2">
        <Button
          variant="primary"
          size="sm"
          disabled={!canSave}
          data-testid="settings-drive-client-save"
          onClick={() =>
            void run(async () => {
              const next = await window.ofa.drive.setClient({
                clientId: clientId.trim(),
                clientSecret: clientSecret.trim(),
              });
              setClientSecret('');
              return next;
            })
          }
        >
          {t('settings.drive.clientSave')}
        </Button>
        <Button
          size="sm"
          disabled={busy || !status?.customClient}
          data-testid="settings-drive-client-reset"
          onClick={() =>
            void run(async () => {
              const next = await window.ofa.drive.setClient(null);
              setClientId('');
              setClientSecret('');
              return next;
            })
          }
        >
          {t('settings.drive.clientReset')}
        </Button>
        {status?.customClient && (
          <span className="text-xs text-fg-faint">{t('settings.drive.customActive')}</span>
        )}
      </div>
      <p className="text-xs text-fg-faint">{t('settings.drive.hint')}</p>
      {failed && (
        <p role="alert" className="text-xs text-rating-bad">
          {t('settings.drive.failed')}
        </p>
      )}
    </div>
  );
}
