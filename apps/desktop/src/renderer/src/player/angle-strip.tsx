// SPDX-License-Identifier: GPL-3.0-only
// Camera angle switcher (SYNC-1): F1–F4 buttons, further angles in a select.
import {
  formatBindingLabel,
  resolveKeymap,
  type BindingLabels,
  type KeymapOverrides,
} from '@ofa/core';
import type { VideoSourceDto } from '@ofa/ipc';
import { Button, Kbd, cn } from '@ofa/ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { bindingLabels } from '../i18n/binding-labels';
import { usePlayerController } from './use-player-controller';

const ANGLE_ACTIONS = ['player.angle1', 'player.angle2', 'player.angle3', 'player.angle4'] as const;

function angleHotkeys(keymap: KeymapOverrides, labels: BindingLabels): (string | null)[] {
  const resolved = resolveKeymap(keymap);
  return ANGLE_ACTIONS.map((id) => {
    const binding = resolved.find((entry) => entry.action.id === id)?.bindings[0];
    return binding === undefined ? null : formatBindingLabel(binding, labels);
  });
}

export function AngleStrip(): React.JSX.Element {
  const { t } = useTranslation();
  const { sources, active, setActiveId, keymap } = usePlayerController();
  const idPrefix = useId();
  const hotkeys = angleHotkeys(keymap, bindingLabels(t));
  const numbered: VideoSourceDto[] = sources.slice(0, ANGLE_ACTIONS.length);
  const further = sources.slice(ANGLE_ACTIONS.length);

  return (
    <div role="group" aria-label={t('player.angle.group')} className="flex min-w-0 gap-1">
      {numbered.map((source, index) => {
        const hotkey = hotkeys[index] ?? null;
        const pressed = source.id === active?.id;
        const hintId = source.synced ? undefined : `${idPrefix}-${source.id}`;
        return (
          <Button
            key={source.id}
            size="sm"
            data-testid="angle-button"
            data-source-id={source.id}
            aria-label={hotkey === null ? source.label : `${source.label} [${hotkey}]`}
            aria-pressed={pressed}
            aria-describedby={hintId}
            title={
              source.synced ? source.label : `${source.label} – ${t('player.angle.notAligned')}`
            }
            className={cn(
              'min-w-0 shrink border-b-(length:--bar-width)',
              pressed && 'border-b-accent bg-surface-3',
            )}
            onClick={() => {
              setActiveId(source.id);
            }}
          >
            <span className="max-w-32 truncate">{source.label}</span>
            {hotkey !== null && <Kbd>{hotkey}</Kbd>}
            {hintId !== undefined && (
              <span id={hintId} hidden>
                {t('player.angle.notAligned')}
              </span>
            )}
          </Button>
        );
      })}
      {further.length > 0 && (
        <select
          aria-label={t('player.angle.more')}
          data-testid="source-select"
          value={further.some((source) => source.id === active?.id) ? active?.id : ''}
          onChange={(event) => {
            setActiveId(event.target.value);
          }}
          className="h-8 min-w-0 max-w-40 rounded-sm border border-border bg-surface-2 px-2 text-sm text-fg"
        >
          <option value="" disabled>
            {t('player.angle.more')}
          </option>
          {further.map((source) => (
            <option key={source.id} value={source.id}>
              {source.synced ? source.label : `${source.label} – ${t('player.angle.notAligned')}`}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
