// SPDX-License-Identifier: GPL-3.0-only
import type { LibraryError, ProjectError, ProjectState, Season, Team } from '@ofa/ipc';
import { Button, Dialog, DialogContent, Input } from '@ofa/ui';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PROJECT_ERROR_KEYS } from '../project/project-errors';
import { LIBRARY_ERROR_KEYS } from './library-errors';

export interface NewMatchDialogProps {
  open: boolean;
  season: Season;
  ownTeam: Team;
  onOpenChange: (open: boolean) => void;
  onCreated: (project: ProjectState) => void;
}

function todayIso(): string {
  const now = new Date();
  const y = String(now.getFullYear());
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const LIBRARY_ERROR_SET = new Set<string>(Object.keys(LIBRARY_ERROR_KEYS));
const PROJECT_ERROR_SET = new Set<string>(Object.keys(PROJECT_ERROR_KEYS));

export function NewMatchDialog({
  open,
  season,
  ownTeam,
  onOpenChange,
  onCreated,
}: NewMatchDialogProps): React.JSX.Element {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <NewMatchForm
          key={`${season.id}-${ownTeam.id}`}
          season={season}
          ownTeam={ownTeam}
          onOpenChange={onOpenChange}
          onCreated={onCreated}
        />
      ) : null}
    </Dialog>
  );
}

function NewMatchForm({
  season,
  ownTeam,
  onOpenChange,
  onCreated,
}: Omit<NewMatchDialogProps, 'open'>): React.JSX.Element {
  const { t } = useTranslation();
  const dateId = useId();
  const opponentId = useId();
  const competitionId = useId();
  const venueId = useId();
  const [opponents, setOpponents] = useState<Team[]>([]);
  const [opponentTeamId, setOpponentTeamId] = useState('');
  const [date, setDate] = useState(todayIso);
  const [ownIsHome, setOwnIsHome] = useState(true);
  const [competition, setCompetition] = useState('');
  const [venue, setVenue] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorKey, setErrorKey] = useState<
    (typeof LIBRARY_ERROR_KEYS)[LibraryError] | (typeof PROJECT_ERROR_KEYS)[ProjectError] | null
  >(null);

  useEffect(() => {
    let cancelled = false;
    void window.ofa.library.listTeams().then((teams) => {
      if (cancelled) return;
      const list = teams.filter((team) => team.kind === 'opponent');
      setOpponents(list);
      setOpponentTeamId(list[0]?.id ?? '');
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const submit = async (): Promise<void> => {
    if (opponentTeamId === '') {
      setErrorKey('library.errors.not_opponent');
      return;
    }
    setBusy(true);
    setErrorKey(null);
    try {
      const result = await window.ofa.library.createMatch({
        seasonId: season.id,
        date,
        ownIsHome,
        opponentTeamId,
        competition,
        venue,
        notes: '',
      });
      if (!result.ok) {
        if (LIBRARY_ERROR_SET.has(result.error)) {
          setErrorKey(LIBRARY_ERROR_KEYS[result.error as LibraryError]);
        } else if (PROJECT_ERROR_SET.has(result.error)) {
          setErrorKey(PROJECT_ERROR_KEYS[result.error as ProjectError]);
        } else {
          setErrorKey('library.errors.failed');
        }
        return;
      }
      onCreated(result.project);
      onOpenChange(false);
    } catch {
      setErrorKey('library.errors.failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <DialogContent
      title={t('library.match.new')}
      description={t('library.match.newHint', { team: ownTeam.name, season: season.label })}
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
            disabled={busy || opponentTeamId === '' || date === ''}
            onClick={() => {
              void submit();
            }}
          >
            {t('library.match.create')}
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
          <label htmlFor={dateId} className="text-xs font-medium text-fg-muted">
            {t('library.match.date')}
          </label>
          <Input
            id={dateId}
            type="date"
            value={date}
            onChange={(event) => {
              setDate(event.target.value);
            }}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={opponentId} className="text-xs font-medium text-fg-muted">
            {t('library.match.opponent')}
          </label>
          {opponents.length === 0 ? (
            <p className="text-sm text-fg-muted">{t('library.match.noOpponents')}</p>
          ) : (
            <select
              id={opponentId}
              value={opponentTeamId}
              className="h-8 rounded-sm border border-border bg-surface-2 px-2 text-sm text-fg"
              onChange={(event) => {
                setOpponentTeamId(event.target.value);
              }}
            >
              {opponents.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name} ({team.shortName})
                </option>
              ))}
            </select>
          )}
        </div>
        <fieldset className="flex flex-col gap-1">
          <legend className="text-xs font-medium text-fg-muted">
            {t('library.match.venueSide')}
          </legend>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="ownIsHome"
              checked={ownIsHome}
              onChange={() => {
                setOwnIsHome(true);
              }}
            />
            {t('library.match.home')}
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="ownIsHome"
              checked={!ownIsHome}
              onChange={() => {
                setOwnIsHome(false);
              }}
            />
            {t('library.match.away')}
          </label>
        </fieldset>
        <div className="flex flex-col gap-1">
          <label htmlFor={competitionId} className="text-xs font-medium text-fg-muted">
            {t('library.match.competition')}
          </label>
          <Input
            id={competitionId}
            value={competition}
            onChange={(event) => {
              setCompetition(event.target.value);
            }}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={venueId} className="text-xs font-medium text-fg-muted">
            {t('library.match.venue')}
          </label>
          <Input
            id={venueId}
            value={venue}
            onChange={(event) => {
              setVenue(event.target.value);
            }}
          />
        </div>
        {errorKey && (
          <p role="alert" className="text-sm text-rating-bad">
            {t(errorKey)}
          </p>
        )}
      </form>
    </DialogContent>
  );
}
