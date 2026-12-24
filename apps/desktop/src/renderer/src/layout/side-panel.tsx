// SPDX-License-Identifier: GPL-3.0-only
// Left panel per DESIGN.md §3 ("Library / Tag list"): two tabs, the choice persists in layout.
import type { MatrixColumnAxis, MatrixRowAxis } from '@ofa/core';
import type { ProjectState, TagListColumn } from '@ofa/ipc';
import { cn } from '@ofa/ui';
import { useTranslation } from 'react-i18next';
import { LibraryPanel } from '../library/library-panel';
import { StatsPanel } from '../stats/stats-panel';
import { TagListPanel } from '../tag/tag-list-panel';

export type SideTab = 'library' | 'tags' | 'stats';

export interface SidePanelProps {
  tab: SideTab;
  onTabChange: (tab: SideTab) => void;
  columns: readonly TagListColumn[];
  onColumnsChange: (columns: TagListColumn[]) => void;
  statsRows: MatrixRowAxis;
  statsColumns: MatrixColumnAxis;
  onStatsAxesChange: (axes: { statsRows?: MatrixRowAxis; statsColumns?: MatrixColumnAxis }) => void;
  onProjectOpened?: (project: ProjectState) => void;
}

const TABS: readonly SideTab[] = ['library', 'tags', 'stats'];

export function SidePanel({
  tab,
  onTabChange,
  columns,
  onColumnsChange,
  statsRows,
  statsColumns,
  onStatsAxesChange,
  onProjectOpened,
}: SidePanelProps): React.JSX.Element {
  const { t } = useTranslation();
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const index = TABS.indexOf(tab);
    const next =
      TABS[(index + (event.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length] ?? tab;
    onTabChange(next);
    document.getElementById(`side-tab-${next}`)?.focus();
  };
  return (
    <div className="flex h-full min-h-0 flex-col bg-surface-1">
      <div
        role="tablist"
        aria-label={t('sidePanel.tabs')}
        className="flex h-8 shrink-0 border-b border-border"
        onKeyDown={onKeyDown}
      >
        {TABS.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`side-tab-${id}`}
            aria-selected={tab === id}
            aria-controls={`side-panel-${id}`}
            tabIndex={tab === id ? 0 : -1}
            className={cn(
              'flex-1 border-b-2 text-xs font-medium transition-colors duration-[var(--duration-fast)]',
              tab === id
                ? 'border-accent text-fg'
                : 'border-transparent text-fg-muted hover:text-fg',
            )}
            onClick={() => {
              onTabChange(id);
            }}
          >
            {t(`sidePanel.${id}`)}
          </button>
        ))}
      </div>
      {/* Both panels stay mounted (hidden when inactive) so filter inputs, scroll position and
          library navigation survive a tab switch. */}
      <div
        role="tabpanel"
        id="side-panel-library"
        aria-labelledby="side-tab-library"
        hidden={tab !== 'library'}
        className="min-h-0 flex-1"
      >
        <LibraryPanel {...(onProjectOpened ? { onProjectOpened } : {})} />
      </div>
      <div
        role="tabpanel"
        id="side-panel-tags"
        aria-labelledby="side-tab-tags"
        hidden={tab !== 'tags'}
        className="min-h-0 flex-1"
      >
        <TagListPanel columns={columns} onColumnsChange={onColumnsChange} />
      </div>
      <div
        role="tabpanel"
        id="side-panel-stats"
        aria-labelledby="side-tab-stats"
        hidden={tab !== 'stats'}
        className="min-h-0 flex-1"
      >
        {/* Mounted only while visible: the matrix recomputes on every tag change. */}
        {tab === 'stats' ? (
          <StatsPanel
            rows={statsRows}
            columns={statsColumns}
            onAxesChange={onStatsAxesChange}
            onShowTags={() => {
              onTabChange('tags');
            }}
          />
        ) : null}
      </div>
    </div>
  );
}
