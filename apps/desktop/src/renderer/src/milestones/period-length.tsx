// SPDX-License-Identifier: GPL-3.0-only
// SYNC-5: length of a half for this match; the team sets the default.
import { PERIOD_MINUTES } from '@ofa/core';
import { Input } from '@ofa/ui';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMatch } from '../match/match-context';

export function PeriodLength(): React.JSX.Element {
  const { t } = useTranslation();
  const id = useId();
  const { state, setPeriodMinutes } = useMatch();
  const [draft, setDraft] = useState<string | null>(null);
  const minutes = draft === null ? state.periodMinutes : Number(draft);
  const valid =
    Number.isInteger(minutes) && minutes >= PERIOD_MINUTES.min && minutes <= PERIOD_MINUTES.max;
  const cancelled = useRef(false);
  const commit = (): void => {
    const discard = cancelled.current || !valid;
    cancelled.current = false;
    setDraft(null);
    if (discard) return;
    if (minutes !== state.periodMinutes) void setPeriodMinutes(minutes);
  };
  return (
    <div className="flex items-center gap-2 border-t border-border pt-2 text-xs text-fg-muted">
      <label htmlFor={id}>{t('match.periodLength')}</label>
      <Input
        id={id}
        className="h-8 w-16 font-mono"
        inputMode="numeric"
        maxLength={2}
        value={draft ?? String(state.periodMinutes)}
        data-testid="period-minutes"
        aria-invalid={!valid}
        aria-describedby={valid ? undefined : `${id}-error`}
        onChange={(event) => {
          setDraft(event.target.value);
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          // Back to the menu keys. An invalid number stays, with the reason next to it.
          if (event.key === 'Enter' && valid) event.currentTarget.blur();
          if (event.key === 'Escape') {
            cancelled.current = true;
            event.currentTarget.blur();
          }
        }}
      />
      {t('match.minutes')}
      {!valid && (
        <span id={`${id}-error`} role="alert" className="text-rating-bad">
          {t('match.minutesRange', PERIOD_MINUTES)}
        </span>
      )}
    </div>
  );
}
