// SPDX-License-Identifier: GPL-3.0-only
// SYNC-4: small panel over the lower edge of the video; the video keeps running. Every step works
// with the keyboard alone: M, Enter is the kick-off; M, T, 1, 9, Enter a goal by number 9.
import {
  EVENT_MILESTONES,
  formatTimecode,
  isPeriodMilestone,
  nextPeriodMilestone,
  parsePlayerNumberBuffer,
  PERIOD_MILESTONES,
  resolvePlayerId,
} from '@ofa/core';
import type { MilestoneDto } from '@ofa/ipc';
import { Button, Kbd } from '@ofa/ui';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { isEditableHotkeyTarget, OWN_KEYS_ATTRIBUTE } from '../hotkeys/hotkey-target';
import { useTaggingSession } from '../tag/tagging-context';
import { PeriodLength } from './period-length';
import { keepButtonKeys } from './keep-button-keys';
import { useMilestones, type MilestonePanel } from './milestone-context';
import { milestoneText, sideName } from './milestone-text';

const NUDGE_MS = 1000;

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

/** Keys of the open step. Returns false when the key means nothing here. */
type KeyHandler = (key: string) => boolean;

function Panel({
  title,
  ownKeys,
  onKey,
  onClose,
  children,
}: {
  title: string;
  /** Everything `onKey` may use; all other keys stay with the player and the tag panel. */
  ownKeys: readonly string[];
  onKey: KeyHandler;
  onClose: () => void;
  children: ReactNode;
}): React.JSX.Element {
  const { t } = useTranslation();
  const { failed } = useMilestones();
  const ref = useRef<HTMLDivElement | null>(null);
  const handler = useRef({ onKey, onClose });
  useEffect(() => {
    handler.current = { onKey, onClose };
  });
  useEffect(() => {
    // After a mouse click the focus is not returned: Space would press that button again.
    const active = document.activeElement;
    const before = active?.matches(':focus-visible') === true ? active : null;
    ref.current?.focus();
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, []);
  // Capture on the window: a click elsewhere must not leave the menu deaf.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isEditableHotkeyTarget(event.target as Element | null)) return;
      // A dialog opened on top (settings) keeps its own keys.
      const dialog = event.target instanceof Element && event.target.closest('[role="dialog"]');
      if (dialog && dialog !== ref.current) return;
      // Shift+arrow is a transport key.
      if (event.shiftKey && event.key.startsWith('Arrow')) return;
      // Enter and Space press the button the user tabbed to.
      const onButton = event.target instanceof HTMLButtonElement;
      if (onButton && (event.key === 'Enter' || event.key === ' ')) return;
      if (event.key === 'Escape') handler.current.onClose();
      else if (event.repeat || !handler.current.onKey(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, []);
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={title}
      tabIndex={-1}
      {...{ [OWN_KEYS_ATTRIBUTE]: ['Escape', ...ownKeys].join(' ') }}
      onKeyDown={keepButtonKeys}
      className="absolute bottom-3 left-1/2 z-30 flex max-h-full w-dialog-md max-w-full -translate-x-1/2 flex-col gap-2 overflow-y-auto rounded-md border border-border bg-surface-1 p-3 text-sm shadow-overlay outline-none"
      data-testid="milestone-menu"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">{title}</span>
        <Button size="sm" variant="ghost" onClick={onClose}>
          {t('actions.close')}
          <Kbd>Esc</Kbd>
        </Button>
      </div>
      {children}
      {failed && (
        <p role="alert" className="text-rating-bad" data-testid="milestone-error">
          {t('milestone.failed')}
        </p>
      )}
    </div>
  );
}

function TypeStep({ tMs }: { tMs: number }): React.JSX.Element {
  const { t } = useTranslation();
  const { milestones, pickType, close } = useMilestones();
  const next = nextPeriodMilestone(milestones);
  const setAt = (type: string): number | undefined =>
    milestones.find((item) => item.type === type)?.tMs;
  return (
    <Panel
      title={t('milestone.menuTitle', { time: formatTimecode(tMs) })}
      ownKeys={[
        'Enter',
        ...DIGITS.slice(1),
        ...EVENT_MILESTONES.map((type) => t(`milestone.key.${type}`)),
      ]}
      onClose={close}
      onKey={(key) => {
        const byNumber = /^[1-9]$/.test(key) ? PERIOD_MILESTONES[Number(key) - 1] : undefined;
        const byLetter = EVENT_MILESTONES.find(
          (type) => t(`milestone.key.${type}`).toLowerCase() === key.toLowerCase(),
        );
        const type = key === 'Enter' ? next : (byLetter ?? byNumber);
        if (!type) return false;
        pickType(type);
        return true;
      }}
    >
      <div className="grid grid-cols-2 gap-1">
        {EVENT_MILESTONES.map((type) => (
          <Button
            key={type}
            className="justify-between"
            data-testid={`milestone-${type}`}
            onClick={() => {
              pickType(type);
            }}
          >
            {t(`milestone.type.${type}`)}
            <Kbd>{t(`milestone.key.${type}`)}</Kbd>
          </Button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-1 border-t border-border pt-2">
        {PERIOD_MILESTONES.map((type, index) => {
          const existing = setAt(type);
          return (
            <Button
              key={type}
              size="sm"
              variant={type === next ? 'primary' : 'ghost'}
              className="justify-between"
              data-testid={`milestone-${type}`}
              {...(existing === undefined ? {} : { title: t('milestone.moves') })}
              onClick={() => {
                pickType(type);
              }}
            >
              <span className="min-w-0 truncate">{t(`milestone.type.${type}`)}</span>
              <span className="flex items-center gap-1">
                {existing !== undefined && (
                  <span className="font-mono text-2xs tabular-nums">
                    {formatTimecode(existing)}
                  </span>
                )}
                <Kbd>{type === next ? '⏎' : String(index + 1)}</Kbd>
              </span>
            </Button>
          );
        })}
      </div>
      <PeriodLength />
    </Panel>
  );
}

function TeamStep({
  panel,
}: {
  panel: Extract<MilestonePanel, { step: 'team' }>;
}): React.JSX.Element {
  const { t } = useTranslation();
  const { home, away, pickTeam, close } = useMilestones();
  return (
    <Panel
      title={t('milestone.teamTitle', { type: t(`milestone.type.${panel.type}`) })}
      ownKeys={['1', '2']}
      onClose={close}
      onKey={(key) => {
        if (key !== '1' && key !== '2') return false;
        pickTeam(key === '1' ? 'home' : 'away');
        return true;
      }}
    >
      <div className="grid grid-cols-2 gap-1">
        {(['home', 'away'] as const).map((side, index) => (
          <Button
            key={side}
            className="justify-between"
            data-testid={`milestone-${side}`}
            onClick={() => {
              pickTeam(side);
            }}
          >
            <span className="min-w-0 truncate">{sideName(t, { home, away }, side)}</span>
            <Kbd>{index + 1}</Kbd>
          </Button>
        ))}
      </div>
    </Panel>
  );
}

function PlayerStep({
  panel,
}: {
  panel: Extract<MilestonePanel, { step: 'player' }>;
}): React.JSX.Element {
  const { t } = useTranslation();
  const { squad } = useTaggingSession();
  const { pickPlayer, close } = useMilestones();
  const [digits, setDigits] = useState('');
  const number = digits === '' ? null : parsePlayerNumberBuffer(digits);
  // Whoever goes off cannot come on.
  const available = squad.filter((player) => !panel.playerIds.includes(player.id));
  const typed = number === null ? undefined : resolvePlayerId(available, number);
  const unknown = digits !== '' && !typed;
  const role =
    panel.type === 'goal'
      ? 'scorer'
      : panel.type !== 'substitution'
        ? 'player'
        : panel.playerIds.length === 0
          ? 'out'
          : 'in';
  return (
    <Panel
      title={t(`milestone.who.${role}`)}
      ownKeys={[...DIGITS, 'Backspace', 'Enter']}
      onClose={close}
      onKey={(key) => {
        if (/^[0-9]$/.test(key)) setDigits((value) => `${value}${key}`.slice(-2));
        else if (key === 'Backspace') setDigits((value) => value.slice(0, -1));
        else if (key === 'Enter') {
          // A wrong number must not be saved as "nobody".
          if (!unknown) pickPlayer(typed ?? null);
        } else return false;
        return true;
      }}
    >
      <p className={unknown ? 'text-rating-bad' : 'text-fg-muted'} aria-live="polite">
        {digits === ''
          ? t('milestone.typeNumber')
          : unknown
            ? t('milestone.unknownNumber', { number: digits })
            : t('milestone.confirmNumber', { number: digits })}
      </p>
      <div className="flex flex-wrap gap-1">
        {available
          .sort((a, b) => a.number - b.number)
          .map((player) => (
            <Button
              key={player.id}
              size="sm"
              variant={player.id === typed ? 'primary' : 'secondary'}
              onClick={() => {
                pickPlayer(player.id);
              }}
            >
              <span className="font-mono">#{player.number}</span> {player.lastName}
            </Button>
          ))}
      </div>
      <Button
        data-testid="milestone-nobody"
        className="self-start"
        onClick={() => {
          pickPlayer(null);
        }}
      >
        {t(`milestone.nobody.${role}`)}
        {digits === '' && <Kbd>⏎</Kbd>}
      </Button>
    </Panel>
  );
}

function EditStep({ milestone }: { milestone: MilestoneDto }): React.JSX.Element {
  const { t } = useTranslation();
  const { squad } = useTaggingSession();
  const { home, away, update, remove, changePlayers, close } = useMilestones();
  const move = (deltaMs: number): void => {
    void update({ id: milestone.id, tMs: Math.max(0, milestone.tMs + deltaMs) });
  };
  return (
    <Panel
      title={milestoneText(t, { home, away }, squad, milestone)}
      ownKeys={['ArrowLeft', 'ArrowRight', 'Delete']}
      onClose={close}
      onKey={(key) => {
        if (key === 'ArrowLeft') move(-NUDGE_MS);
        else if (key === 'ArrowRight') move(NUDGE_MS);
        else if (key === 'Delete') void remove(milestone.id);
        else return false;
        return true;
      }}
    >
      <div className="flex flex-wrap items-center gap-1">
        <Button
          size="sm"
          onClick={() => {
            move(-NUDGE_MS);
          }}
        >
          −1 s <Kbd>←</Kbd>
        </Button>
        <span className="px-2 font-mono tabular-nums" data-testid="milestone-time">
          {formatTimecode(milestone.tMs)}
        </span>
        <Button
          size="sm"
          onClick={() => {
            move(NUDGE_MS);
          }}
        >
          +1 s <Kbd>→</Kbd>
        </Button>
        {!isPeriodMilestone(milestone.type) && (
          <Button
            size="sm"
            data-testid="milestone-change-players"
            onClick={() => {
              changePlayers(milestone);
            }}
          >
            {t('milestone.changePlayers')}
          </Button>
        )}
        <Button
          size="sm"
          className="ml-auto"
          data-testid="milestone-delete"
          onClick={() => void remove(milestone.id)}
        >
          {t('milestone.delete')} <Kbd>{t('milestone.deleteKey')}</Kbd>
        </Button>
      </div>
    </Panel>
  );
}

export function MilestoneMenu(): React.JSX.Element | null {
  const { panel, milestones } = useMilestones();
  if (!panel) return null;
  if (panel.step === 'type') return <TypeStep tMs={panel.tMs} />;
  if (panel.step === 'team') return <TeamStep panel={panel} />;
  if (panel.step === 'player') return <PlayerStep key={panel.playerIds.length} panel={panel} />;
  const milestone = milestones.find((item) => item.id === panel.id);
  return milestone ? <EditStep key={milestone.id} milestone={milestone} /> : null;
}
