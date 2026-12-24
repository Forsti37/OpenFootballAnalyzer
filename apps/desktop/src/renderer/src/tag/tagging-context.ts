// SPDX-License-Identifier: GPL-3.0-only
import type { Category, TagFilter, TagLinkKind, TagTemplate } from '@ofa/core';
import type { PlayerSnapshot, TagDto, TagLinkDto } from '@ofa/ipc';
import { createContext, useContext } from 'react';

export interface TagToast {
  id: number;
  text: string;
  /** False: nothing was changed, so there is no undo hint. */
  undo?: boolean;
}

export interface AssignWindow {
  tagId: string;
  category: Category;
  expiresAt: number;
}

export interface TaggingSessionValue {
  template: TagTemplate | null;
  tags: TagDto[];
  squad: PlayerSnapshot[];
  selectedId: string | null;
  selected: TagDto | null;
  openCategoryIds: ReadonlySet<string>;
  assign: AssignWindow | null;
  digitBuffer: string;
  toast: TagToast | null;
  /** Short feedback in the corner, also for milestones. */
  notify: (text: string, options?: { undo?: boolean }) => void;
  readOnly: boolean;
  quickAssignMs: number;
  /** TAG-8 active filter (list + timeline agree on it). */
  filter: TagFilter;
  setFilter: (filter: TagFilter) => void;
  /** Ids of tags matching the filter; null while the filter is empty (= everything). */
  matchingIds: ReadonlySet<string> | null;
  /** TAG-6 links of the open project. */
  links: TagLinkDto[];
  /** Creates a link; returns false when main refused it (duplicate, read-only, …). */
  createLink: (fromTagId: string, toTagId: string, kind: TagLinkKind) => Promise<boolean>;
  deleteLink: (id: string) => Promise<void>;
  selectTag: (id: string | null) => void;
  pressCategory: (categoryId: string) => Promise<void>;
  refresh: () => Promise<void>;
  setTemplate: (template: TagTemplate | null) => void;
  updateTag: (
    patch: Partial<
      Pick<
        TagDto,
        'playerIds' | 'labelIds' | 'rating' | 'note' | 'startMs' | 'endMs' | 'open' | 'pitchPos'
      >
    > & { id: string },
  ) => Promise<TagDto | null>;
}

export const TaggingContext = createContext<TaggingSessionValue | null>(null);

export function useTaggingSession(): TaggingSessionValue {
  const value = useContext(TaggingContext);
  if (!value) throw new Error('useTaggingSession requires TaggingProvider');
  return value;
}
