// SPDX-License-Identifier: GPL-3.0-only
// KEY-1 dispatcher: maps DOM input to registry actions. Global scope always fires; other
// scopes are suppressed in text fields and while a dialog is open (KEY-2 capture uses its
// own listeners and should pass enabled=false here).
import {
  bindingFromKeyEvent,
  bindingFromMouseEvent,
  bindingFromWheelEvent,
  buildBindingIndex,
  resolveKeymap,
  type ActionId,
  type KeymapOverrides,
  type KeymapScope,
} from '@ofa/core';
import { useEffect, useRef } from 'react';
import { isDialogOpen, isEditableHotkeyTarget } from './hotkey-target';

export type HotkeyHandler = (detail: { actionId: ActionId; binding: string }) => void;

export interface UseHotkeysOptions {
  overrides: KeymapOverrides;
  /** Handlers keyed by action id; missing ids are ignored. */
  handlers: Partial<Record<ActionId, HotkeyHandler>>;
  /**
   * Scopes that may fire right now (in addition to `global`). Omit to allow every scope —
   * useful until the layout shell wires player/tagging/presentation focus.
   */
  activeScopes?: readonly KeymapScope[];
  enabled?: boolean;
  /** Set by a dialog that brings its own hotkeys: an open dialog then does not block them. */
  insideDialog?: boolean;
}

function scopeIsActive(
  scope: KeymapScope,
  activeScopes: readonly KeymapScope[] | undefined,
): boolean {
  if (scope === 'global') return true;
  if (activeScopes === undefined) return true;
  return activeScopes.includes(scope);
}

export function useHotkeys({
  overrides,
  handlers,
  activeScopes,
  enabled = true,
  insideDialog = false,
}: UseHotkeysOptions): void {
  // Keep the latest handlers without re-binding window listeners every render.
  const handlersRef = useRef(handlers);
  const scopesRef = useRef(activeScopes);
  useEffect(() => {
    handlersRef.current = handlers;
    scopesRef.current = activeScopes;
  });

  useEffect(() => {
    if (!enabled) return;

    const index = buildBindingIndex(resolveKeymap(overrides));

    const dispatch = (binding: string, event: Event): void => {
      const actions = index.get(binding);
      if (!actions || actions.length === 0) return;

      const suppressScoped =
        isEditableHotkeyTarget(event.target as Element | null) ||
        (!insideDialog && isDialogOpen(document));

      for (const action of actions) {
        if (suppressScoped && action.scope !== 'global') continue;
        if (!scopeIsActive(action.scope, scopesRef.current)) continue;
        const handler = handlersRef.current[action.id as ActionId];
        if (!handler) continue;
        event.preventDefault();
        handler({ actionId: action.id as ActionId, binding });
        // First matching handler wins (registry order).
        break;
      }
    };

    const onKeyDown = (event: KeyboardEvent): void => {
      // Shuttle J/L ramps on key repeat (KEY-3); everything else ignores auto-repeat.
      if (event.repeat) {
        const binding = bindingFromKeyEvent(event);
        if (!binding) return;
        const actions = index.get(binding);
        const shuttle =
          actions?.some(
            (action) => action.id === 'player.shuttleBack' || action.id === 'player.shuttleForward',
          ) === true;
        if (!shuttle) return;
        dispatch(binding, event);
        return;
      }
      const binding = bindingFromKeyEvent(event);
      if (binding) dispatch(binding, event);
    };

    const onMouseDown = (event: MouseEvent): void => {
      const binding = bindingFromMouseEvent(event);
      if (binding) dispatch(binding, event);
    };

    const onWheel = (event: WheelEvent): void => {
      const binding = bindingFromWheelEvent(event);
      dispatch(binding, event);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('wheel', onWheel);
    };
  }, [overrides, enabled, insideDialog]);
}
