// SPDX-License-Identifier: GPL-3.0-only
// SYS-3: says on the start screen what will happen on quit. Not shown while a match is open.
import { useTranslation } from 'react-i18next';
import { useUpdateStatus } from './use-update-status';

export function UpdateReadyNote(): React.JSX.Element | null {
  const { t } = useTranslation();
  const status = useUpdateStatus();
  if (status?.phase !== 'ready') return null;
  return (
    <div
      role="status"
      data-testid="update-ready-note"
      className="shrink-0 border-b border-border bg-surface-2 px-3 py-1.5 text-sm text-fg"
    >
      {t('settings.updates.phase.ready', { version: status.newVersion })}
    </div>
  );
}
