// SPDX-License-Identifier: GPL-3.0-only

import type { Position } from './position';

/**
 * Squad player for a team/season (SPEC §0).
 * `photo` is a project-local path and must never be exported.
 */
export interface Player {
  id: string;
  teamId: string;
  seasonId: string;
  firstName: string;
  lastName: string;
  /** Shirt number (typically 1–99). */
  number: number;
  positions: Position[];
  photo?: string;
}
