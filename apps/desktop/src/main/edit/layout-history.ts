// SPDX-License-Identifier: GPL-3.0-only
// Layout edits (panel sizes, focus mode) go through the session undo stack (PRJ-7); view
// preferences (side tab, tag-list columns) persist without an undo step.
import type { AppSettings, AppSettingsPatch, WorkspaceLayout } from '@ofa/ipc';
import type { HistoryService } from './history-service';
import type { SettingsStore, SettingsUpdate } from '../settings-store';

/** Rapid panel drags coalesce into one undo step. */
export const LAYOUT_COALESCE_MS = 500;

/**
 * View preferences (sideTab, tagListColumns) persist but never take an undo step: Ctrl+Z right
 * after switching to the Tags tab must undo the last *edit* (a tag, a link), not the tab switch.
 */
function undoablePart(layout: WorkspaceLayout | null): WorkspaceLayout {
  const undoable: WorkspaceLayout = {};
  if (layout?.main !== undefined) undoable.main = layout.main;
  if (layout?.side !== undefined) undoable.side = layout.side;
  if (layout?.outer !== undefined) undoable.outer = layout.outer;
  if (layout?.dock !== undefined) undoable.dock = layout.dock;
  if (layout?.focusMode !== undefined) undoable.focusMode = layout.focusMode;
  return undoable;
}

function viewPart(layout: WorkspaceLayout | null): WorkspaceLayout {
  const view: WorkspaceLayout = {};
  if (layout?.sideTab !== undefined) view.sideTab = layout.sideTab;
  if (layout?.tagListColumns !== undefined) view.tagListColumns = layout.tagListColumns;
  return view;
}

/** Restores the undoable part of `target` while keeping the current view preferences. */
function withCurrentView(
  target: WorkspaceLayout | null,
  current: WorkspaceLayout | null,
): WorkspaceLayout | null {
  const view = viewPart(current);
  if (target === null && Object.keys(view).length === 0) return null;
  return { ...undoablePart(target), ...view };
}

export interface LayoutAwareSettings extends SettingsStore {
  /** Same as update, but layout keys are recorded on the undo stack. */
  update(patch: SettingsUpdate): AppSettings;
}

/**
 * Wraps the settings store so layout mutations are undoable. Language / projectsFolder
 * still update immediately without entering the stack.
 */
export function createLayoutAwareSettings(
  settings: SettingsStore,
  history: HistoryService,
): LayoutAwareSettings {
  return {
    get: () => settings.get(),
    update(patch) {
      if (!('layout' in patch) || patch.layout === undefined) {
        return settings.update(patch);
      }

      const previousLayout = settings.get().layout;
      const next = settings.update(patch);
      const nextLayout = next.layout;

      // Skip no-op writes and pure view-preference changes (tab, list columns).
      if (
        JSON.stringify(undoablePart(previousLayout)) === JSON.stringify(undoablePart(nextLayout))
      ) {
        return next;
      }

      history.push(
        {
          coalesceKey: 'layout',
          undo: () => {
            settings.update({ layout: withCurrentView(previousLayout, settings.get().layout) });
          },
          redo: () => {
            settings.update({ layout: withCurrentView(nextLayout, settings.get().layout) });
          },
        },
        { coalesceWithinMs: LAYOUT_COALESCE_MS },
      );
      return next;
    },
  };
}

/** Narrow renderer patch helper used by tests. */
export function layoutPatch(layout: WorkspaceLayout): AppSettingsPatch {
  return { layout };
}
