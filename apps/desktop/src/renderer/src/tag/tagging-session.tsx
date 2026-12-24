// SPDX-License-Identifier: GPL-3.0-only
// TAG-2/3/4 session: create/close tags, quick-assign, ratings, toast — all via TagService/HistoryService.
import {
  EMPTY_TAG_FILTER,
  isFilterEmpty,
  matchesFilter,
  type TagFilter,
  appendPlayerId,
  applyLabel,
  digitKeyAssignsPlayer,
  findCategoryByHotkey,
  findLabelByHotkey,
  fixedTagBounds,
  isDigitHotkey,
  lastTagByCreatedAt,
  parsePlayerNumberBuffer,
  pickLocalizedName,
  previousTagForLink,
  type TagLinkKind,
  ratingFromAction,
  resolvePlayerId,
  startStopOpenBounds,
  type Category,
  type KeymapOverrides,
  type TagTemplate,
} from '@ofa/core';
import type { PlayerSnapshot, TagDto, TagLinkDto, TagRatingDto } from '@ofa/ipc';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { isDialogOpen, isEditableHotkeyTarget, isOwnKeyOfPanel } from '../hotkeys/hotkey-target';
import { useHotkeys } from '../hotkeys/use-hotkeys';
import { usePlayerController } from '../player/use-player-controller';
import { readActiveTemplate } from './active-template';
import { useMatch } from '../match/match-context';
import { buildFilterContext } from './filter-context';
import {
  TaggingContext,
  type AssignWindow,
  type TagToast,
  type TaggingSessionValue,
} from './tagging-context';
import { tagClampDurationMs } from './tag-clamp-duration';

export interface TaggingProviderProps {
  keymap: KeymapOverrides;
  quickAssignMs: number;
  children: ReactNode;
}

export function TaggingProvider({
  keymap,
  quickAssignMs,
  children,
}: TaggingProviderProps): React.JSX.Element {
  const { i18n } = useTranslation();
  const { currentMs, active, displayDurationMs, liveDvr } = usePlayerController();
  const tagDurationMs = tagClampDurationMs(liveDvr.active, displayDurationMs, active?.durationMs);
  const [template, setTemplate] = useState<TagTemplate | null>(null);
  const [tags, setTags] = useState<TagDto[]>([]);
  const [links, setLinks] = useState<TagLinkDto[]>([]);
  const [squad, setSquad] = useState<PlayerSnapshot[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [assign, setAssign] = useState<AssignWindow | null>(null);
  const [digitBuffer, setDigitBuffer] = useState('');
  const [toast, setToast] = useState<TagToast | null>(null);
  const [readOnly, setReadOnly] = useState(false);
  const toastSeq = useRef(0);
  const digitBufferRef = useRef('');
  const assignRef = useRef<AssignWindow | null>(null);
  const tagsRef = useRef(tags);
  const templateRef = useRef(template);
  const squadRef = useRef(squad);
  const currentMsRef = useRef(currentMs);
  // Live recordings keep video_sources.durationMs at 0; clamp tags to the growing DVR length.
  const durationRef = useRef(tagDurationMs && tagDurationMs > 0 ? tagDurationMs : undefined);
  const quickAssignRef = useRef(quickAssignMs);

  useEffect(() => {
    digitBufferRef.current = digitBuffer;
  }, [digitBuffer]);
  useEffect(() => {
    assignRef.current = assign;
  }, [assign]);
  useEffect(() => {
    tagsRef.current = tags;
  }, [tags]);
  useEffect(() => {
    templateRef.current = template;
  }, [template]);
  useEffect(() => {
    squadRef.current = squad;
  }, [squad]);
  useEffect(() => {
    currentMsRef.current = currentMs;
  }, [currentMs]);
  useEffect(() => {
    durationRef.current = tagDurationMs && tagDurationMs > 0 ? tagDurationMs : undefined;
  }, [tagDurationMs]);
  useEffect(() => {
    quickAssignRef.current = quickAssignMs;
  }, [quickAssignMs]);

  const applySnapshot = useCallback(
    (
      list: TagDto[],
      linkList: TagLinkDto[],
      ownSquad: PlayerSnapshot[],
      projectReadOnly: boolean,
      activeTemplate: TagTemplate | null,
    ) => {
      setTags(list);
      setLinks(linkList);
      setSquad(ownSquad);
      setReadOnly(projectReadOnly);
      setTemplate(activeTemplate);
    },
    [],
  );

  const refresh = useCallback(async (): Promise<void> => {
    const [list, linkList, project, ownSquad, activeTemplate] = await Promise.all([
      window.ofa.tags.list(),
      window.ofa.tags.links.list(),
      window.ofa.project.current(),
      window.ofa.project.ownSquad(),
      readActiveTemplate(),
    ]);
    applySnapshot(list, linkList, ownSquad, project?.readOnly === true, activeTemplate);
  }, [applySnapshot]);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      window.ofa.tags.list(),
      window.ofa.tags.links.list(),
      window.ofa.project.current(),
      window.ofa.project.ownSquad(),
      readActiveTemplate(),
    ]).then(([list, linkList, project, ownSquad, activeTemplate]) => {
      if (cancelled) return;
      applySnapshot(list, linkList, ownSquad, project?.readOnly === true, activeTemplate);
    });
    const off = window.ofa.edit.onHistoryChange(() => {
      void refresh();
    });
    return () => {
      cancelled = true;
      off();
    };
  }, [applySnapshot, refresh]);

  const showToast = useCallback(
    (tag: TagDto, category: Category | undefined): void => {
      const name = category ? pickLocalizedName(category.name, i18n.language) : tag.categoryId;
      const numbers = tag.playerIds
        .map((id) => squadRef.current.find((player) => player.id === id)?.number)
        .filter((n): n is number => typeof n === 'number')
        .map((n) => `#${String(n)}`)
        .join(' ');
      const rating =
        tag.rating === 'good'
          ? '▲'
          : tag.rating === 'neutral'
            ? '●'
            : tag.rating === 'bad'
              ? '▼'
              : '';
      const parts = [name, numbers, rating].filter((part) => part !== '');
      toastSeq.current += 1;
      setToast({ id: toastSeq.current, text: parts.join(' · ') });
    },
    [i18n.language],
  );

  const notify = useCallback((text: string, options?: { undo?: boolean }): void => {
    toastSeq.current += 1;
    setToast({ id: toastSeq.current, text, ...options });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => {
      setToast((current) => (current?.id === toast.id ? null : current));
    }, 1200);
    return () => {
      window.clearTimeout(timer);
    };
  }, [toast]);

  const updateTag = useCallback(
    async (
      patch: Partial<
        Pick<TagDto, 'playerIds' | 'labelIds' | 'rating' | 'note' | 'startMs' | 'endMs' | 'open'>
      > & { id: string },
    ): Promise<TagDto | null> => {
      const result = await window.ofa.tags.update(patch);
      if (!result.ok) return null;
      setTags((current) => current.map((tag) => (tag.id === result.tag.id ? result.tag : tag)));
      return result.tag;
    },
    [],
  );

  const openAssign = useCallback(
    (tag: TagDto, category: Category, options?: { untilClose?: boolean }): void => {
      setDigitBuffer('');
      digitBufferRef.current = '';
      // Open start/stop tags keep the assign UI until the tag closes; then 2.5 s applies.
      const expiresAt = options?.untilClose
        ? Date.now() + 24 * 60 * 60 * 1000
        : Date.now() + quickAssignRef.current;
      const next: AssignWindow = { tagId: tag.id, category, expiresAt };
      assignRef.current = next;
      setAssign(next);
      setSelectedId(tag.id);
    },
    [],
  );

  const commitDigitBuffer = useCallback(async (): Promise<void> => {
    const buffer = digitBufferRef.current;
    const windowState = assignRef.current;
    if (!windowState || buffer === '') {
      setDigitBuffer('');
      digitBufferRef.current = '';
      return;
    }
    const number = parsePlayerNumberBuffer(buffer);
    setDigitBuffer('');
    digitBufferRef.current = '';
    if (number === null) return;
    const playerId = resolvePlayerId(squadRef.current, number);
    if (!playerId) return;
    const tag = tagsRef.current.find((item) => item.id === windowState.tagId);
    if (!tag) return;
    await updateTag({ id: tag.id, playerIds: appendPlayerId(tag.playerIds, playerId) });
  }, [updateTag]);

  const closeAssign = useCallback(
    async (commitDigits: boolean): Promise<void> => {
      if (commitDigits) await commitDigitBuffer();
      else {
        setDigitBuffer('');
        digitBufferRef.current = '';
      }
      assignRef.current = null;
      setAssign(null);
    },
    [commitDigitBuffer],
  );

  // Expire the assign window without pausing video.
  useEffect(() => {
    if (!assign) return;
    const remaining = Math.max(0, assign.expiresAt - Date.now());
    const timer = window.setTimeout(() => {
      void closeAssign(true);
    }, remaining);
    return () => {
      window.clearTimeout(timer);
    };
  }, [assign, closeAssign]);

  const pressCategory = useCallback(
    /** `atMs`: playhead captured at keydown, so awaits before this call don't shift the tag. */
    async (categoryId: string, atMs: number = currentMsRef.current): Promise<void> => {
      const currentTemplate = templateRef.current;
      const category = currentTemplate?.categories.find((item) => item.id === categoryId);
      if (!category || readOnly) return;

      if (category.mode === 'startstop') {
        const openTag = tagsRef.current.find((tag) => tag.categoryId === category.id && tag.open);
        if (openTag) {
          const closed = await updateTag({
            id: openTag.id,
            endMs: atMs,
            open: false,
          });
          if (closed) {
            showToast(closed, category);
            openAssign(closed, category);
          }
          return;
        }
        const bounds = startStopOpenBounds(atMs);
        const created = await window.ofa.tags.create({
          categoryId: category.id,
          startMs: bounds.startMs,
          endMs: bounds.endMs,
          labelIds: [...category.defaultLabels],
          open: true,
        });
        if (!created.ok) return;
        setTags((current) => [...current, created.tag]);
        setSelectedId(created.tag.id);
        showToast(created.tag, category);
        openAssign(created.tag, category, { untilClose: true });
        return;
      }

      const bounds = fixedTagBounds(atMs, category.leadMs, category.lagMs, durationRef.current);
      const created = await window.ofa.tags.create({
        categoryId: category.id,
        startMs: bounds.startMs,
        endMs: bounds.endMs,
        labelIds: [...category.defaultLabels],
        open: false,
      });
      if (!created.ok) return;
      setTags((current) => [...current, created.tag]);
      showToast(created.tag, category);
      openAssign(created.tag, category);
    },
    [openAssign, readOnly, showToast, updateTag],
  );

  const closeOpenTag = useCallback(async (): Promise<void> => {
    const openTags = tagsRef.current.filter((tag) => tag.open);
    if (openTags.length === 0) return;
    const target = lastTagByCreatedAt(openTags);
    if (!target) return;
    const category = templateRef.current?.categories.find((item) => item.id === target.categoryId);
    const closed = await updateTag({
      id: target.id,
      endMs: currentMsRef.current,
      open: false,
    });
    if (!closed || !category) return;
    showToast(closed, category);
    openAssign(closed, category);
  }, [openAssign, showToast, updateTag]);

  const deleteLastTag = useCallback(async (): Promise<void> => {
    const last = lastTagByCreatedAt(tagsRef.current);
    if (!last || readOnly) return;
    const result = await window.ofa.tags.delete(last.id);
    if (!result.ok) return;
    setTags((current) => current.filter((tag) => tag.id !== last.id));
    // Main deleted its links in the same transaction; mirror that before the history refresh.
    setLinks((current) =>
      current.filter((link) => link.fromTagId !== last.id && link.toTagId !== last.id),
    );
    if (selectedId === last.id) setSelectedId(null);
    if (assignRef.current?.tagId === last.id) {
      assignRef.current = null;
      setAssign(null);
    }
  }, [readOnly, selectedId]);

  const createLink = useCallback(
    async (fromTagId: string, toTagId: string, kind: TagLinkKind): Promise<boolean> => {
      const result = await window.ofa.tags.links.create({ fromTagId, toTagId, kind });
      if (!result.ok) return false;
      setLinks((current) => [...current, result.link]);
      return true;
    },
    [],
  );

  const deleteLink = useCallback(async (id: string): Promise<void> => {
    const result = await window.ofa.tags.links.delete(id);
    if (result.ok) setLinks((current) => current.filter((link) => link.id !== id));
  }, []);

  // Ctrl+L: "this led to that" — previous tag (by creation) → selected or last tag.
  const linkPrevious = useCallback(async (): Promise<void> => {
    if (readOnly) return;
    const list = tagsRef.current;
    const current =
      (selectedId ? list.find((tag) => tag.id === selectedId) : undefined) ??
      lastTagByCreatedAt(list);
    if (!current) return;
    const previous = previousTagForLink(list, current);
    if (!previous) {
      toastSeq.current += 1;
      setToast({ id: toastSeq.current, text: i18n.t('tag.links.noPrevious') });
      return;
    }
    const ok = await createLink(previous.id, current.id, 'leads_to');
    const name = (tag: TagDto): string => {
      const category = templateRef.current?.categories.find((c) => c.id === tag.categoryId);
      return category ? pickLocalizedName(category.name, i18n.language) : tag.categoryId;
    };
    toastSeq.current += 1;
    setToast({
      id: toastSeq.current,
      text: ok
        ? `${name(previous)} → ${name(current)}`
        : i18n.t('tag.links.alreadyLinked', { from: name(previous), to: name(current) }),
    });
  }, [createLink, i18n, readOnly, selectedId]);

  const applyRating = useCallback(
    async (rating: TagRatingDto): Promise<void> => {
      const targetId =
        assignRef.current?.tagId ?? selectedId ?? lastTagByCreatedAt(tagsRef.current)?.id;
      if (!targetId) return;
      const updated = await updateTag({ id: targetId, rating });
      if (!updated) return;
      const category = templateRef.current?.categories.find(
        (item) => item.id === updated.categoryId,
      );
      showToast(updated, category);
    },
    [selectedId, showToast, updateTag],
  );

  const applyLabelHotkey = useCallback(
    async (hotkey: string): Promise<void> => {
      const windowState = assignRef.current;
      const currentTemplate = templateRef.current;
      if (!windowState || !currentTemplate) return;
      const label = findLabelByHotkey(currentTemplate, hotkey);
      if (!label) return;
      if (isDigitHotkey(hotkey) && digitKeyAssignsPlayer(windowState.category)) return;
      const tag = tagsRef.current.find((item) => item.id === windowState.tagId);
      if (!tag) return;
      await updateTag({
        id: tag.id,
        labelIds: applyLabel(currentTemplate, tag.labelIds, label.id),
      });
    },
    [updateTag],
  );

  const onDigit = useCallback(
    async (digit: string): Promise<void> => {
      const windowState = assignRef.current;
      if (!windowState) return;
      if (!digitKeyAssignsPlayer(windowState.category)) {
        await applyLabelHotkey(digit);
        return;
      }
      const next = `${digitBufferRef.current}${digit}`.slice(-2);
      digitBufferRef.current = next;
      setDigitBuffer(next);
      if (next.length === 2) {
        await commitDigitBuffer();
      }
    },
    [applyLabelHotkey, commitDigitBuffer],
  );

  // Category letters + assign-window input (capture so Space wins over play/pause).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented) return;
      if (isDialogOpen(document) || isEditableHotkeyTarget(event.target as Element | null)) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isOwnKeyOfPanel(document, event.key)) return;

      const assignWindow = assignRef.current;
      if (assignWindow) {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          void closeAssign(true);
          return;
        }
        // Space confirms a typed player number; with nothing typed it stays play/pause, so an
        // open start/stop tag never blocks the transport.
        if ((event.key === ' ' || event.code === 'Space') && digitBufferRef.current !== '') {
          event.preventDefault();
          event.stopPropagation();
          void commitDigitBuffer();
          return;
        }
        if (/^[0-9]$/.test(event.key)) {
          event.preventDefault();
          event.stopPropagation();
          void onDigit(event.key);
          return;
        }
        if (/^[a-zA-Z]$/.test(event.key) && !event.repeat) {
          const label = templateRef.current
            ? findLabelByHotkey(templateRef.current, event.key)
            : undefined;
          if (label) {
            event.preventDefault();
            event.stopPropagation();
            void applyLabelHotkey(event.key);
            return;
          }
        }
        // Anything else (another category letter, transport keys) falls through: the assign
        // window must never swallow the next tag during a fast live sequence.
      }

      if (event.repeat) return;
      if (!/^[a-zA-Z]$/.test(event.key)) return;
      const category = templateRef.current
        ? findCategoryByHotkey(templateRef.current, event.key)
        : undefined;
      if (!category) return;
      event.preventDefault();
      event.stopPropagation();
      const pressedAtMs = currentMsRef.current;
      void (async () => {
        // Keep a half-typed player number for the previous tag before the next one takes over.
        if (assignRef.current && digitBufferRef.current !== '') await commitDigitBuffer();
        await pressCategory(category.id, pressedAtMs);
      })();
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [applyLabelHotkey, closeAssign, commitDigitBuffer, onDigit, pressCategory]);

  useHotkeys({
    overrides: keymap,
    activeScopes: ['tagging'],
    handlers: {
      'tagging.rateGood': () => {
        void applyRating(ratingFromAction('tagging.rateGood'));
      },
      'tagging.rateNeutral': () => {
        void applyRating(ratingFromAction('tagging.rateNeutral'));
      },
      'tagging.rateBad': () => {
        void applyRating(ratingFromAction('tagging.rateBad'));
      },
      'tagging.closeOpenTag': () => {
        void closeOpenTag();
      },
      'tagging.deleteLastTag': () => {
        void deleteLastTag();
      },
      'tagging.linkPrevious': () => {
        void linkPrevious();
      },
    },
  });

  const selected = useMemo(
    () => tags.find((tag) => tag.id === selectedId) ?? null,
    [tags, selectedId],
  );

  const openCategoryIds = useMemo(() => {
    const ids = new Set<string>();
    for (const tag of tags) {
      if (tag.open) ids.add(tag.categoryId);
    }
    return ids;
  }, [tags]);

  const { clock } = useMatch();
  const [filter, setFilter] = useState<TagFilter>(EMPTY_TAG_FILTER);
  const matchingIds = useMemo(() => {
    if (isFilterEmpty(filter)) return null;
    const context = buildFilterContext(template, squad, tags, links, clock);
    return new Set(tags.filter((tag) => matchesFilter(tag, filter, context)).map((tag) => tag.id));
  }, [clock, filter, links, squad, tags, template]);

  // Memoised: the provider re-renders on every clock tick (it reads the player), but list,
  // filter bar and timeline must only re-render when tagging state actually changes.
  const value = useMemo<TaggingSessionValue>(
    () => ({
      template,
      tags,
      squad,
      selectedId,
      selected,
      openCategoryIds,
      assign,
      digitBuffer,
      toast,
      notify,
      readOnly,
      quickAssignMs,
      filter,
      setFilter,
      matchingIds,
      links,
      createLink,
      deleteLink,
      selectTag: setSelectedId,
      pressCategory,
      refresh,
      setTemplate,
      updateTag,
    }),
    [
      assign,
      createLink,
      deleteLink,
      links,
      digitBuffer,
      filter,
      matchingIds,
      openCategoryIds,
      pressCategory,
      quickAssignMs,
      readOnly,
      refresh,
      selected,
      selectedId,
      setFilter,
      setSelectedId,
      setTemplate,
      squad,
      tags,
      template,
      toast,
      notify,
      updateTag,
    ],
  );

  return <TaggingContext.Provider value={value}>{children}</TaggingContext.Provider>;
}
