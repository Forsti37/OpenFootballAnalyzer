// SPDX-License-Identifier: GPL-3.0-only
// IO-3: options dialog for the tag-list CSV export. Choices are remembered in app settings.
import {
  SUPPORTED_LANGUAGES,
  type AppSettings,
  type InteropExportOfaResult,
  type Language,
  type TagsCsvExportSettings,
} from '@ofa/ipc';
import { Button, Dialog, DialogContent } from '@ofa/ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useHasKickoff } from '../match/match-context';
import { useTaggingSession } from '../tag/tagging-context';
import { TimeBaseField, type TimeBaseChoice } from './time-base-field';

export interface TagsCsvExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Remembered choices (`null` = defaults). */
  saved: TagsCsvExportSettings | null;
  onSettingsChange: (settings: AppSettings) => void;
  onNotice: (message: string) => void;
}

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

export function TagsCsvExportDialog({
  open,
  onOpenChange,
  saved,
  onSettingsChange,
  onNotice,
}: TagsCsvExportDialogProps): React.JSX.Element | null {
  if (!open) return null;
  return (
    <TagsCsvExportForm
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
  saved: TagsCsvExportSettings | null;
  onClose: () => void;
  onSettingsChange: (settings: AppSettings) => void;
  onNotice: (message: string) => void;
}

function TagsCsvExportForm({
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
  const hasKickoff = useHasKickoff();
  const [timeBase, setTimeBase] = useState<TimeBaseChoice>(saved?.timeBase ?? 'video');
  // Without a kick-off this export counts from the video; the remembered choice stays.
  const usedTimeBase = hasKickoff ? timeBase : 'video';
  const [busy, setBusy] = useState(false);

  const submit = async (): Promise<void> => {
    setBusy(true);
    const choices: TagsCsvExportSettings = { language, timeBase, scope };
    try {
      onSettingsChange(await window.ofa.settings.update({ tagsCsvExport: choices }));
    } catch {
      // Dialog defaults next time; the export below still runs.
    }
    let result: InteropExportOfaResult;
    try {
      result = await window.ofa.interop.exportTagsCsv({
        language,
        timeBase: usedTimeBase,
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

  const row = 'flex min-h-8 items-center gap-2 text-sm';

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <DialogContent
        title={t('interop.tagsCsv.title')}
        description={t('interop.tagsCsv.description')}
        closeLabel={t('actions.close')}
        footer={
          <>
            <Button variant="ghost" disabled={busy} onClick={onClose}>
              {t('actions.cancel')}
            </Button>
            <Button
              variant="primary"
              disabled={busy}
              data-testid="tags-csv-export-submit"
              onClick={() => void submit()}
            >
              {t('interop.tagsCsv.submit')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <fieldset className="flex flex-col">
            <legend className="mb-1 text-xs font-medium text-fg-muted">
              {t('interop.tagsCsv.scope')}
            </legend>
            <label className={row}>
              <input
                type="radio"
                name="tags-csv-scope"
                data-testid="tags-csv-scope-all"
                checked={scope === 'all'}
                onChange={() => {
                  setScope('all');
                }}
              />
              {t('interop.tagsCsv.scopeAll', { count: tags.length })}
            </label>
            <label className={row}>
              <input
                type="radio"
                name="tags-csv-scope"
                data-testid="tags-csv-scope-filter"
                checked={scope === 'filter'}
                disabled={!filterActive}
                onChange={() => {
                  setScope('filter');
                }}
              />
              {t('interop.tagsCsv.scopeFilter', { count: filterCount })}
            </label>
            {!filterActive && (
              <p className="text-xs text-fg-faint">{t('interop.tagsCsv.scopeFilterHint')}</p>
            )}
          </fieldset>

          <TimeBaseField value={usedTimeBase} onChange={setTimeBase} />

          <div className="flex flex-col gap-1">
            <label htmlFor={languageId} className="text-xs font-medium text-fg-muted">
              {t('interop.tagsCsv.language')}
            </label>
            <select
              id={languageId}
              data-testid="tags-csv-language"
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
        </div>
      </DialogContent>
    </Dialog>
  );
}
