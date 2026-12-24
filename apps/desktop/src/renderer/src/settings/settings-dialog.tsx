// SPDX-License-Identifier: GPL-3.0-only
// Settings: language (SYS-1), projects folder (PRJ-1), keymap tab (KEY-2), quick-assign (TAG-3).
import type { KeymapOverrides } from '@ofa/core';
import {
  QUICK_ASSIGN_MS_MAX,
  QUICK_ASSIGN_MS_MIN,
  SUPPORTED_LANGUAGES,
  type AppSettings,
  type Language,
} from '@ofa/ipc';
import { Button, Dialog, DialogContent, DialogTrigger, Input } from '@ofa/ui';
import { Settings } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { changeLanguage } from '../i18n/i18n';
import { resolveLanguage } from '../i18n/resolve-language';
import { DriveSettings } from './drive-settings';
import { DiagnosticsSettings } from './diagnostics-settings';
import { UpdateSettings } from './update-settings';
import { WebstreamSettings } from './webstream-settings';
import { KeymapTab } from './keymap-tab';

const SYSTEM = 'system';
type LanguageChoice = Language | typeof SYSTEM;
type SettingsTab = 'general' | 'keymap';

export interface SettingsDialogProps {
  initialSettings: AppSettings;
  initialKeymap: KeymapOverrides;
  osLocale: string;
  /** Resolved folder (setting or Documents\OpenFootballAnalyzer default). */
  projectsFolder: string;
  onChooseProjectsFolder: () => void;
  onKeymapChange?: (overrides: KeymapOverrides) => void;
  onSettingsChange?: (settings: AppSettings) => void;
}

export function SettingsDialog({
  initialSettings,
  initialKeymap,
  osLocale,
  projectsFolder,
  onChooseProjectsFolder,
  onKeymapChange,
  onSettingsChange,
}: SettingsDialogProps): React.JSX.Element {
  const { t } = useTranslation();
  const selectId = useId();
  const hintId = useId();
  const folderHintId = useId();
  const quickAssignId = useId();
  const quickAssignHintId = useId();
  const [tab, setTab] = useState<SettingsTab>('general');
  const [language, setLanguage] = useState<Language | null>(initialSettings.language);
  const [quickAssignMs, setQuickAssignMs] = useState(initialSettings.quickAssignMs);
  const [keymap, setKeymap] = useState<KeymapOverrides>(initialKeymap);
  const [saveFailed, setSaveFailed] = useState(false);
  // One save at a time: the select is disabled while pending, so responses can't arrive out of
  // order and leave UI, i18next and the database disagreeing.
  const [saving, setSaving] = useState(false);
  const systemLanguage = resolveLanguage(null, osLocale);

  const onChange = async (choice: LanguageChoice): Promise<void> => {
    const next = choice === SYSTEM ? null : choice;
    setSaving(true);
    let saved: AppSettings;
    try {
      saved = await window.ofa.settings.update({ language: next });
    } catch {
      setSaveFailed(true);
      setSaving(false);
      return;
    }
    setLanguage(saved.language);
    setQuickAssignMs(saved.quickAssignMs);
    onSettingsChange?.(saved);
    setSaveFailed(false);
    setSaving(false);
    // Resources are bundled, so switching cannot fail for a supported language.
    await changeLanguage(resolveLanguage(saved.language, osLocale));
  };

  const onQuickAssignBlur = async (raw: string): Promise<void> => {
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) {
      setQuickAssignMs(initialSettings.quickAssignMs);
      return;
    }
    const next = Math.min(QUICK_ASSIGN_MS_MAX, Math.max(QUICK_ASSIGN_MS_MIN, parsed));
    setSaving(true);
    try {
      const saved = await window.ofa.settings.update({ quickAssignMs: next });
      setQuickAssignMs(saved.quickAssignMs);
      onSettingsChange?.(saved);
      setSaveFailed(false);
    } catch {
      setSaveFailed(true);
    }
    setSaving(false);
  };

  const persistKeymap = async (next: KeymapOverrides): Promise<void> => {
    // IPC schema uses mutable arrays; core overrides are readonly.
    const payload = Object.fromEntries(
      Object.entries(next).map(([id, bindings]) => [id, [...bindings]]),
    );
    const saved = await window.ofa.keymap.set(payload);
    setKeymap(saved);
    onKeymapChange?.(saved);
  };

  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) setTab('general');
      }}
    >
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={t('actions.openSettings')}>
          <Settings aria-hidden />
        </Button>
      </DialogTrigger>
      <DialogContent
        title={t('settings.title')}
        closeLabel={t('actions.close')}
        size={tab === 'keymap' ? 'lg' : 'md'}
      >
        <div className="mb-4 flex gap-1 border-b border-border pb-2" role="tablist">
          <Button
            role="tab"
            aria-selected={tab === 'general'}
            variant={tab === 'general' ? 'secondary' : 'ghost'}
            onClick={() => {
              setTab('general');
            }}
          >
            {t('settings.tabs.general')}
          </Button>
          <Button
            role="tab"
            aria-selected={tab === 'keymap'}
            variant={tab === 'keymap' ? 'secondary' : 'ghost'}
            onClick={() => {
              setTab('keymap');
            }}
          >
            {t('settings.tabs.keymap')}
          </Button>
        </div>

        {tab === 'general' ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <label htmlFor={selectId} className="text-xs font-medium text-fg-muted">
                {t('settings.language')}
              </label>
              <select
                id={selectId}
                aria-describedby={hintId}
                value={language ?? SYSTEM}
                disabled={saving}
                onChange={(event) => void onChange(event.target.value as LanguageChoice)}
                className="h-8 rounded-sm border border-border bg-surface-2 px-2 text-sm text-fg"
              >
                <option value={SYSTEM}>
                  {t('settings.languageSystem', {
                    language: t(`settings.languages.${systemLanguage}`),
                  })}
                </option>
                {SUPPORTED_LANGUAGES.map((code) => (
                  <option key={code} value={code}>
                    {t(`settings.languages.${code}`)}
                  </option>
                ))}
              </select>
              <p id={hintId} className="text-xs text-fg-faint">
                {t('settings.languageHint')}
              </p>
              {saveFailed && (
                <p role="alert" className="text-xs text-rating-bad">
                  {t('settings.saveFailed')}
                </p>
              )}
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium text-fg-muted">
                {t('settings.projectsFolder')}
              </span>
              <div className="flex items-center gap-2">
                <span
                  className="min-w-0 flex-1 truncate rounded-sm border border-border bg-surface-2 px-2 py-1.5 font-mono text-xs text-fg"
                  title={projectsFolder}
                  aria-describedby={folderHintId}
                >
                  {projectsFolder}
                </span>
                <Button type="button" onClick={onChooseProjectsFolder}>
                  {t('settings.changeProjectsFolder')}
                </Button>
              </div>
              <p id={folderHintId} className="text-xs text-fg-faint">
                {t('settings.projectsFolderHint')}
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <label htmlFor={quickAssignId} className="text-xs font-medium text-fg-muted">
                {t('settings.quickAssign')}
              </label>
              <Input
                id={quickAssignId}
                type="number"
                min={QUICK_ASSIGN_MS_MIN}
                max={QUICK_ASSIGN_MS_MAX}
                step={100}
                value={quickAssignMs}
                disabled={saving}
                aria-describedby={quickAssignHintId}
                data-testid="settings-quick-assign"
                onChange={(event) => {
                  const value = Number.parseInt(event.target.value, 10);
                  if (Number.isFinite(value)) setQuickAssignMs(value);
                }}
                onBlur={(event) => {
                  void onQuickAssignBlur(event.target.value);
                }}
              />
              <p id={quickAssignHintId} className="text-xs text-fg-faint">
                {t('settings.quickAssignHint')}
              </p>
            </div>

            <DriveSettings />
            <WebstreamSettings />
            <UpdateSettings
              autoUpdate={initialSettings.autoUpdate}
              onSettingsChange={onSettingsChange}
            />
            <DiagnosticsSettings
              crashReports={initialSettings.crashReports}
              onSettingsChange={onSettingsChange}
            />
          </div>
        ) : (
          <KeymapTab overrides={keymap} onOverridesChange={persistKeymap} />
        )}
      </DialogContent>
    </Dialog>
  );
}
