// SPDX-License-Identifier: GPL-3.0-only
// Non-blocking low-disk warning (below the top bar, never over the video).
import { useTranslation } from 'react-i18next';
import { formatGb } from './live-status';
import { useLiveStatus } from './use-live-status';

export function LiveDiskBanner(): React.JSX.Element | null {
  const { t } = useTranslation();
  const status = useLiveStatus();
  if (!status?.lowDisk || status.freeBytes === null) return null;
  return (
    <div
      role="status"
      data-testid="live-low-disk"
      className="shrink-0 border-b border-border bg-surface-2 px-3 py-1.5 text-sm text-fg"
    >
      {t('live.lowDisk', { gb: formatGb(status.freeBytes) })}
    </div>
  );
}
