// SPDX-License-Identifier: GPL-3.0-only
// PRJ-1/3: start screen — library (teams/seasons/matches), open folder, recent projects.
import type {
  InteropImportError,
  InteropImportOfaResult,
  InteropImportSportscodeError,
  InteropImportSportscodeResult,
  ProjectError,
  ProjectResult,
  ProjectState,
  RecentProject,
} from '@ofa/ipc';
import { Button, Input, Panel } from '@ofa/ui';
import { FileDown, FolderOpen, X } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LibraryPanel } from '../library/library-panel';
import { PROJECT_ERROR_KEYS } from './project-errors';

export interface StartScreenProps {
  projectsFolder: string;
  onChangeFolder: () => void;
  onOpened: (project: ProjectState) => void;
  /** Status text that must outlive this screen (shown by the app after the project opens). */
  onNotice?: (message: string) => void;
}

export function StartScreen({
  projectsFolder,
  onChangeFolder,
  onOpened,
  onNotice,
}: StartScreenProps): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const nameId = useId();
  const errorId = useId();
  const [name, setName] = useState('');
  const [recent, setRecent] = useState<RecentProject[]>([]);
  const [error, setError] = useState<ProjectError | null>(null);
  const [busy, setBusy] = useState(false);
  const [importError, setImportError] = useState<
    | {
        kind: 'ofa';
        error: Exclude<InteropImportError, 'cancelled'>;
        issues: string[];
      }
    | {
        kind: 'sportscode';
        error: Exclude<InteropImportSportscodeError, 'cancelled'>;
        issues: string[];
      }
    | null
  >(null);

  useEffect(() => {
    void window.ofa.project.recent().then(setRecent);
  }, []);

  const handle = async (action: () => Promise<ProjectResult | null>): Promise<void> => {
    setBusy(true);
    try {
      const result = await action();
      if (result === null) return; // dialog cancelled
      if (result.ok) {
        onOpened(result.project);
      } else {
        setError(result.error);
        setRecent(await window.ofa.project.recent());
      }
    } catch {
      setError('failed');
    } finally {
      setBusy(false);
    }
  };

  const importOfa = async (): Promise<void> => {
    setBusy(true);
    setImportError(null);
    try {
      const result: InteropImportOfaResult = await window.ofa.interop.importOfa();
      if (result.ok) {
        const { tags, links, templateAdded, warnings } = result.report;
        const parts = [
          `${t('interop.import.tags', { count: tags })}, ${t('interop.import.links', { count: links })}`,
        ];
        if (templateAdded) parts.push(t('interop.import.template'));
        if (warnings.length > 0)
          parts.push(t('interop.import.warnings', { count: warnings.length }));
        onNotice?.(t('interop.import.done', { summary: parts.join(' · ') }));
        onOpened(result.project);
      } else if (result.error !== 'cancelled') {
        setImportError({
          kind: 'ofa',
          error: result.error,
          issues: (result.issues ?? []).slice(0, 5),
        });
      }
    } catch {
      setImportError({ kind: 'ofa', error: 'read_failed', issues: [] });
    } finally {
      setBusy(false);
    }
  };

  const importSportscode = async (): Promise<void> => {
    setBusy(true);
    setImportError(null);
    try {
      const result: InteropImportSportscodeResult = await window.ofa.interop.importSportscode();
      if (result.ok) {
        const { instances, categories, warnings } = result.report;
        const parts = [
          `${t('interop.importSportscode.tags', { count: instances })}, ${t('interop.importSportscode.categories', { count: categories })}`,
        ];
        if (result.report.templateAdded) parts.push(t('interop.import.template'));
        if (warnings.length > 0)
          parts.push(t('interop.import.warnings', { count: warnings.length }));
        onNotice?.(t('interop.import.done', { summary: parts.join(' · ') }));
        onOpened(result.project);
      } else if (result.error !== 'cancelled') {
        setImportError({
          kind: 'sportscode',
          error: result.error,
          issues: (result.issues ?? []).slice(0, 5),
        });
      }
    } catch {
      setImportError({ kind: 'sportscode', error: 'read_failed', issues: [] });
    } finally {
      setBusy(false);
    }
  };

  const date = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <main className="flex h-full items-start justify-center overflow-auto p-8">
      <div className="flex w-full max-w-start-shell flex-col gap-6 lg:flex-row lg:items-start">
        <div className="flex min-h-(--layout-start-min-h) w-full flex-col lg:w-start-list">
          <LibraryPanel variant="page" onProjectOpened={onOpened} />
        </div>
        <div className="flex w-full flex-col gap-4 lg:max-w-start-side lg:flex-1">
          <h1 className="text-xl font-semibold">{t('start.title')}</h1>

          <Panel title={t('start.newProject')}>
            <form
              className="flex flex-col gap-2 p-3"
              onSubmit={(event) => {
                event.preventDefault();
                void handle(() => window.ofa.project.create(name));
              }}
            >
              <label htmlFor={nameId} className="text-xs font-medium text-fg-muted">
                {t('start.nameLabel')}
              </label>
              <div className="flex gap-2">
                <Input
                  id={nameId}
                  value={name}
                  placeholder={t('start.namePlaceholder')}
                  aria-invalid={error === 'invalid_name' || error === 'exists'}
                  aria-describedby={error ? errorId : undefined}
                  onChange={(event) => {
                    setName(event.target.value);
                    setError(null);
                  }}
                  autoFocus
                />
                <Button type="submit" variant="primary" disabled={busy || name.trim() === ''}>
                  {t('start.create')}
                </Button>
              </div>
              <div className="flex items-center gap-2 text-xs text-fg-muted">
                <span>{t('start.location')}</span>
                <span className="min-w-0 truncate font-mono text-fg" title={projectsFolder}>
                  {projectsFolder}
                </span>
                <Button type="button" variant="ghost" size="sm" onClick={onChangeFolder}>
                  {t('start.change')}
                </Button>
              </div>
            </form>
          </Panel>

          {error && (
            <p id={errorId} role="alert" className="text-sm text-rating-bad">
              {t(PROJECT_ERROR_KEYS[error])}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <Button
              disabled={busy}
              onClick={() => void handle(() => window.ofa.project.pickAndOpen())}
            >
              <FolderOpen aria-hidden />
              {t('start.open')}
            </Button>
            <Button data-testid="start-import-ofa" disabled={busy} onClick={() => void importOfa()}>
              <FileDown aria-hidden />
              {t('interop.import.button')}
            </Button>
            <Button
              data-testid="start-import-sportscode"
              disabled={busy}
              onClick={() => void importSportscode()}
            >
              <FileDown aria-hidden />
              {t('interop.importSportscode.button')}
            </Button>
          </div>

          {importError && (
            <div role="alert" data-testid="start-import-error" className="flex flex-col gap-1">
              <p className="text-sm text-rating-bad">
                {importError.kind === 'sportscode'
                  ? t(`interop.importSportscode.errors.${importError.error}`)
                  : t(`interop.import.errors.${importError.error}`)}
              </p>
              {importError.issues.length > 0 && (
                <ul className="list-disc pl-5 text-xs text-fg-muted">
                  {importError.issues.map((issue, index) => (
                    <li key={index}>{issue}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <Panel title={t('start.recent')}>
            {recent.length === 0 ? (
              <p className="p-3 text-sm text-fg-muted">{t('start.recentEmpty')}</p>
            ) : (
              <ul className="flex flex-col">
                {recent.map((entry) => (
                  <li
                    key={entry.path}
                    className="flex items-center gap-2 border-b border-border last:border-b-0"
                  >
                    <button
                      type="button"
                      disabled={busy || !entry.available}
                      onClick={() => void handle(() => window.ofa.project.openRecent(entry.path))}
                      className="flex min-w-0 flex-1 flex-col items-start gap-0.5 px-3 py-2 text-left hover:bg-surface-3 disabled:hover:bg-transparent"
                    >
                      <span
                        className={entry.available ? 'text-sm text-fg' : 'text-sm text-fg-faint'}
                      >
                        {entry.name}
                      </span>
                      <span className="w-full truncate font-mono text-2xs text-fg-faint">
                        {entry.available ? entry.path : `${t('start.missing')} · ${entry.path}`}
                      </span>
                    </button>
                    <span className="shrink-0 font-mono text-2xs text-fg-muted">
                      {date.format(entry.openedAt)}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={t('start.forget', { name: entry.name })}
                      onClick={() =>
                        void window.ofa.project.forgetRecent(entry.path).then(setRecent)
                      }
                    >
                      <X aria-hidden />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </main>
  );
}
