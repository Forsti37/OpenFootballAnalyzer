// SPDX-License-Identifier: GPL-3.0-only
// Source bar entry to the align view (SYNC-2), or why it is not available yet.
import { Button } from '@ofa/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlignDialog } from './align-dialog';
import { inexactReason } from './frame-exact';
import { usePlayerController } from './use-player-controller';

export function AlignAction(): React.JSX.Element | null {
  const { t } = useTranslation();
  const { sources, active, currentMs, keymap, readOnly, pause, refreshSources } =
    usePlayerController();
  const [open, setOpen] = useState<{ angleId: string; startMs: number } | null>(null);
  const main = sources[0];
  const angle = sources.find((source) => source.id === (open?.angleId ?? active?.id));
  if (!main || !angle || angle.isPrimary) return null;

  const blocked = inexactReason(main) ?? inexactReason(angle);
  if (blocked !== null) {
    return (
      <span className="min-w-0 truncate text-fg-muted" data-testid="align-blocked">
        {t(`player.align.${blocked}`)}
      </span>
    );
  }
  const close = (): void => {
    setOpen(null);
  };
  return (
    <>
      <Button
        size="sm"
        variant={angle.synced ? 'ghost' : 'primary'}
        disabled={readOnly}
        data-testid="align-open"
        onClick={() => {
          pause();
          setOpen({ angleId: angle.id, startMs: currentMs });
        }}
      >
        {t('player.align.open')}
      </Button>
      {open !== null && (
        <AlignDialog
          main={main}
          angle={angle}
          startMs={open.startMs}
          keymap={keymap}
          onSaved={() => {
            refreshSources();
            close();
          }}
          onClose={close}
        />
      )}
    </>
  );
}
