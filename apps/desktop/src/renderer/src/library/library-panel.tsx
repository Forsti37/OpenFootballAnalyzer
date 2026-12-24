// SPDX-License-Identifier: GPL-3.0-only
// PRJ-3/4/5: teams → seasons → matches, with search, squad editor and new-match flow.
import type { MatchListItem, ProjectState, Season, Team } from '@ofa/ipc';
import { Button, Input, Panel, cn } from '@ofa/ui';
import { ChevronLeft, Plus, Users } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NewMatchDialog } from './new-match-dialog';
import { SquadEditorDialog } from './squad-editor-dialog';
import { TeamDialog } from './team-dialog';

export interface LibraryPanelProps {
  /** Side panel in the analysis workspace uses denser chrome. */
  variant?: 'panel' | 'page';
  onProjectOpened?: ((project: ProjectState) => void) | undefined;
}

type View =
  | { level: 'teams' }
  | { level: 'seasons'; team: Team }
  | { level: 'matches'; team: Team; season: Season };

export function LibraryPanel({
  variant = 'panel',
  onProjectOpened,
}: LibraryPanelProps): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const searchId = useId();
  const seasonLabelId = useId();
  const [view, setView] = useState<View>({ level: 'teams' });
  const [teams, setTeams] = useState<Team[]>([]);
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [matches, setMatches] = useState<MatchListItem[]>([]);
  const [query, setQuery] = useState('');
  const [seasonLabel, setSeasonLabel] = useState('');
  const [teamDialog, setTeamDialog] = useState<{
    open: boolean;
    kind: 'own' | 'opponent';
    team: Team | null;
  }>({ open: false, kind: 'own', team: null });
  const [squadOpen, setSquadOpen] = useState(false);
  const [matchOpen, setMatchOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [teamsTick, setTeamsTick] = useState(0);
  const [seasonsTick, setSeasonsTick] = useState(0);
  const [matchesTick, setMatchesTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void window.ofa.library.listTeams().then((next) => {
      if (!cancelled) setTeams(next);
    });
    return () => {
      cancelled = true;
    };
  }, [teamsTick]);

  useEffect(() => {
    if (view.level !== 'seasons') return;
    const teamId = view.team.id;
    let cancelled = false;
    void window.ofa.library.listSeasons(teamId).then((next) => {
      if (!cancelled) setSeasons(next);
    });
    return () => {
      cancelled = true;
    };
  }, [view, seasonsTick]);

  useEffect(() => {
    if (view.level !== 'matches') return;
    const seasonId = view.season.id;
    let cancelled = false;
    void window.ofa.library
      .listMatches({ seasonId, query: query === '' ? undefined : query })
      .then((next) => {
        if (!cancelled) setMatches(next);
      });
    return () => {
      cancelled = true;
    };
  }, [view, query, matchesTick]);

  const dateFmt = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' });

  const body = (
    <div className="flex h-full min-h-0 flex-col">
      {view.level !== 'teams' && (
        <div className="flex items-center gap-1 border-b border-border px-2 py-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('library.back')}
            onClick={() => {
              if (view.level === 'matches') setView({ level: 'seasons', team: view.team });
              else setView({ level: 'teams' });
            }}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <div className="min-w-0 flex-1 truncate text-xs text-fg-muted">
            {view.level === 'seasons' && view.team.name}
            {view.level === 'matches' && `${view.team.name} · ${view.season.label}`}
          </div>
        </div>
      )}

      {view.level === 'teams' && (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-2">
          <section className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2 px-1">
              <h3 className="text-xs font-medium text-fg-muted">{t('library.ownTeams')}</h3>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t('library.team.addOwn')}
                onClick={() => {
                  setTeamDialog({ open: true, kind: 'own', team: null });
                }}
              >
                <Plus aria-hidden />
              </Button>
            </div>
            <TeamList
              teams={teams.filter((team) => team.kind === 'own')}
              empty={t('library.emptyOwnTeams')}
              editLabel={t('library.team.edit')}
              onSelect={(team) => {
                setView({ level: 'seasons', team });
              }}
              onEdit={(team) => {
                setTeamDialog({ open: true, kind: 'own', team });
              }}
            />
          </section>
          <section className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2 px-1">
              <h3 className="text-xs font-medium text-fg-muted">{t('library.opponents')}</h3>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t('library.team.addOpponent')}
                onClick={() => {
                  setTeamDialog({ open: true, kind: 'opponent', team: null });
                }}
              >
                <Plus aria-hidden />
              </Button>
            </div>
            <TeamList
              teams={teams.filter((team) => team.kind === 'opponent')}
              empty={t('library.emptyOpponents')}
              editLabel={t('library.team.edit')}
              onEdit={(team) => {
                setTeamDialog({ open: true, kind: 'opponent', team });
              }}
            />
          </section>
        </div>
      )}

      {view.level === 'seasons' && (
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto p-2">
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (seasonLabel.trim() === '') return;
              void window.ofa.library
                .createSeason({ teamId: view.team.id, label: seasonLabel.trim() })
                .then((result) => {
                  if (result.ok) {
                    setSeasonLabel('');
                    setSeasonsTick((n) => n + 1);
                  }
                });
            }}
          >
            <Input
              id={seasonLabelId}
              value={seasonLabel}
              placeholder={t('library.season.placeholder')}
              aria-label={t('library.season.add')}
              onChange={(event) => {
                setSeasonLabel(event.target.value);
              }}
            />
            <Button type="submit" variant="primary" disabled={seasonLabel.trim() === ''}>
              {t('library.season.add')}
            </Button>
          </form>
          {seasons.length === 0 ? (
            <p className="px-1 text-sm text-fg-muted">{t('library.emptySeasons')}</p>
          ) : (
            <ul className="flex flex-col">
              {seasons.map((season) => (
                <li key={season.id}>
                  <button
                    type="button"
                    className={cn(
                      'flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm',
                      'hover:bg-surface-3',
                    )}
                    onClick={() => {
                      setView({ level: 'matches', team: view.team, season });
                    }}
                  >
                    <span className="min-w-0 flex-1 truncate">{season.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {view.level === 'matches' && (
        <div className="flex min-h-0 flex-1 flex-col gap-2 p-2">
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              onClick={() => {
                setMatchOpen(true);
              }}
            >
              {t('library.match.new')}
            </Button>
            <Button
              onClick={() => {
                setSquadOpen(true);
              }}
            >
              <Users aria-hidden />
              {t('library.squad.open')}
            </Button>
          </div>
          <Input
            id={searchId}
            value={query}
            placeholder={t('library.search.placeholder')}
            aria-label={t('library.search.placeholder')}
            onChange={(event) => {
              setQuery(event.target.value);
            }}
          />
          <div className="min-h-0 flex-1 overflow-auto">
            {matches.length === 0 ? (
              <p className="px-1 text-sm text-fg-muted">{t('library.emptyMatches')}</p>
            ) : (
              <ul className="flex flex-col">
                {matches.map((match) => (
                  <li key={match.id}>
                    <button
                      type="button"
                      disabled={busy}
                      className={cn(
                        'flex w-full flex-col items-start gap-0.5 rounded-sm px-2 py-1.5 text-left',
                        'hover:bg-surface-3 disabled:opacity-60',
                      )}
                      onClick={() => {
                        setBusy(true);
                        void window.ofa.library
                          .openMatch(match.id)
                          .then((result) => {
                            if (result.ok) onProjectOpened?.(result.project);
                          })
                          .finally(() => {
                            setBusy(false);
                          });
                      }}
                    >
                      <span className="text-sm text-fg">
                        {match.homeTeamShortName}–{match.awayTeamShortName}
                        <span className="text-fg-muted"> · {match.opponentName}</span>
                      </span>
                      <span className="font-mono text-2xs text-fg-muted">
                        {dateFmt.format(new Date(`${match.date}T12:00:00`))}
                        {match.competition ? ` · ${match.competition}` : ''}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      <TeamDialog
        open={teamDialog.open}
        kind={teamDialog.kind}
        team={teamDialog.team}
        onOpenChange={(open) => {
          setTeamDialog((current) => ({ ...current, open }));
        }}
        onSaved={() => {
          setTeamsTick((n) => n + 1);
        }}
      />

      {view.level === 'matches' && (
        <>
          <SquadEditorDialog
            open={squadOpen}
            seasonId={view.season.id}
            seasonLabel={view.season.label}
            onOpenChange={setSquadOpen}
          />
          <NewMatchDialog
            open={matchOpen}
            season={view.season}
            ownTeam={view.team}
            onOpenChange={setMatchOpen}
            onCreated={(project) => {
              setMatchesTick((n) => n + 1);
              onProjectOpened?.(project);
            }}
          />
        </>
      )}
    </div>
  );

  if (variant === 'page') {
    return (
      <section className="flex min-h-0 flex-1 flex-col" aria-label={t('layout.library')}>
        <h2 className="mb-2 text-md font-semibold">{t('layout.library')}</h2>
        <div className="min-h-0 flex-1 overflow-hidden rounded-md border border-border bg-surface-1">
          {body}
        </div>
      </section>
    );
  }

  return (
    <Panel title={t('layout.library')} className="h-full rounded-none border-0 border-r">
      {body}
    </Panel>
  );
}

function TeamList({
  teams,
  empty,
  editLabel,
  onSelect,
  onEdit,
}: {
  teams: Team[];
  empty: string;
  editLabel: string;
  onSelect?: (team: Team) => void;
  onEdit: (team: Team) => void;
}): React.JSX.Element {
  if (teams.length === 0) {
    return <p className="px-1 text-sm text-fg-muted">{empty}</p>;
  }
  return (
    <ul className="flex flex-col">
      {teams.map((team) => (
        <li key={team.id} className="flex items-center gap-1">
          <button
            type="button"
            disabled={!onSelect}
            className={cn(
              'flex min-w-0 flex-1 items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm',
              onSelect ? 'hover:bg-surface-3' : 'cursor-default',
            )}
            onClick={() => onSelect?.(team)}
          >
            <span
              className="size-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: team.color }}
              aria-hidden
            />
            <span className="min-w-0 flex-1 truncate">{team.name}</span>
            <span className="font-mono text-2xs text-fg-muted">{team.shortName}</span>
          </button>
          <Button
            variant="ghost"
            size="sm"
            aria-label={editLabel}
            onClick={() => {
              onEdit(team);
            }}
          >
            {editLabel}
          </Button>
        </li>
      ))}
    </ul>
  );
}
