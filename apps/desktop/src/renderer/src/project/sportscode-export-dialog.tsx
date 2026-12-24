// SPDX-License-Identifier: GPL-3.0-only
// IO-1: options dialog for the Sportscode XML export. Choices are remembered in app settings.
import {
  SUPPORTED_LANGUAGES,
  type AppSettings,
  type InteropExportOfaResult,
  type Language,
  type SportscodeExportSettings,
  type SportscodeGroups,
} from '@ofa/ipc';
import { Button, Dialog, DialogContent } from '@ofa/ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useHasKickoff } from '../match/match-context';
import { useTaggingSession } from '../tag/tagging-context';
import { TimeBaseField, type TimeBaseChoice } from './time-base-field';

const GROUP_KEYS = ['players', 'rating', 'zone', 'leadsTo', 'note'] as const;
const DEFAULT_GROUPS: SportscodeGroups = {
  players: true,
  rating: true,
  zone: true,
  leadsTo: true,
  note: true,
};

export interface SportscodeExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Remembered choices (`null` = defaults). */
  saved: SportscodeExportSettings | null;
  onSettingsChange: (settings: AppSettings) => void;
  onNotice: (message: string) => void;
}

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

export function SportscodeExportDialog({
  open,
  onOpenChange,
  saved,
  onSettingsChange,
  onNotice,
}: SportscodeExportDialogProps): React.JSX.Element | null {
  // Mounted only while open so the form always starts from the remembered choices.
  if (!open) return null;
  return (
    <SportscodeExportForm
      saved={saved}
      onClose={() => {
        onOpenChange(false);
      }}
      onSettingsChange={onSettingsChange}
      onNotice={onNotice}
    />
  );
}

interface FormProps {
  saved: SportscodeExportSettings | null;
  onClose: () => void;
  onSettingsChange: (settings: AppSettings) => void;
  onNotice: (message: string) => void;
}

function SportscodeExportForm({
  saved,
  onClose,
  onSettingsChange,
  onNotice,
}: FormProps): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const { tags, matchingIds } = useTaggingSession();
  const languageId = useId();
  const uiLanguage: Language = i18n.language.startsWith('en') ? 'en' : 'de';
  const filterCount = matchingIds === null ? 0 : matchingIds.size;
  const filterActive = matchingIds !== null;

  const [language, setLanguage] = useState<Language>(saved?.language ?? uiLanguage);
  const [scope, setScope] = useState<'all' | 'filter'>(
    saved?.scope === 'filter' && filterActive ? 'filter' : 'all',
  );
  const [groups, setGroups] = useState<SportscodeGroups>(saved?.groups ?? DEFAULT_GROUPS);
  const [anonymise, setAnonymise] = useState(saved?.anonymise ?? false);
  const hasKickoff = useHasKickoff();
  const [timeBase, setTimeBase] = useState<TimeBaseChoice>(saved?.timeBase ?? 'video');
  // Without a kick-off this export counts from the video; the remembered choice stays.
  const usedTimeBase = hasKickoff ? timeBase : 'video';
  const [busy, setBusy] = useState(false);

  const submit = async (): Promise<void> => {
    setBusy(true);
    const choices: SportscodeExportSettings = { language, timeBase, scope, groups, anonymise };
    // Remembering the choices must never block the export itself.
    try {
      onSettingsChange(await window.ofa.settings.update({ sportscodeExport: choices }));
    } catch {
      // Dialog defaults next time; the export below still runs.
    }
    let result: InteropExportOfaResult;
    try {
      result = await window.ofa.interop.exportSportscode({
        language,
        timeBase: usedTimeBase,
        groups,
        anonymise,
        ...(scope === 'filter' && matchingIds !== null ? { tagIds: [...matchingIds] } : {}),
      });
    } catch {
      onNotice(t('interop.export.errors.write_failed'));
      onClose();
      return;
    }
    setBusy(false);
    if (result.ok) {
      onNotice(t('interop.export.done', { name: baseName(result.path) }));
      onClose();
    } else if (result.error !== 'cancelled') {
      onNotice(t(`interop.export.errors.${result.error}`));
      onClose();
    }
  };

  const checkbox = 'size-4 rounded-sm border border-border bg-surface-2';
  const row = 'flex min-h-8 items-center gap-2 text-sm';

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <DialogContent
        title={t('interop.sportscode.title')}
        description={t('interop.sportscode.description')}
        closeLabel={t('actions.close')}
        footer={
          <>
            <Button variant="ghost" disabled={busy} onClick={onClose}>
              {t('actions.cancel')}
            </Button>
            <Button
              variant="primary"
              disabled={busy}
              data-testid="sportscode-export-submit"
              onClick={() => void submit()}
            >
              {t('interop.sportscode.submit')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <fieldset className="flex flex-col">
            <legend className="mb-1 text-xs font-medium text-fg-muted">
              {t('interop.sportscode.scope')}
            </legend>
            <label className={row}>
              <input
                type="radio"
                name="sportscode-scope"
                data-testid="sportscode-scope-all"
                checked={scope === 'all'}
                onChange={() => {
                  setScope('all');
                }}
              />
              {t('interop.sportscode.scopeAll', { count: tags.length })}
            </label>
            <label className={row}>
              <input
                type="radio"
                name="sportscode-scope"
                data-testid="sportscode-scope-filter"
                checked={scope === 'filter'}
                disabled={!filterActive}
                onChange={() => {
                  setScope('filter');
                }}
              />
              {t('interop.sportscode.scopeFilter', { count: filterCount })}
            </label>
            {!filterActive && (
              <p className="text-xs text-fg-faint">{t('interop.sportscode.scopeFilterHint')}</p>
            )}
          </fieldset>

          <TimeBaseField value={usedTimeBase} onChange={setTimeBase} />

          <div className="flex flex-col gap-1">
            <label htmlFor={languageId} className="text-xs font-medium text-fg-muted">
              {t('interop.sportscode.language')}
            </label>
            <select
              id={languageId}
              data-testid="sportscode-language"
              value={language}
              onChange={(event) => {
                setLanguage(event.target.value as Language);
              }}
              className="h-8 rounded-sm border border-border bg-surface-2 px-2 text-sm text-fg"
            >
              {SUPPORTED_LANGUAGES.map((code) => (
                <option key={code} value={code}>
                  {t(`settings.languages.${code}`)}
                </option>
              ))}
            </select>
          </div>

          <fieldset className="flex flex-col">
            <legend className="mb-1 text-xs font-medium text-fg-muted">
              {t('interop.sportscode.groups')}
            </legend>
            {GROUP_KEYS.map((key) => (
              <label key={key} className={row}>
                <input
                  type="checkbox"
                  className={checkbox}
                  data-testid={`sportscode-group-${key}`}
                  checked={groups[key]}
                  onChange={(event) => {
                    setGroups({ ...groups, [key]: event.target.checked });
                  }}
                />
                {t(`interop.sportscode.group.${key}`)}
              </label>
            ))}
          </fieldset>

          <div className="flex flex-col">
            <label className={row}>
              <input
                type="checkbox"
                className={checkbox}
                data-testid="sportscode-anonymise"
                checked={anonymise}
                onChange={(event) => {
                  setAnonymise(event.target.checked);
                }}
              />
              {t('interop.sportscode.anonymise')}
            </label>
            <p className="text-xs text-fg-faint">{t('interop.sportscode.anonymiseHint')}</p>
            {anonymise && groups.note ? (
              <p
                role="status"
                className="mt-1 text-xs text-milestone"
                data-testid="sportscode-anonymise-note-warning"
              >
                {t('interop.sportscode.anonymiseNoteWarning')}
              </p>
            ) : null}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
