// SPDX-License-Identifier: GPL-3.0-only
// Source bar switch for picture-in-picture (SYNC-3), and why there is none right now.
import { formatBindingLabel, resolveKeymap } from '@ofa/core';
import { Button, Kbd } from '@ofa/ui';
import { PictureInPicture2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { bindingLabels } from '../i18n/binding-labels';
import { usePlayerController } from './use-player-controller';

export function PipAction(): React.JSX.Element | null {
  const { t } = useTranslation();
  const { sources, pip, keymap } = usePlayerController();
  if (sources.length < 2) return null;
  const binding = resolveKeymap(keymap).find((entry) => entry.action.id === 'player.togglePip')
    ?.bindings[0];
  return (
    <>
      <Button
        size="sm"
        variant={pip.on ? 'secondary' : 'ghost'}
        aria-pressed={pip.on}
        data-testid="pip-toggle"
        onClick={pip.toggle}
      >
        <PictureInPicture2 aria-hidden />
        {t('player.pip.toggle')}
        {binding !== undefined && <Kbd>{formatBindingLabel(binding, bindingLabels(t))}</Kbd>}
      </Button>
      {pip.blocked !== null && (
        <span className="min-w-0 truncate text-fg-muted" role="status" data-testid="pip-blocked">
          {t(`player.pip.${pip.blocked}`)}
        </span>
      )}
    </>
  );
}
