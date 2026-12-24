// SPDX-License-Identifier: GPL-3.0-only
// SYNC-3 picture-in-picture: which angle is the small one.
import type { VideoSourceDto } from '@ofa/ipc';
import { useState } from 'react';
import { inexactReason } from './frame-exact';

export interface Pip {
  on: boolean;
  toggle: () => void;
  /** The small angle: the one that was big before, so every angle key also swaps. */
  source: VideoSourceDto | null;
  /** Switched on, but nothing can be shown. */
  blocked: 'afterRecording' | 'downloadFirst' | null;
}

/** `before` = the angle that was big before the active one. */
export function choosePip(
  sources: readonly VideoSourceDto[],
  active: VideoSourceDto | null,
  before: string | null,
): Pick<Pip, 'source' | 'blocked'> {
  const others = sources.filter((source) => source.id !== active?.id);
  const first = others[0];
  if (!active || !first) return { source: null, blocked: null };
  const activeReason = inexactReason(active);
  if (activeReason !== null) return { source: null, blocked: activeReason };
  const usable = others.filter((source) => inexactReason(source) === null);
  const source = usable.find((candidate) => candidate.id === before) ?? usable[0] ?? null;
  return { source, blocked: source === null ? inexactReason(first) : null };
}

export function usePip(sources: readonly VideoSourceDto[], active: VideoSourceDto | null): Pip {
  const [on, setOn] = useState(false);
  const activeId = active?.id ?? null;
  const [shown, setShown] = useState<{ now: string | null; before: string | null }>({
    now: activeId,
    before: null,
  });
  // Derived while rendering, so the old big angle is the small one in the very same frame.
  let before = shown.before;
  if (shown.now !== activeId) {
    before = shown.now;
    setShown({ now: activeId, before });
  }

  const choice = on ? choosePip(sources, active, before) : { source: null, blocked: null };
  return {
    on,
    toggle: () => {
      setOn((value) => !value);
    },
    ...choice,
  };
}
