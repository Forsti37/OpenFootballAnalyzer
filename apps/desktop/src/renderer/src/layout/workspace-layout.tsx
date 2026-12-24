// SPDX-License-Identifier: GPL-3.0-only
// Analysis workspace shell per DESIGN.md §3: resizable library | video | tag/inspector,
// transport + timeline dock, collapsible side panels, focus mode via keymap (view.focusMode).
import { Timeline } from '../tag/timeline';
import { formatBindingLabel, resolveKeymap, type KeymapOverrides } from '@ofa/core';
import type { PanelLayout, ProjectState, TagListColumn, WorkspaceLayout } from '@ofa/ipc';
import { Button, Kbd } from '@ofa/ui';
import { PanelLeftClose, PanelLeftOpen, Maximize2, Minimize2 } from 'lucide-react';
import {
  Group,
  Panel as ResizePanel,
  type Layout,
  type LayoutChangedMeta,
  usePanelRef,
} from 'react-resizable-panels';
import { useTranslation } from 'react-i18next';
import { bindingLabels } from '../i18n/binding-labels';
import { PlayerProvider } from '../player/player-controller';
import { usePlayerController } from '../player/use-player-controller';
import { TransportBar } from '../player/transport-bar';
import { VideoPane } from '../player/video-pane';
import { MatchOverlay } from '../match/match-overlay';
import { MatchProvider } from '../match/match-provider';
import { MilestoneMenu } from '../milestones/milestone-menu';
import { MilestoneProvider } from '../milestones/milestone-provider';
import { QuickAssignBar } from '../tag/quick-assign';
import { TagInspector } from '../tag/tag-inspector';
import { TagPanel } from '../tag/tag-panel';
import { TagToast } from '../tag/tag-toast';
import { TaggingProvider } from '../tag/tagging-session';
import {
  SportscodeExportDialog,
  type SportscodeExportDialogProps,
} from '../project/sportscode-export-dialog';
import {
  TagsCsvExportDialog,
  type TagsCsvExportDialogProps,
} from '../project/tags-csv-export-dialog';
import { ResizeHandle } from './resize-handle';
import { SidePanel } from './side-panel';

const DEFAULT_TAG_LIST_COLUMNS: TagListColumn[] = ['players', 'rating', 'labels', 'note'];

export interface WorkspaceLayoutProps {
  layout: WorkspaceLayout | null;
  onLayoutChange: (layout: WorkspaceLayout) => void;
  keymap: KeymapOverrides;
  quickAssignMs: number;
  onProjectOpened?: (project: ProjectState) => void;
  /** Project is read-only (another window holds the lock): imports are disabled. */
  projectPath: string;
  readOnly?: boolean;
  /** IO-1 dialog; lives here because it reads the tagging session (filter, tags). */
  sportscodeExport?: SportscodeExportDialogProps;
  /** IO-3 dialog; same tagging-session scope as Sportscode. */
  tagsCsvExport?: TagsCsvExportDialogProps;
}

function asPanelLayout(layout: Layout): PanelLayout {
  return layout;
}

export function AnalysisWorkspace({
  layout,
  onLayoutChange,
  keymap,
  quickAssignMs,
  onProjectOpened,
  projectPath,
  readOnly = false,
  sportscodeExport,
  tagsCsvExport,
}: WorkspaceLayoutProps): React.JSX.Element {
  const { t } = useTranslation();
  const focusMode = layout?.focusMode === true;
  const libraryRef = usePanelRef();
  const focusBinding =
    resolveKeymap(keymap).find((entry) => entry.action.id === 'view.focusMode')?.bindings[0] ??
    'F11';
  const focusChip = formatBindingLabel(focusBinding, bindingLabels(t));

  const onGroupLayout =
    (key: 'main' | 'side' | 'outer' | 'dock') =>
    (next: Layout, meta: LayoutChangedMeta): void => {
      if (!meta.isUserInteraction) return;
      const sizes = asPanelLayout(meta.requestedLayout ?? next);
      onLayoutChange({ [key]: sizes });
    };

  const toggleFocusMode = (): void => {
    onLayoutChange({ focusMode: !focusMode });
  };

  return (
    <PlayerProvider keymap={keymap} readOnly={readOnly}>
      <MatchProvider projectPath={projectPath}>
        <TaggingProvider keymap={keymap} quickAssignMs={quickAssignMs}>
          <MilestoneProvider keymap={keymap} projectPath={projectPath}>
            {sportscodeExport && <SportscodeExportDialog {...sportscodeExport} />}
            {tagsCsvExport && <TagsCsvExportDialog {...tagsCsvExport} />}
            <div
              className="relative flex min-h-0 flex-1 flex-col"
              data-focus-mode={focusMode || undefined}
            >
              <div className="flex h-8 shrink-0 items-center justify-end gap-1 border-b border-border bg-surface-1 px-2">
                {!focusMode && (
                  <>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={t('layout.collapseLibrary')}
                      onClick={() => libraryRef.current?.collapse()}
                    >
                      <PanelLeftClose aria-hidden />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={t('layout.expandLibrary')}
                      onClick={() => libraryRef.current?.expand()}
                    >
                      <PanelLeftOpen aria-hidden />
                    </Button>
                  </>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={focusMode ? t('layout.exitFocus') : t('layout.enterFocus')}
                  aria-pressed={focusMode}
                  onClick={toggleFocusMode}
                >
                  {focusMode ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
                </Button>
                <Kbd className="ml-1">{focusChip}</Kbd>
              </div>

              <Group
                key={focusMode ? 'outer-focus' : 'outer-normal'}
                orientation="vertical"
                className="min-h-0 flex-1"
                defaultLayout={layout?.outer}
                onLayoutChanged={onGroupLayout('outer')}
              >
                <ResizePanel id="workspace" minSize="40%" defaultSize="78%">
                  <Group
                    key={focusMode ? 'main-focus' : 'main-normal'}
                    orientation="horizontal"
                    className="h-full min-h-0"
                    defaultLayout={focusMode ? undefined : layout?.main}
                    onLayoutChanged={onGroupLayout('main')}
                  >
                    {!focusMode && (
                      <>
                        <ResizePanel
                          id="library"
                          panelRef={libraryRef}
                          collapsible
                          collapsedSize={0}
                          minSize={160}
                          defaultSize="22%"
                        >
                          <SidePanel
                            tab={layout?.sideTab ?? 'library'}
                            onTabChange={(sideTab) => {
                              onLayoutChange({ sideTab });
                            }}
                            columns={layout?.tagListColumns ?? DEFAULT_TAG_LIST_COLUMNS}
                            onColumnsChange={(tagListColumns) => {
                              onLayoutChange({ tagListColumns });
                            }}
                            statsRows={layout?.statsRows ?? 'players'}
                            statsColumns={layout?.statsColumns ?? 'categories'}
                            onStatsAxesChange={(axes) => {
                              onLayoutChange(axes);
                            }}
                            {...(onProjectOpened ? { onProjectOpened } : {})}
                          />
                        </ResizePanel>
                        <ResizeHandle orientation="horizontal" />
                      </>
                    )}

                    <ResizePanel id="video" minSize="30%" defaultSize={focusMode ? '70%' : '53%'}>
                      <div className="relative h-full min-h-0">
                        <VideoPane
                          overlay={
                            <MatchOverlay
                              keymap={keymap}
                              showClock={layout?.clockOverlay ?? true}
                              showScore={layout?.scoreOverlay ?? true}
                              onChange={onLayoutChange}
                            />
                          }
                        />
                        <QuickAssignBar />
                        <MilestoneMenu />
                        <TagToast />
                      </div>
                    </ResizePanel>
                    {/* VideoPane is the SRC-1 player (import + ofa-media). */}

                    <ResizeHandle orientation="horizontal" />

                    <ResizePanel
                      id="side"
                      collapsible={focusMode}
                      collapsedSize={0}
                      minSize={200}
                      defaultSize={focusMode ? '30%' : '25%'}
                    >
                      {focusMode ? (
                        <TagPane />
                      ) : (
                        <Group
                          orientation="vertical"
                          className="h-full min-h-0"
                          defaultLayout={layout?.side}
                          onLayoutChanged={onGroupLayout('side')}
                        >
                          <ResizePanel id="tagPanel" minSize={120} defaultSize="55%">
                            <TagPane />
                          </ResizePanel>
                          <ResizeHandle orientation="vertical" />
                          <ResizePanel
                            id="inspector"
                            collapsible
                            collapsedSize={0}
                            minSize={100}
                            defaultSize="45%"
                          >
                            <TagInspector />
                          </ResizePanel>
                        </Group>
                      )}
                    </ResizePanel>
                  </Group>
                </ResizePanel>

                <ResizeHandle orientation="vertical" />

                <ResizePanel
                  id="dock"
                  minSize={focusMode ? 80 : 96}
                  defaultSize={focusMode ? '12%' : '22%'}
                >
                  {focusMode ? (
                    <FocusDock />
                  ) : (
                    <Group
                      orientation="vertical"
                      className="h-full min-h-0"
                      defaultLayout={layout?.dock}
                      onLayoutChanged={onGroupLayout('dock')}
                    >
                      <ResizePanel id="transport" minSize={36} defaultSize={44} maxSize={72}>
                        <TransportBar />
                      </ResizePanel>
                      <ResizeHandle orientation="vertical" />
                      <ResizePanel id="timeline" minSize={48} defaultSize="70%">
                        <Timeline keymap={keymap} />
                      </ResizePanel>
                    </Group>
                  )}
                </ResizePanel>
              </Group>
            </div>
          </MilestoneProvider>
        </TaggingProvider>
      </MatchProvider>
    </PlayerProvider>
  );
}

function TagPane(): React.JSX.Element {
  return <TagPanel />;
}

function FocusDock(): React.JSX.Element {
  const { t } = useTranslation();
  const { active, currentMs, displayDurationMs } = usePlayerController();
  const spanMs = displayDurationMs > 0 ? displayDurationMs : (active?.durationMs ?? 0);
  const progress = spanMs > 0 ? Math.min(100, (currentMs / spanMs) * 100) : 0;
  return (
    <div className="flex h-full min-h-0 flex-col bg-surface-1">
      <div className="min-h-8 shrink-0">
        <TransportBar />
      </div>
      <div
        className="flex min-h-8 flex-1 items-center gap-3 border-t border-border px-3"
        aria-label={t('layout.miniTimeline')}
      >
        <div className="h-1.5 min-w-0 flex-1 rounded-sm bg-surface-3">
          <div className="h-full rounded-sm bg-accent" style={{ width: `${String(progress)}%` }} />
        </div>
      </div>
    </div>
  );
}
