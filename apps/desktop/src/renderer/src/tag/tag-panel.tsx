// SPDX-License-Identifier: GPL-3.0-only
// TAG-1/2: tag panel from the project's active template; presses create/close tags (TAG-2).
import { pickLocalizedName, type TagTemplate } from '@ofa/core';
import type { TemplateError, TemplateSummary } from '@ofa/ipc';
import { Button, Panel } from '@ofa/ui';
import { FileJson, Pencil } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { activateLibraryTemplate, readActiveTemplate } from './active-template';
import { TagButton } from './tag-button';
import { TEMPLATE_ERROR_KEYS } from './template-errors';
import { TemplateEditorDialog } from './template-editor-dialog';
import { useTaggingSession } from './tagging-context';

const DEFAULT_STARTER_ID = 'starter-spielanalyse';

export function TagPanel(): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const selectId = useId();
  const { openCategoryIds, pressCategory, readOnly, setTemplate, refresh } = useTaggingSession();
  const [tick, setTick] = useState(0);
  const [summaries, setSummaries] = useState<TemplateSummary[]>([]);
  const [active, setActive] = useState<TagTemplate | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TemplateError | null>(null);

  const language = i18n.language;

  useEffect(() => {
    const state = { cancelled: false };
    void Promise.all([window.ofa.template.list(), readActiveTemplate()]).then(([list, current]) => {
      if (state.cancelled) return;
      setSummaries(list);

      if (current) {
        setActive(current);
        setTemplate(current);
        return;
      }

      // First open of a project: activate Spielanalyse so the panel is immediately usable.
      void window.ofa.project.current().then((project) => {
        if (state.cancelled) return;
        if (!project || project.readOnly) {
          setActive(null);
          setTemplate(null);
          return;
        }
        const fallbackId = list.find((item) => item.id === DEFAULT_STARTER_ID)?.id ?? list[0]?.id;
        if (!fallbackId) {
          setActive(null);
          setTemplate(null);
          return;
        }
        void activateLibraryTemplate(fallbackId, { history: false }).then((result) => {
          if (state.cancelled) return;
          const next = result.ok ? result.template : null;
          setActive(next);
          setTemplate(next);
        });
      });
    });
    return () => {
      state.cancelled = true;
    };
  }, [tick, setTemplate]);

  const onSelectTemplate = async (id: string): Promise<void> => {
    setBusy(true);
    setError(null);
    const result = await activateLibraryTemplate(id);
    setBusy(false);
    if (result.ok) {
      setActive(result.template);
      setTemplate(result.template);
    } else {
      setError(result.error);
    }
  };

  return (
    <Panel
      title={t('layout.tagPanel')}
      className="h-full rounded-none border-0 border-l"
      actions={
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t('tag.editTemplate')}
            onClick={() => {
              setEditorOpen(true);
            }}
          >
            <Pencil aria-hidden />
          </Button>
        </div>
      }
    >
      <div className="flex h-full min-h-0 flex-col gap-2 p-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={selectId} className="text-2xs text-fg-muted">
            {t('tag.template')}
          </label>
          <div className="flex gap-1">
            <select
              id={selectId}
              className="h-8 min-w-0 flex-1 rounded-sm border border-border bg-surface-2 px-2 text-sm text-fg"
              value={active?.id ?? ''}
              disabled={busy || summaries.length === 0}
              data-testid="tag-template-select"
              onChange={(event) => {
                const id = event.target.value;
                if (id) void onSelectTemplate(id);
              }}
            >
              {summaries.length === 0 ? (
                <option value="">{t('tag.noTemplates')}</option>
              ) : (
                summaries.map((item) => (
                  <option key={item.id} value={item.id}>
                    {pickLocalizedName(item.name, language)}
                  </option>
                ))
              )}
            </select>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t('tag.import')}
              onClick={() => {
                setEditorOpen(true);
              }}
            >
              <FileJson aria-hidden />
            </Button>
          </div>
        </div>

        {error ? (
          <p className="text-2xs text-rating-bad" role="alert">
            {t(TEMPLATE_ERROR_KEYS[error])}
          </p>
        ) : null}

        {active ? (
          <div
            className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto"
            data-testid="tag-panel-buttons"
            role="list"
            aria-label={t('tag.categories')}
          >
            {active.categories.map((category) => (
              <div key={category.id} role="listitem">
                <TagButton
                  name={pickLocalizedName(category.name, language)}
                  hotkey={category.hotkey}
                  color={category.color}
                  mode={category.mode}
                  open={openCategoryIds.has(category.id)}
                  disabled={readOnly}
                  onPress={() => {
                    void pressCategory(category.id);
                  }}
                />
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-fg-muted">{t('tag.emptyActive')}</p>
        )}
      </div>

      <TemplateEditorDialog
        open={editorOpen}
        initialTemplateId={active?.id ?? null}
        onOpenChange={setEditorOpen}
        onChanged={(nextActive) => {
          setTick((value) => value + 1);
          if (nextActive) {
            setActive(nextActive);
            setTemplate(nextActive);
          }
          void refresh();
        }}
      />
    </Panel>
  );
}
