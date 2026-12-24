// SPDX-License-Identifier: GPL-3.0-only
// App root: start screen while no project is open, otherwise the analysis workspace.
import type { KeymapOverrides } from '@ofa/core';
import type { AppSettings, ProjectResult, ProjectState, WorkspaceLayout } from '@ofa/ipc';
import { Button } from '@ofa/ui';
import { CircleHelp, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CrashBanner } from './diagnostics/crash-banner';
import { LiveBadge } from './live/live-badge';
import { LiveDiskBanner } from './live/live-disk-banner';
import { LiveRecoveryBanner } from './live/live-recovery-banner';
import { LiveWindowBanner } from './live/live-window-banner';
import { isWorkDialogOpen } from './hotkeys/hotkey-target';
import { useHotkeys } from './hotkeys/use-hotkeys';
import { AnalysisWorkspace } from './layout/workspace-layout';
import { ProjectMenu } from './project/project-menu';
import { ReadOnlyBanner } from './project/read-only-banner';
import { StartScreen } from './project/start-screen';
import { UpdateReadyNote } from './settings/update-ready-note';
import { SettingsDialog } from './settings/settings-dialog';

export interface AppProps {
  initialSettings: AppSettings;
  initialKeymap: KeymapOverrides;
  initialProject: ProjectState | null;
  osLocale: string;
  defaultProjectsFolder: string;
}

export function App({
  initialSettings,
  initialKeymap,
  initialProject,
  osLocale,
  defaultProjectsFolder,
}: AppProps): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const [settings, setSettings] = useState(initialSettings);
  const [keymap, setKeymap] = useState<KeymapOverrides>(initialKeymap);
  const [project, setProject] = useState(initialProject);
  // Main may switch the project to read-only on its own (another PC took the lock over).
  useEffect(() => window.ofa.project.onStateChange(setProject), []);
  const [editError, setEditError] = useState<'undo' | 'redo' | null>(null);
  useEffect(() => {
    if (editError === null) return undefined;
    const timer = setTimeout(() => {
      setEditError(null);
    }, 3000);
    return () => {
      clearTimeout(timer);
    };
  }, [editError]);
  const [notice, setNotice] = useState<string | null>(null);
  const [sportscodeOpen, setSportscodeOpen] = useState(false);
  const [tagsCsvOpen, setTagsCsvOpen] = useState(false);
  useEffect(() => {
    if (notice === null) return undefined;
    const timer = setTimeout(() => {
      setNotice(null);
    }, 5000);
    return () => {
      clearTimeout(timer);
    };
  }, [notice]);
  const projectsFolder = settings.projectsFolder ?? defaultProjectsFolder;

  const persistLayout = (patch: WorkspaceLayout): void => {
    // Merge in setState so rapid panel drags cannot clobber each other.
    setSettings((current) => {
      const layout = { ...(current.layout ?? {}), ...patch };
      void window.ofa.settings.update({ layout });
      return { ...current, layout };
    });
  };

  // Global actions (focus mode, undo/redo). Player transport is wired inside PlayerProvider.
  useHotkeys({
    overrides: keymap,
    activeScopes: ['global'],
    handlers: {
      'view.focusMode': () => {
        // Switching the layout would close the align view and drop what is not saved yet.
        if (isWorkDialogOpen(document)) return;
        setSettings((current) => {
          const focusMode = current.layout?.focusMode !== true;
          const layout = { ...(current.layout ?? {}), focusMode };
          void window.ofa.settings.update({ layout });
          return { ...current, layout };
        });
      },
      'edit.undo': () => {
        if (isWorkDialogOpen(document)) return;
        void window.ofa.edit.undo().then(async (result) => {
          if (result.failed) setEditError('undo');
          // Layout may have changed in main; refresh settings + keep React in sync.
          const next = await window.ofa.settings.get();
          setSettings(next);
        });
      },
      'edit.redo': () => {
        if (isWorkDialogOpen(document)) return;
        void window.ofa.edit.redo().then(async (result) => {
          if (result.failed) setEditError('redo');
          const next = await window.ofa.settings.get();
          setSettings(next);
        });
      },
    },
  });

  const chooseProjectsFolder = (): void => {
    void window.ofa.settings.chooseProjectsFolder().then(setSettings);
  };
  const applyResult = (result: ProjectResult): void => {
    if (result.ok) setProject(result.project);
  };

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-10 shrink-0 items-center gap-4 border-b border-border bg-surface-1 px-3">
        <span className="text-sm font-semibold">{t('app.name')}</span>
        {project && (
          <>
            <span className="min-w-0 truncate text-sm text-fg-muted" title={project.path}>
              {project.name}
            </span>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('project.close')}
              onClick={() => {
                void window.ofa.project.close().then(() => {
                  setProject(null);
                });
              }}
            >
              <X aria-hidden />
            </Button>
            <ProjectMenu
              onNotice={setNotice}
              onExportSportscode={() => {
                setSportscodeOpen(true);
              }}
              onExportTagsCsv={() => {
                setTagsCsvOpen(true);
              }}
            />
          </>
        )}
        {project && (
          <div className="ml-auto">
            <LiveBadge readOnly={project.readOnly} />
          </div>
        )}
        <div className={project ? 'flex' : 'ml-auto flex'}>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('actions.openHelp')}
            title={t('actions.openHelp')}
            data-testid="open-help"
            onClick={() => {
              const language = i18n.resolvedLanguage === 'de' ? 'de' : 'en';
              void window.ofa.app.openHelp(language);
            }}
          >
            <CircleHelp aria-hidden />
          </Button>
          <SettingsDialog
            initialSettings={settings}
            initialKeymap={keymap}
            osLocale={osLocale}
            projectsFolder={projectsFolder}
            onChooseProjectsFolder={chooseProjectsFolder}
            onKeymapChange={setKeymap}
            onSettingsChange={setSettings}
          />
        </div>
      </header>

      {!project && <UpdateReadyNote />}
      <CrashBanner enabled={settings.crashReports} />
      {project && <LiveDiskBanner />}
      {project && <LiveWindowBanner key={`window:${project.path}`} />}
      {project && !project.readOnly && <LiveRecoveryBanner key={`recovery:${project.path}`} />}

      {project?.readOnly && (
        <ReadOnlyBanner
          project={project}
          onTakeOver={() => void window.ofa.project.takeOver().then(applyResult)}
        />
      )}

      {editError ? (
        <div
          role="status"
          className="fixed bottom-3 left-3 z-50 max-w-xs rounded-sm border border-border bg-surface-2 px-2 py-1.5 text-sm text-fg shadow-overlay"
        >
          {editError === 'undo' ? t('project.undoFailed') : t('project.redoFailed')}
        </div>
      ) : null}

      {notice ? (
        <div
          role="status"
          data-testid="app-notice"
          className="fixed bottom-3 left-3 z-50 max-w-sm rounded-sm border border-border bg-surface-2 px-2 py-1.5 text-sm text-fg shadow-overlay"
        >
          {notice}
        </div>
      ) : null}

      {project ? (
        <AnalysisWorkspace
          layout={settings.layout}
          onLayoutChange={persistLayout}
          keymap={keymap}
          quickAssignMs={settings.quickAssignMs}
          onProjectOpened={setProject}
          projectPath={project.path}
          readOnly={project.readOnly}
          sportscodeExport={{
            open: sportscodeOpen,
            onOpenChange: setSportscodeOpen,
            saved: settings.sportscodeExport,
            onSettingsChange: setSettings,
            onNotice: setNotice,
          }}
          tagsCsvExport={{
            open: tagsCsvOpen,
            onOpenChange: setTagsCsvOpen,
            saved: settings.tagsCsvExport,
            onSettingsChange: setSettings,
            onNotice: setNotice,
          }}
        />
      ) : (
        <StartScreen
          projectsFolder={projectsFolder}
          onChangeFolder={chooseProjectsFolder}
          onOpened={setProject}
          onNotice={setNotice}
        />
      )}
    </div>
  );
}
