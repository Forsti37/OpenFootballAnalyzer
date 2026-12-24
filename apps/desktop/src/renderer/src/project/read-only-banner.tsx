// SPDX-License-Identifier: GPL-3.0-only
// PRJ-2: another PC (or app window) holds the lock. Say who, and offer to take over.
import type { ProjectState } from '@ofa/ipc';
import { Button } from '@ofa/ui';
import { Lock } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export interface ReadOnlyBannerProps {
  project: ProjectState;
  onTakeOver: () => void;
}

export function ReadOnlyBanner({ project, onTakeOver }: ReadOnlyBannerProps): React.JSX.Element {
  const { t } = useTranslation();
  const holder = project.lockHolder;
  return (
    <div
      role="status"
      className="flex shrink-0 items-center gap-3 border-b border-border bg-surface-2 px-3 py-1.5 text-sm"
    >
      <Lock aria-hidden className="size-4 text-milestone" />
      <span className="min-w-0 flex-1">
        {holder
          ? t('project.readOnlyBy', { user: holder.user, host: holder.host })
          : t('project.readOnly')}
      </span>
      <Button onClick={onTakeOver}>{t('project.takeOver')}</Button>
    </div>
  );
}
