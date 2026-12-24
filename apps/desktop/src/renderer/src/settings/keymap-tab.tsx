// SPDX-License-Identifier: GPL-3.0-only
// KEY-2: rebind by capture, conflict warning with take-over, per-action and global reset,
// export/import of the ofa-keymap JSON file (overrides only).
import {
  assignBinding,
  bindingFromKeyEvent,
  bindingFromMouseEvent,
  bindingFromWheelEvent,
  conflictingActions,
  findConflicts,
  formatBindingLabel,
  resetActions,
  resolveKeymap,
  setActionBindings,
  type ActionDefinition,
  type BindingLabels,
  type KeymapOverrides,
  type KeymapScope,
  type ResolvedAction,
} from '@ofa/core';
import {
  Button,
  Kbd,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@ofa/ui';
import { useEffect, useId, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { bindingLabels } from '../i18n/binding-labels';

export interface KeymapTabProps {
  overrides: KeymapOverrides;
  onOverridesChange: (next: KeymapOverrides) => Promise<void>;
}

type CaptureState =
  | { kind: 'idle' }
  | { kind: 'listening'; actionId: string }
  | {
      kind: 'conflict';
      actionId: string;
      binding: string;
      conflicts: readonly ActionDefinition[];
    };

const SCOPE_ORDER: readonly KeymapScope[] = [
  'global',
  'player',
  'align',
  'tagging',
  'presentation',
];

type Translate = TFunction;

/** Registry label keys are typed as template literals; i18n knows the concrete keys. */
function actionLabel(t: Translate, labelKey: ActionDefinition['labelKey']): string {
  return t(labelKey as 'keymap.actions.edit.undo');
}

export function KeymapTab({ overrides, onOverridesChange }: KeymapTabProps): React.JSX.Element {
  const { t } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const overridesRef = useRef(overrides);
  const onOverridesChangeRef = useRef(onOverridesChange);
  const saveFailedMessageRef = useRef(t('settings.keymap.saveFailed'));
  const listeningActionIdRef = useRef<string | null>(null);
  const labels = bindingLabels(t);
  const [capture, setCapture] = useState<CaptureState>({ kind: 'idle' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const statusId = useId();

  useEffect(() => {
    overridesRef.current = overrides;
    onOverridesChangeRef.current = onOverridesChange;
    saveFailedMessageRef.current = t('settings.keymap.saveFailed');
  });

  const resolved = resolveKeymap(overrides);
  const conflicts = findConflicts(resolved);
  const conflictBindings = new Set(conflicts.map((entry) => entry.binding));

  const persist = async (next: KeymapOverrides): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await onOverridesChangeRef.current(next);
    } catch {
      setError(saveFailedMessageRef.current);
    } finally {
      setBusy(false);
    }
  };

  // One long-lived capture listener; the target action id lives in a ref so we never miss the
  // key that arrives before React re-subscribes an effect.
  useEffect(() => {
    const finish = (binding: string | null, event: Event): void => {
      const actionId = listeningActionIdRef.current;
      if (actionId === null) return;
      event.preventDefault();
      event.stopPropagation();
      if (binding === null || binding === 'Escape') {
        listeningActionIdRef.current = null;
        setCapture({ kind: 'idle' });
        return;
      }
      const current = overridesRef.current;
      const clashes = conflictingActions(resolveKeymap(current), actionId, binding);
      if (clashes.length > 0) {
        listeningActionIdRef.current = null;
        setCapture({ kind: 'conflict', actionId, binding, conflicts: clashes });
        return;
      }
      listeningActionIdRef.current = null;
      setCapture({ kind: 'idle' });
      void (async () => {
        setBusy(true);
        setError(null);
        try {
          await onOverridesChangeRef.current(
            assignBinding(current, actionId, binding, { takeOver: false }),
          );
        } catch {
          setError(saveFailedMessageRef.current);
        } finally {
          setBusy(false);
        }
      })();
    };

    const onKeyDown = (event: KeyboardEvent): void => {
      if (listeningActionIdRef.current === null || event.repeat) return;
      finish(bindingFromKeyEvent(event), event);
    };
    const onMouseDown = (event: MouseEvent): void => {
      if (listeningActionIdRef.current === null) return;
      finish(bindingFromMouseEvent(event), event);
    };
    const onWheel = (event: WheelEvent): void => {
      if (listeningActionIdRef.current === null) return;
      finish(bindingFromWheelEvent(event), event);
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('mousedown', onMouseDown, true);
    window.addEventListener('wheel', onWheel, { capture: true, passive: false });
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('mousedown', onMouseDown, true);
      window.removeEventListener('wheel', onWheel, true);
    };
  }, []);

  const startCapture = (actionId: string): void => {
    listeningActionIdRef.current = actionId;
    setCapture({ kind: 'listening', actionId });
  };

  const cancelCapture = (): void => {
    listeningActionIdRef.current = null;
    setCapture({ kind: 'idle' });
  };

  const takeOver = (): void => {
    if (capture.kind !== 'conflict') return;
    const { actionId, binding } = capture;
    setCapture({ kind: 'idle' });
    void persist(assignBinding(overridesRef.current, actionId, binding, { takeOver: true }));
  };

  const clearBinding = (actionId: string, binding: string): void => {
    const entry = resolved.find((item) => item.action.id === actionId);
    if (!entry) return;
    void persist(
      setActionBindings(
        overrides,
        actionId,
        entry.bindings.filter((item) => item !== binding),
      ),
    );
  };

  const onExport = async (): Promise<void> => {
    setError(null);
    try {
      const text = await window.ofa.keymap.export();
      const blob = new Blob([text], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'ofa-keymap.json';
      anchor.click();
      URL.revokeObjectURL(url);
    } catch {
      setError(t('settings.keymap.exportFailed'));
    }
  };

  const onImportFile = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    setError(null);
    try {
      const text = await file.text();
      const result = await window.ofa.keymap.import(text);
      if (!result.ok) {
        setError(t(`settings.keymap.importErrors.${result.reason}`));
        return;
      }
      await onOverridesChange(result.overrides);
    } catch {
      setError(t('settings.keymap.importFailed'));
    }
  };

  const byScope = SCOPE_ORDER.map((scope) => ({
    scope,
    rows: resolved.filter((entry) => entry.action.scope === scope),
  })).filter((group) => group.rows.length > 0);

  return (
    <div className="flex flex-col gap-4" data-keymap-capturing={capture.kind === 'listening'}>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          disabled={busy || Object.keys(overrides).length === 0}
          onClick={() => {
            void persist(resetActions(overrides));
          }}
        >
          {t('settings.keymap.resetAll')}
        </Button>
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => {
            void onExport();
          }}
        >
          {t('settings.keymap.export')}
        </Button>
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => {
            fileInputRef.current?.click();
          }}
        >
          {t('settings.keymap.import')}
        </Button>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            void onImportFile(file);
          }}
        />
      </div>

      {conflicts.length > 0 && (
        <p role="status" className="text-xs text-rating-bad">
          {t('settings.keymap.conflictsSummary', { count: conflicts.length })}
        </p>
      )}

      {capture.kind === 'listening' && (
        <p id={statusId} role="status" className="text-sm text-accent">
          {t('settings.keymap.captureHint')}
        </p>
      )}

      {capture.kind === 'conflict' && (
        <div
          role="alertdialog"
          aria-labelledby={statusId}
          className="flex flex-col gap-2 rounded-sm border border-border bg-surface-2 p-3"
        >
          <p id={statusId} className="text-sm text-fg">
            {t('settings.keymap.conflictPrompt', {
              binding: formatBindingLabel(capture.binding, labels),
              actions: capture.conflicts
                .map((action) => actionLabel(t, action.labelKey))
                .join(', '),
            })}
          </p>
          <div className="flex gap-2">
            <Button variant="primary" disabled={busy} onClick={takeOver}>
              {t('settings.keymap.takeOver')}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                cancelCapture();
              }}
            >
              {t('actions.cancel')}
            </Button>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="text-xs text-rating-bad">
          {error}
        </p>
      )}

      <div className="max-h-(--layout-scroll-tall-max-h) overflow-auto rounded-sm border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('settings.keymap.columns.action')}</TableHead>
              <TableHead>{t('settings.keymap.columns.bindings')}</TableHead>
              <TableHead className="w-40">{t('settings.keymap.columns.edit')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {byScope.map((group) => (
              <KeymapScopeRows
                key={group.scope}
                scope={group.scope}
                rows={group.rows}
                labels={labels}
                conflictBindings={conflictBindings}
                capturingId={capture.kind === 'listening' ? capture.actionId : null}
                busy={busy}
                onRebind={startCapture}
                onReset={(actionId) => {
                  void persist(resetActions(overrides, [actionId]));
                }}
                onClearBinding={clearBinding}
              />
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

interface KeymapScopeRowsProps {
  scope: KeymapScope;
  rows: readonly ResolvedAction[];
  labels: BindingLabels;
  conflictBindings: ReadonlySet<string>;
  capturingId: string | null;
  busy: boolean;
  onRebind: (actionId: string) => void;
  onReset: (actionId: string) => void;
  onClearBinding: (actionId: string, binding: string) => void;
}

function KeymapScopeRows({
  scope,
  rows,
  labels,
  conflictBindings,
  capturingId,
  busy,
  onRebind,
  onReset,
  onClearBinding,
}: KeymapScopeRowsProps): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <>
      <TableRow>
        <TableCell colSpan={3} className="bg-surface-2 font-medium text-fg-muted">
          {t(`keymap.scopes.${scope}`)}
        </TableCell>
      </TableRow>
      {rows.map((entry) => (
        <TableRow
          key={entry.action.id}
          data-action-id={entry.action.id}
          data-selected={capturingId === entry.action.id}
        >
          <TableCell>{actionLabel(t, entry.action.labelKey)}</TableCell>
          <TableCell>
            <span className="flex flex-wrap gap-1">
              {entry.bindings.length === 0 ? (
                <span className="text-fg-faint">{t('settings.keymap.unbound')}</span>
              ) : (
                entry.bindings.map((binding) => (
                  <button
                    key={binding}
                    type="button"
                    disabled={busy}
                    title={t('settings.keymap.removeBinding')}
                    className={
                      conflictBindings.has(binding)
                        ? 'rounded-sm ring-1 ring-rating-bad'
                        : undefined
                    }
                    onClick={() => {
                      onClearBinding(entry.action.id, binding);
                    }}
                  >
                    <Kbd>{formatBindingLabel(binding, labels)}</Kbd>
                  </button>
                ))
              )}
            </span>
          </TableCell>
          <TableCell>
            <span className="flex gap-1">
              <Button
                size="md"
                variant="ghost"
                disabled={busy}
                aria-pressed={capturingId === entry.action.id}
                onClick={() => {
                  onRebind(entry.action.id);
                }}
              >
                {t('settings.keymap.rebind')}
              </Button>
              <Button
                size="md"
                variant="ghost"
                disabled={busy || !entry.overridden}
                onClick={() => {
                  onReset(entry.action.id);
                }}
              >
                {t('settings.keymap.reset')}
              </Button>
            </span>
          </TableCell>
        </TableRow>
      ))}
    </>
  );
}
