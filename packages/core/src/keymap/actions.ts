// SPDX-License-Identifier: GPL-3.0-only
// The keymap registry (KEY-1) with the default bindings of KEY-3 (docs/SPEC.md §3).
// Adding a hotkey action = one entry here + label keys `keymap.actions.<id>` in de and en.
// Category hotkeys are template data (TAG-1) and are not part of this registry.

/**
 * Where an action is active. `global` works everywhere (even in dialogs and text fields);
 * the others only while that part of the UI is in use. The align view answers to `align` and
 * `player` keys together.
 */
export const KEYMAP_SCOPES = ['global', 'player', 'align', 'tagging', 'presentation'] as const;
export type KeymapScope = (typeof KEYMAP_SCOPES)[number];

export interface ActionDefinition<Id extends string = string> {
  readonly id: Id;
  readonly scope: KeymapScope;
  /** Canonical binding strings (see binding.ts); may be empty. */
  readonly defaults: readonly string[];
  /** i18next key of the label shown in settings and tooltips. */
  readonly labelKey: `keymap.actions.${Id}`;
}

function action<const Id extends string>(
  id: Id,
  scope: KeymapScope,
  ...defaults: string[]
): ActionDefinition<Id> {
  return { id, scope, defaults, labelKey: `keymap.actions.${id}` };
}

export const KEYMAP_ACTIONS = [
  // Global – these also fire inside dialogs and text fields.
  action('view.focusMode', 'global', 'F11'),
  action('view.presentationMode', 'global', 'F12'),
  action('edit.undo', 'global', 'Ctrl+Z'),
  action('edit.redo', 'global', 'Ctrl+Y'),

  // Player transport.
  action('player.playPause', 'player', 'Space', 'K'),
  action('player.shuttleBack', 'player', 'J'),
  action('player.shuttleForward', 'player', 'L'),
  action('player.seekBack5', 'player', 'Left', 'Mouse4'),
  action('player.seekForward5', 'player', 'Right', 'Mouse5'),
  action('player.seekBack10', 'player', 'Ctrl+Left'),
  action('player.seekForward10', 'player', 'Ctrl+Right'),
  action('player.seekBack30', 'player', 'Alt+Left'),
  action('player.frameBack', 'player', ','),
  action('player.frameForward', 'player', '.'),
  action('player.backToLive', 'player', 'End'),
  action('player.speed025', 'player', 'Shift+1'),
  action('player.speed05', 'player', 'Shift+2'),
  action('player.speed1', 'player', 'Shift+3'),
  action('player.speed2', 'player', 'Shift+4'),
  action('player.angle1', 'player', 'F1'),
  action('player.angle2', 'player', 'F2'),
  action('player.angle3', 'player', 'F3'),
  action('player.angle4', 'player', 'F4'),
  action('player.previousMilestone', 'player', 'PageUp'),
  action('player.nextMilestone', 'player', 'PageDown'),
  action('player.togglePip', 'player', 'Ctrl+B'),
  action('player.toggleClockOverlay', 'player', 'C'),
  action('player.toggleScoreOverlay', 'player', 'S'),
  action('player.scrub', 'player', 'Wheel'),
  action('player.zoomTimeline', 'player', 'Ctrl+Wheel'),
  action('player.timelineZoomIn', 'player', 'Ctrl+Up'),
  action('player.timelineZoomOut', 'player', 'Ctrl+Down'),
  action('player.timelineFit', 'player', 'Ctrl+0'),

  // Aligning two angles (SYNC-2). The view also uses the player keys for the chosen video.
  action('align.sameMoment', 'align', 'G'),
  action('align.frameBack', 'align', 'Alt+,'),
  action('align.frameForward', 'align', 'Alt+.'),
  action('align.back100', 'align', 'Ctrl+,'),
  action('align.forward100', 'align', 'Ctrl+.'),

  // Tagging.
  action('tagging.rateGood', 'tagging', 'F5'),
  action('tagging.rateNeutral', 'tagging', 'F6'),
  action('tagging.rateBad', 'tagging', 'F7'),
  action('tagging.closeOpenTag', 'tagging', 'Enter'),
  action('tagging.deleteLastTag', 'tagging', 'Ctrl+Backspace'),
  action('tagging.linkPrevious', 'tagging', 'Ctrl+L'),
  action('tagging.milestoneMenu', 'tagging', 'M'),
] as const;

export type ActionId = (typeof KEYMAP_ACTIONS)[number]['id'];

const ACTION_IDS = new Set<string>(KEYMAP_ACTIONS.map((definition) => definition.id));

export function isActionId(value: string): value is ActionId {
  return ACTION_IDS.has(value);
}

/** Every binding of a single action stays manageable in the UI. */
export const MAX_BINDINGS_PER_ACTION = 4;
