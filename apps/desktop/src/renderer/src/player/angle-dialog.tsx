// SPDX-License-Identifier: GPL-3.0-only
// Rename a camera angle or make it the main video (SYNC-1). Mounted only while open.
import { MAX_ANGLE_LABEL, type AngleError, type AngleResult, type VideoSourceDto } from '@ofa/ipc';
import { Button, Dialog, DialogContent, Input } from '@ofa/ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePlayerController } from './use-player-controller';

const SUGGESTIONS = ['ball', 'wide', 'behindGoal'] as const;

export interface AngleDialogProps {
  source: VideoSourceDto;
  onClose: () => void;
}

export function AngleDialog({ source, onClose }: AngleDialogProps): React.JSX.Element {
  const { t } = useTranslation();
  const { refreshSources, readOnly } = usePlayerController();
  const formId = useId();
  const [name, setName] = useState(source.label);
  const [error, setError] = useState<AngleError | 'failed' | null>(null);
  const [busy, setBusy] = useState(false);
  const label = name.trim();
  const locked = readOnly || busy;

  const run = async (change: () => Promise<AngleResult>): Promise<void> => {
    setError(null);
    setBusy(true);
    try {
      const result = await change();
      if (result.ok) {
        refreshSources(source.id);
        onClose();
        return;
      }
      setError(result.error);
    } catch {
      setError('failed');
    }
    setBusy(false);
  };

  const save = (): void => {
    if (locked || label === '') return;
    // An unchanged name must not add an undo step.
    if (label === source.label) {
      onClose();
      return;
    }
    void run(() => window.ofa.source.updateAngle({ sourceId: source.id, label }));
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        title={t('player.angle.renameTitle')}
        closeLabel={t('actions.close')}
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              {t('actions.cancel')}
            </Button>
            <Button
              variant="primary"
              type="submit"
              form={formId}
              data-testid="angle-save"
              disabled={locked || label === ''}
            >
              {t('actions.save')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <form
            id={formId}
            className="flex flex-col gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              save();
            }}
          >
            <label className="flex flex-col gap-1 text-sm">
              {t('player.angle.name')}
              <Input
                autoFocus
                value={name}
                maxLength={MAX_ANGLE_LABEL}
                disabled={readOnly}
                data-testid="angle-name-input"
                onChange={(event) => {
                  setName(event.target.value);
                }}
              />
            </label>
            <div className="flex flex-wrap gap-1">
              {SUGGESTIONS.map((key) => (
                <Button
                  key={key}
                  size="sm"
                  disabled={readOnly}
                  onClick={() => {
                    setName(t(`player.angle.suggestions.${key}`));
                  }}
                >
                  {t(`player.angle.suggestions.${key}`)}
                </Button>
              ))}
            </div>
          </form>
          {!source.isPrimary && (
            <div className="flex flex-col items-start gap-1 border-t border-border pt-3">
              <Button
                data-testid="angle-make-primary"
                disabled={locked}
                onClick={() => void run(() => window.ofa.source.setPrimary(source.id))}
              >
                {t('player.angle.makePrimary')}
              </Button>
              <p className="text-xs text-fg-muted">{t('player.angle.makePrimaryHint')}</p>
            </div>
          )}
          {error !== null && (
            <p role="alert" className="text-sm text-rating-bad" data-testid="angle-error">
              {t(`player.angle.errors.${error}`)}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
