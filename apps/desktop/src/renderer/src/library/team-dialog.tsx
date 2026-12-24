// SPDX-License-Identifier: GPL-3.0-only
import { DEFAULT_TAG_COLOR, PERIOD_MINUTES } from '@ofa/core';
import type { Team, TeamKind } from '@ofa/ipc';
import { Button, Dialog, DialogContent, Input } from '@ofa/ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

export interface TeamDialogProps {
  open: boolean;
  kind: TeamKind;
  team?: Team | null | undefined;
  onOpenChange: (open: boolean) => void;
  onSaved: (team: Team) => void;
}

export function TeamDialog({
  open,
  kind,
  team,
  onOpenChange,
  onSaved,
}: TeamDialogProps): React.JSX.Element {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Remount when opened so fields reset without setState-in-effect. */}
      {open ? (
        <TeamDialogForm
          key={team?.id ?? `new-${kind}`}
          kind={kind}
          team={team}
          onOpenChange={onOpenChange}
          onSaved={onSaved}
        />
      ) : null}
    </Dialog>
  );
}

function TeamDialogForm({
  kind,
  team,
  onOpenChange,
  onSaved,
}: Omit<TeamDialogProps, 'open'>): React.JSX.Element {
  const { t } = useTranslation();
  const nameId = useId();
  const shortId = useId();
  const colorId = useId();
  const minutesId = useId();
  const [name, setName] = useState(team?.name ?? '');
  const [shortName, setShortName] = useState(team?.shortName ?? '');
  const [color, setColor] = useState(team?.color ?? DEFAULT_TAG_COLOR);
  const [periodMinutes, setPeriodMinutes] = useState(
    String(team?.periodMinutes ?? PERIOD_MINUTES.default),
  );
  const minutes = Number(periodMinutes);
  const minutesValid =
    Number.isInteger(minutes) && minutes >= PERIOD_MINUTES.min && minutes <= PERIOD_MINUTES.max;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const title =
    team !== null && team !== undefined
      ? t('library.team.edit')
      : kind === 'own'
        ? t('library.team.addOwn')
        : t('library.team.addOpponent');

  const ready = name.trim() !== '' && shortName.trim() !== '' && minutesValid;
  const submit = async (): Promise<void> => {
    if (!ready) return;
    setBusy(true);
    setError(false);
    try {
      const result =
        team !== null && team !== undefined
          ? await window.ofa.library.updateTeam({
              id: team.id,
              name,
              shortName,
              color,
              periodMinutes: minutes,
            })
          : await window.ofa.library.createTeam({
              name,
              shortName,
              color,
              kind,
              periodMinutes: minutes,
            });
      if (result.ok) {
        onSaved(result.team);
        onOpenChange(false);
      } else {
        setError(true);
      }
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <DialogContent
      title={title}
      closeLabel={t('actions.close')}
      footer={
        <>
          <Button
            variant="ghost"
            onClick={() => {
              onOpenChange(false);
            }}
          >
            {t('actions.cancel')}
          </Button>
          <Button
            variant="primary"
            disabled={busy || !ready}
            onClick={() => {
              void submit();
            }}
          >
            {t('actions.save')}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="flex flex-col gap-1">
          <label htmlFor={nameId} className="text-xs font-medium text-fg-muted">
            {t('library.team.name')}
          </label>
          <Input
            id={nameId}
            value={name}
            maxLength={120}
            onChange={(event) => {
              setName(event.target.value);
            }}
            autoFocus
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={shortId} className="text-xs font-medium text-fg-muted">
            {t('library.team.shortName')}
          </label>
          <Input
            id={shortId}
            value={shortName}
            maxLength={4}
            onChange={(event) => {
              setShortName(event.target.value);
            }}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={colorId} className="text-xs font-medium text-fg-muted">
            {t('library.team.color')}
          </label>
          <input
            id={colorId}
            type="color"
            value={color}
            onChange={(event) => {
              setColor(event.target.value.toUpperCase());
            }}
            className="h-8 w-16 cursor-pointer rounded-sm border border-border bg-surface-2"
          />
        </div>
        {kind === 'own' && (
          <div className="flex flex-col gap-1">
            <label htmlFor={minutesId} className="text-xs font-medium text-fg-muted">
              {t('library.team.periodMinutes')}
            </label>
            <Input
              id={minutesId}
              className="w-16 font-mono"
              inputMode="numeric"
              maxLength={2}
              value={periodMinutes}
              aria-invalid={!minutesValid}
              aria-describedby={`${minutesId}-hint`}
              onChange={(event) => {
                setPeriodMinutes(event.target.value);
              }}
            />
            <p
              id={`${minutesId}-hint`}
              className={`text-xs ${minutesValid ? 'text-fg-faint' : 'text-rating-bad'}`}
            >
              {t('library.team.periodMinutesHint', PERIOD_MINUTES)}
            </p>
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-rating-bad">
            {t('library.errors.failed')}
          </p>
        )}
      </form>
    </DialogContent>
  );
}
