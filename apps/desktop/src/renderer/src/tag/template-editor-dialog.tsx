// SPDX-License-Identifier: GPL-3.0-only
// TAG-1 template editor: edit categories / labels, import & export JSON.
import {
  DEFAULT_TAG_COLOR,
  freeCategoryHotkey,
  pickLocalizedName,
  TAG_TEMPLATE_DOCUMENT_VERSION,
  type Category,
  type CategoryMode,
  type LabelGroup,
  type TagTemplate,
  findHotkeyOverlaps,
} from '@ofa/core';
import { Button, Dialog, DialogContent, Input } from '@ofa/ui';
import { ulid } from 'ulid';
import { useEffect, useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { activateLibraryTemplate } from './active-template';
import { TEMPLATE_ERROR_KEYS } from './template-errors';

export interface TemplateEditorDialogProps {
  open: boolean;
  initialTemplateId: string | null;
  onOpenChange: (open: boolean) => void;
  onChanged: (active: TagTemplate | null) => void;
}

function emptyCategory(existing: readonly Category[]): Category {
  return {
    id: ulid(),
    name: { de: 'Neue Kategorie', en: 'New category' },
    color: DEFAULT_TAG_COLOR,
    hotkey: freeCategoryHotkey(existing),
    mode: 'fixed',
    leadMs: 3000,
    lagMs: 5000,
    defaultLabels: [],
    askPlayer: true,
    askRating: true,
  };
}

function emptyTemplate(): TagTemplate {
  return {
    id: ulid(),
    version: TAG_TEMPLATE_DOCUMENT_VERSION,
    name: { de: 'Neues Template', en: 'New template' },
    categories: [emptyCategory([])],
    labelGroups: [],
  };
}

function cloneTemplate(template: TagTemplate): TagTemplate {
  return JSON.parse(JSON.stringify(template)) as TagTemplate;
}

export function TemplateEditorDialog({
  open,
  initialTemplateId,
  onOpenChange,
  onChanged,
}: TemplateEditorDialogProps): React.JSX.Element {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <TemplateEditorForm
          key={initialTemplateId ?? 'new'}
          initialTemplateId={initialTemplateId}
          onOpenChange={onOpenChange}
          onChanged={onChanged}
        />
      ) : null}
    </Dialog>
  );
}

function TemplateEditorForm({
  initialTemplateId,
  onOpenChange,
  onChanged,
}: Omit<TemplateEditorDialogProps, 'open'>): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const nameDeId = useId();
  const nameEnId = useId();
  const importId = useId();
  const [draft, setDraft] = useState<TagTemplate | null>(null);
  const [builtin, setBuiltin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [importText, setImportText] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);

  useEffect(() => {
    const state = { cancelled: false };
    const finishEmpty = (): void => {
      if (state.cancelled) return;
      const next = emptyTemplate();
      setDraft(next);
      setSelectedCategoryId(next.categories[0]?.id ?? null);
      setLoading(false);
    };

    if (!initialTemplateId) {
      queueMicrotask(finishEmpty);
      return () => {
        state.cancelled = true;
      };
    }

    void window.ofa.template.get(initialTemplateId).then((template) => {
      if (state.cancelled) return;
      if (!template) {
        finishEmpty();
        return;
      }
      setDraft(cloneTemplate(template));
      setSelectedCategoryId(template.categories[0]?.id ?? null);
      void window.ofa.template.list().then((list) => {
        if (state.cancelled) return;
        setBuiltin(list.find((item) => item.id === template.id)?.builtin === true);
        setLoading(false);
      });
    });
    return () => {
      state.cancelled = true;
    };
  }, [initialTemplateId]);

  const selected = draft?.categories.find((category) => category.id === selectedCategoryId) ?? null;
  const overlapText = useMemo(() => {
    if (!draft) return '';
    const labels = new Map(draft.labelGroups.flatMap((g) => g.labels).map((l) => [l.id, l]));
    return findHotkeyOverlaps(draft)
      .map((o) => {
        const category = draft.categories.find((c) => c.id === o.categoryId);
        const label = labels.get(o.labelId);
        return `${o.key}: ${category ? pickLocalizedName(category.name, i18n.language) : ''} / ${
          label ? pickLocalizedName(label.name, i18n.language) : ''
        }`;
      })
      .join(', ');
  }, [draft, i18n.language]);

  const updateCategory = (patch: Partial<Category>): void => {
    if (!draft || !selected) return;
    setDraft({
      ...draft,
      categories: draft.categories.map((category) =>
        category.id === selected.id ? { ...category, ...patch } : category,
      ),
    });
  };

  const save = async (): Promise<void> => {
    if (!draft) return;
    setBusy(true);
    setError(null);
    const list = await window.ofa.template.list();
    const exists = list.some((item) => item.id === draft.id);
    const result = exists
      ? await window.ofa.template.update(draft)
      : await window.ofa.template.create(draft);
    if (!result.ok) {
      setError(t(TEMPLATE_ERROR_KEYS[result.error]));
      setBusy(false);
      return;
    }
    const activated = await activateLibraryTemplate(result.template.id);
    setBusy(false);
    if (!activated.ok) {
      setError(t(TEMPLATE_ERROR_KEYS[activated.error]));
      onChanged(null);
      return;
    }
    onChanged(activated.template);
    onOpenChange(false);
  };

  const duplicateAsNew = (): void => {
    if (!draft) return;
    const copy: TagTemplate = {
      ...cloneTemplate(draft),
      id: ulid(),
      name: {
        de: `${draft.name.de} (Kopie)`,
        en: `${draft.name.en} (copy)`,
      },
    };
    setDraft(copy);
    setBuiltin(false);
    setSelectedCategoryId(copy.categories[0]?.id ?? null);
  };

  const doImport = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    const result = await window.ofa.template.import(importText);
    setBusy(false);
    if (!result.ok) {
      setError(t(TEMPLATE_ERROR_KEYS[result.error]));
      return;
    }
    setDraft(cloneTemplate(result.template));
    setBuiltin(false);
    setSelectedCategoryId(result.template.categories[0]?.id ?? null);
    setImportText('');
  };

  const doExport = async (): Promise<void> => {
    if (!draft) return;
    const exported = await window.ofa.template.export(draft.id);
    const json = exported.ok ? exported.json : `${JSON.stringify(draft, null, 2)}\n`;
    await navigator.clipboard.writeText(json);
  };

  return (
    <DialogContent
      title={t('tag.editor.title')}
      description={t('tag.editor.description')}
      closeLabel={t('actions.close')}
      size="lg"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={!draft || busy}
              onClick={duplicateAsNew}
            >
              {t('tag.editor.duplicate')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={!draft || busy}
              onClick={() => {
                void doExport();
              }}
            >
              {t('actions.export')}
            </Button>
          </div>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                onOpenChange(false);
              }}
            >
              {t('actions.cancel')}
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={!draft || busy || loading}
              onClick={() => {
                void save();
              }}
            >
              {t('actions.save')}
            </Button>
          </div>
        </div>
      }
    >
      {loading || !draft ? (
        <p className="text-sm text-fg-muted">{t('tag.editor.loading')}</p>
      ) : (
        <div className="flex flex-col gap-4 p-1">
          {error ? (
            <p className="text-sm text-rating-bad" role="alert">
              {error}
            </p>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <label htmlFor={nameDeId} className="text-2xs text-fg-muted">
                {t('tag.editor.nameDe')}
              </label>
              <Input
                id={nameDeId}
                value={draft.name.de}
                onChange={(event) => {
                  setDraft({ ...draft, name: { ...draft.name, de: event.target.value } });
                }}
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={nameEnId} className="text-2xs text-fg-muted">
                {t('tag.editor.nameEn')}
              </label>
              <Input
                id={nameEnId}
                value={draft.name.en}
                onChange={(event) => {
                  setDraft({ ...draft, name: { ...draft.name, en: event.target.value } });
                }}
              />
            </div>
          </div>

          {builtin ? <p className="text-2xs text-fg-muted">{t('tag.editor.builtinHint')}</p> : null}

          <div className="grid min-h-(--layout-editor-min-h) gap-3 md:grid-cols-(--layout-editor-cols)">
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-1">
                <span className="text-2xs text-fg-muted">{t('tag.categories')}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t('tag.editor.addCategory')}
                  onClick={() => {
                    const category = emptyCategory(draft.categories);
                    setDraft({ ...draft, categories: [...draft.categories, category] });
                    setSelectedCategoryId(category.id);
                  }}
                >
                  +
                </Button>
              </div>
              <ul className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto rounded-sm border border-border bg-surface-2 p-1">
                {draft.categories.map((category) => (
                  <li key={category.id}>
                    <button
                      type="button"
                      className={`flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm ${
                        category.id === selectedCategoryId
                          ? 'bg-surface-3 text-fg'
                          : 'text-fg-muted hover:bg-surface-3 hover:text-fg'
                      }`}
                      style={{ borderLeft: `3px solid ${category.color}` }}
                      onClick={() => {
                        setSelectedCategoryId(category.id);
                      }}
                    >
                      <span className="min-w-0 flex-1 truncate">
                        {pickLocalizedName(category.name, i18n.language)}
                      </span>
                      <span className="font-mono text-2xs text-fg-muted">
                        {category.hotkey ?? '–'}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            {selected ? (
              <CategoryFields
                category={selected}
                onChange={updateCategory}
                onRemove={() => {
                  if (draft.categories.length <= 1) return;
                  const next = draft.categories.filter((category) => category.id !== selected.id);
                  setDraft({ ...draft, categories: next });
                  setSelectedCategoryId(next[0]?.id ?? null);
                }}
                canRemove={draft.categories.length > 1}
              />
            ) : (
              <p className="text-sm text-fg-muted">{t('tag.editor.pickCategory')}</p>
            )}
          </div>

          {overlapText ? (
            <p role="status" className="text-2xs text-milestone">
              {t('tag.editor.hotkeyOverlap', { list: overlapText })}
            </p>
          ) : null}

          <LabelGroupsSummary groups={draft.labelGroups} />

          <div className="flex flex-col gap-1 border-t border-border pt-3">
            <label htmlFor={importId} className="text-2xs text-fg-muted">
              {t('tag.import')}
            </label>
            <textarea
              id={importId}
              className="min-h-20 w-full rounded-sm border border-border bg-surface-2 p-2 font-mono text-2xs text-fg"
              value={importText}
              placeholder={t('tag.editor.importPlaceholder')}
              onChange={(event) => {
                setImportText(event.target.value);
              }}
            />
            <Button
              type="button"
              variant="secondary"
              disabled={busy || importText.trim().length < 2}
              onClick={() => {
                void doImport();
              }}
            >
              {t('tag.editor.applyImport')}
            </Button>
          </div>
        </div>
      )}
    </DialogContent>
  );
}

function CategoryFields({
  category,
  onChange,
  onRemove,
  canRemove,
}: {
  category: Category;
  onChange: (patch: Partial<Category>) => void;
  onRemove: () => void;
  canRemove: boolean;
}): React.JSX.Element {
  const { t } = useTranslation();
  const nameDeId = useId();
  const nameEnId = useId();
  const hotkeyId = useId();
  const colorId = useId();
  const modeId = useId();
  const leadId = useId();
  const lagId = useId();

  return (
    <div className="flex flex-col gap-2 rounded-sm border border-border bg-surface-2 p-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label={t('tag.editor.nameDe')} htmlFor={nameDeId}>
          <Input
            id={nameDeId}
            value={category.name.de}
            onChange={(event) => {
              onChange({ name: { ...category.name, de: event.target.value } });
            }}
          />
        </Field>
        <Field label={t('tag.editor.nameEn')} htmlFor={nameEnId}>
          <Input
            id={nameEnId}
            value={category.name.en}
            onChange={(event) => {
              onChange({ name: { ...category.name, en: event.target.value } });
            }}
          />
        </Field>
        <Field label={t('tag.editor.hotkey')} htmlFor={hotkeyId}>
          <Input
            id={hotkeyId}
            maxLength={1}
            className="font-mono uppercase"
            value={category.hotkey ?? ''}
            onChange={(event) => {
              const value = event.target.value.trim().toUpperCase();
              onChange({ hotkey: value === '' ? null : value });
            }}
          />
        </Field>
        <Field label={t('tag.editor.color')} htmlFor={colorId}>
          <Input
            id={colorId}
            type="color"
            className="h-8 w-full cursor-pointer p-1"
            value={category.color}
            onChange={(event) => {
              onChange({ color: event.target.value.toUpperCase() });
            }}
          />
        </Field>
        <Field label={t('tag.editor.mode')} htmlFor={modeId}>
          <select
            id={modeId}
            className="h-8 w-full rounded-sm border border-border bg-surface-1 px-2 text-sm"
            value={category.mode}
            onChange={(event) => {
              const mode = event.target.value as CategoryMode;
              onChange(
                mode === 'startstop'
                  ? { mode, leadMs: 0, lagMs: 0 }
                  : { mode, leadMs: 3000, lagMs: 5000 },
              );
            }}
          >
            <option value="fixed">{t('tag.editor.modeFixed')}</option>
            <option value="startstop">{t('tag.editor.modeStartStop')}</option>
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={t('tag.editor.leadMs')} htmlFor={leadId}>
            <Input
              id={leadId}
              type="number"
              min={0}
              step={100}
              disabled={category.mode === 'startstop'}
              value={category.leadMs}
              onChange={(event) => {
                onChange({ leadMs: Number(event.target.value) || 0 });
              }}
            />
          </Field>
          <Field label={t('tag.editor.lagMs')} htmlFor={lagId}>
            <Input
              id={lagId}
              type="number"
              min={0}
              step={100}
              disabled={category.mode === 'startstop'}
              value={category.lagMs}
              onChange={(event) => {
                onChange({ lagMs: Number(event.target.value) || 0 });
              }}
            />
          </Field>
        </div>
      </div>
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="inline-flex items-center gap-2">
          <input
            type="checkbox"
            checked={category.askPlayer}
            onChange={(event) => {
              onChange({ askPlayer: event.target.checked });
            }}
          />
          {t('tag.editor.askPlayer')}
        </label>
        <label className="inline-flex items-center gap-2">
          <input
            type="checkbox"
            checked={category.askRating}
            onChange={(event) => {
              onChange({ askRating: event.target.checked });
            }}
          />
          {t('tag.editor.askRating')}
        </label>
      </div>
      <div>
        <Button type="button" variant="ghost" disabled={!canRemove} onClick={onRemove}>
          {t('tag.editor.removeCategory')}
        </Button>
      </div>
    </div>
  );
}

function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={htmlFor} className="text-2xs text-fg-muted">
        {label}
      </label>
      {children}
    </div>
  );
}

function LabelGroupsSummary({ groups }: { groups: LabelGroup[] }): React.JSX.Element {
  const { t, i18n } = useTranslation();
  if (groups.length === 0) {
    return <p className="text-2xs text-fg-muted">{t('tag.editor.noLabelGroups')}</p>;
  }
  return (
    <div className="flex flex-col gap-1">
      <span className="text-2xs text-fg-muted">{t('tag.editor.labelGroups')}</span>
      <ul className="flex flex-col gap-1 text-sm">
        {groups.map((group) => (
          <li key={group.id} className="rounded-sm border border-border bg-surface-2 px-2 py-1.5">
            <span className="font-medium">{pickLocalizedName(group.name, i18n.language)}</span>
            <span className="text-fg-muted">
              {' — '}
              {group.labels.map((label) => pickLocalizedName(label.name, i18n.language)).join(', ')}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
