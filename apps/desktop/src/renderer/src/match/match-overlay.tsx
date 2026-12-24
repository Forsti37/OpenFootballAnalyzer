// SPDX-License-Identifier: GPL-3.0-only
// SYNC-5: broadcast-style clock and score over the video (DESIGN.md §5). Both parts have their own
// hotkey; without a kick-off there is nothing to show.
import { formatMatchTime, type KeymapOverrides, type MatchSide } from '@ofa/core';
import type { WorkspaceLayout } from '@ofa/ipc';
import { useTranslation } from 'react-i18next';
import { useHotkeys } from '../hotkeys/use-hotkeys';
import { usePlayerController } from '../player/use-player-controller';
import { useTaggingSession } from '../tag/tagging-context';
import { useMatch } from './match-context';

export interface MatchOverlayProps {
  keymap: KeymapOverrides;
  showClock: boolean;
  showScore: boolean;
  onChange: (patch: Pick<WorkspaceLayout, 'clockOverlay' | 'scoreOverlay'>) => void;
}

export function MatchOverlay({
  keymap,
  showClock,
  showScore,
  onChange,
}: MatchOverlayProps): React.JSX.Element | null {
  const { t } = useTranslation();
  const { active, currentMs } = usePlayerController();
  const { notify } = useTaggingSession();
  const { state, clock } = useMatch();
  const started = clock.periods.length > 0;

  const toggled = (part: 'clock' | 'score', on: boolean): void => {
    notify(t(on && !started ? 'match.needsKickoff' : `match.${part}.${on ? 'on' : 'off'}`), {
      undo: false,
    });
  };
  useHotkeys({
    overrides: keymap,
    activeScopes: ['player'],
    handlers: {
      'player.toggleClockOverlay': () => {
        onChange({ clockOverlay: !showClock });
        toggled('clock', !showClock);
      },
      'player.toggleScoreOverlay': () => {
        onChange({ scoreOverlay: !showScore });
        toggled('score', !showScore);
      },
    },
  });

  if (!active || !started) return null;
  const time = clock.timeAt(currentMs);
  const stopped = clock.stoppedAt(currentMs);
  const score = clock.scoreAt(currentMs);
  // Before the kick-off there is neither a time nor a score.
  if (stopped === 'before' || !(showClock || showScore)) return null;
  const minute = time && formatMatchTime(time);
  const short = (side: MatchSide): string => {
    const name = state[side]?.shortName ?? '';
    return name === '' ? t(`match.side.${side}`) : name;
  };
  const cell = 'px-2 py-1 whitespace-nowrap';
  return (
    <div
      className="pointer-events-none absolute top-3 left-3 z-10 flex max-w-full divide-x divide-border overflow-hidden rounded-sm border-l-(length:--bar-width) border-l-accent bg-bg/85 text-sm text-fg"
      data-testid="match-overlay"
    >
      {showClock && (
        <span className={cell} data-testid="match-period">
          {time ? t(`match.period.${time.period}`) : t(`match.stopped.${stopped ?? 'end'}`)}
        </span>
      )}
      {showScore && (
        <span className={cell} data-testid="match-score">
          {short('home')}{' '}
          <span className="font-mono font-semibold tabular-nums">
            {score.home} – {score.away}
          </span>{' '}
          {short('away')}
          {score.penalties && (
            <span className="font-mono text-fg-muted tabular-nums">
              {' '}
              ({score.penalties.home} – {score.penalties.away})
            </span>
          )}
        </span>
      )}
      {showClock && minute !== null && (
        <span className={`${cell} font-mono tabular-nums`} data-testid="match-minute">
          {minute}
        </span>
      )}
    </div>
  );
}
