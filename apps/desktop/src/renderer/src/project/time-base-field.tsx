// SPDX-License-Identifier: GPL-3.0-only
// IO-6: what 0:00 means in an export. Shared by the CSV and the Sportscode dialog.
import { useTranslation } from 'react-i18next';
import { useHasKickoff } from '../match/match-context';

export type TimeBaseChoice = 'video' | 'kickoff';

export function TimeBaseField({
  value,
  onChange,
}: {
  value: TimeBaseChoice;
  onChange: (value: TimeBaseChoice) => void;
}): React.JSX.Element {
  const { t } = useTranslation();
  const hasKickoff = useHasKickoff();
  return (
    <fieldset className="flex flex-col">
      <legend className="mb-1 text-xs font-medium text-fg-muted">
        {t('interop.timeBase.title')}
      </legend>
      {(['video', 'kickoff'] as const).map((base) => (
        <label key={base} className="flex min-h-8 items-center gap-2 text-sm">
          <input
            type="radio"
            name="export-time-base"
            data-testid={`time-base-${base}`}
            checked={value === base}
            disabled={base === 'kickoff' && !hasKickoff}
            onChange={() => {
              onChange(base);
            }}
          />
          {t(`interop.timeBase.${base}`)}
        </label>
      ))}
      <p className="text-xs text-fg-faint">
        {t(hasKickoff ? 'interop.timeBase.hint' : 'interop.timeBase.noKickoff')}
      </p>
    </fieldset>
  );
}
