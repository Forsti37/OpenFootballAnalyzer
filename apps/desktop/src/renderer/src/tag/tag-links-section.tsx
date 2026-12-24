// SPDX-License-Identifier: GPL-3.0-only
// TAG-6 links in the inspector: outgoing ("führt zu", "gehört zu") and incoming ("kommt von",
// "enthält") with remove; add a link to a tag within ±2 minutes (Ctrl+L covers the fast case).
import {
  formatRulerTime,
  pickLocalizedName,
  TAG_LINK_KINDS,
  type TagLinkKind,
  type TagTemplate,
} from '@ofa/core';
import type { TagDto } from '@ofa/ipc';
import { Button } from '@ofa/ui';
import { Link2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useTaggingSession } from './tagging-context';

const NEARBY_MS = 120_000;

const OUTGOING_LABEL = {
  leads_to: 'tag.links.leads_to',
  part_of: 'tag.links.part_of',
} as const satisfies Record<TagLinkKind, string>;
const INCOMING_LABEL = {
  leads_to: 'tag.links.leadsFrom',
  part_of: 'tag.links.contains',
} as const satisfies Record<TagLinkKind, string>;

function describe(tag: TagDto | undefined, template: TagTemplate, language: string): string {
  if (!tag) return '?';
  const category = template.categories.find((item) => item.id === tag.categoryId);
  const name = category ? pickLocalizedName(category.name, language) : tag.categoryId;
  return `${formatRulerTime(tag.startMs, 1000)} ${name}`;
}

export function TagLinksSection({
  tag,
  template,
}: {
  tag: TagDto;
  template: TagTemplate;
}): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const { tags, links, readOnly, createLink, deleteLink, selectTag } = useTaggingSession();
  const [targetId, setTargetId] = useState('');
  const [kind, setKind] = useState<TagLinkKind>('leads_to');

  const byId = useMemo(() => new Map(tags.map((item) => [item.id, item])), [tags]);
  const own = links.filter((link) => link.fromTagId === tag.id || link.toTagId === tag.id);
  const candidates = tags
    .filter((item) => item.id !== tag.id && Math.abs(item.startMs - tag.startMs) <= NEARBY_MS)
    .sort((a, b) => a.startMs - b.startMs);

  return (
    <div className="flex flex-col gap-1" data-testid="tag-links">
      <span className="text-2xs text-fg-muted">{t('tag.links.title')}</span>
      {own.length === 0 ? (
        <p className="text-2xs text-fg-faint">{t('tag.links.none')}</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {own.map((link) => {
            const outgoing = link.fromTagId === tag.id;
            const other = byId.get(outgoing ? link.toTagId : link.fromTagId);
            return (
              <li key={link.id} className="flex items-center gap-1" data-testid="tag-link-row">
                <span className="w-20 shrink-0 text-2xs text-fg-muted">
                  {t(outgoing ? OUTGOING_LABEL[link.kind] : INCOMING_LABEL[link.kind])}
                </span>
                <button
                  type="button"
                  className="h-8 min-w-0 flex-1 truncate rounded-sm px-1 text-left font-mono text-xs text-fg hover:bg-surface-3 focus-visible:outline-2 focus-visible:outline-accent"
                  disabled={!other}
                  onClick={() => {
                    if (other) selectTag(other.id);
                  }}
                >
                  {describe(other, template, i18n.language)}
                </button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t('tag.links.remove')}
                  disabled={readOnly}
                  onClick={() => void deleteLink(link.id)}
                >
                  <X />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {!readOnly && candidates.length > 0 ? (
        <form
          className="flex items-center gap-1"
          onSubmit={(event) => {
            event.preventDefault();
            if (!targetId) return;
            void createLink(tag.id, targetId, kind).then(() => {
              setTargetId('');
            });
          }}
        >
          <select
            className="h-8 w-24 shrink-0 rounded-sm border border-border bg-surface-2 px-1 text-xs text-fg"
            aria-label={t('tag.links.kind')}
            value={kind}
            onChange={(event) => {
              setKind(event.target.value as TagLinkKind);
            }}
          >
            {TAG_LINK_KINDS.map((item) => (
              <option key={item} value={item}>
                {t(OUTGOING_LABEL[item])}
              </option>
            ))}
          </select>
          <select
            className="h-8 min-w-0 flex-1 rounded-sm border border-border bg-surface-2 px-1 font-mono text-xs text-fg"
            aria-label={t('tag.links.add')}
            value={targetId}
            onChange={(event) => {
              setTargetId(event.target.value);
            }}
            data-testid="tag-link-target"
          >
            <option value="">{t('tag.links.add')}</option>
            {candidates.map((item) => (
              <option key={item.id} value={item.id}>
                {describe(item, template, i18n.language)}
              </option>
            ))}
          </select>
          <Button
            type="submit"
            variant="ghost"
            size="icon"
            aria-label={t('tag.links.addButton')}
            disabled={!targetId}
          >
            <Link2 />
          </Button>
        </form>
      ) : null}
    </div>
  );
}
