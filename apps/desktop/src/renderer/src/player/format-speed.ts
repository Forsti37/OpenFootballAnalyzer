// SPDX-License-Identifier: GPL-3.0-only

/** Compact playback-rate label for the transport bar (e.g. `1×`, `0.25×`). */
export function formatSpeed(rate: number): string {
  if (rate === 1) return '1×';
  if (Number.isInteger(rate)) return `${String(rate)}×`;
  const trimmed = rate.toFixed(2).replace(/\.?0+$/, '');
  return `${trimmed}×`;
}
