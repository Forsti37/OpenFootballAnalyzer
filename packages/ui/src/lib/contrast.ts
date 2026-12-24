// SPDX-License-Identifier: GPL-3.0-only
// WCAG 2.x relative luminance and contrast, used to pick readable text on the club accent color.

export type ContrastText = '#000000' | '#FFFFFF';

const HEX_COLOR = /^#([0-9a-f]{6})$/i;

export function parseHexColor(hex: string): [number, number, number] {
  const match = HEX_COLOR.exec(hex.trim());
  if (!match?.[1]) throw new Error(`Expected a #RRGGBB color, got "${hex}"`);
  const value = Number.parseInt(match[1], 16);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

function channelToLinear(channel: number): number {
  const srgb = channel / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHexColor(hex).map(channelToLinear) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const [lighter, darker] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x) as [
    number,
    number,
  ];
  return (lighter + 0.05) / (darker + 0.05);
}

/** Black or white, whichever contrasts more with the given background. */
export function contrastText(background: string): ContrastText {
  return contrastRatio(background, '#000000') >= contrastRatio(background, '#FFFFFF')
    ? '#000000'
    : '#FFFFFF';
}

/** Applies a club accent color at runtime and keeps `--accent-contrast` in sync. */
export function applyAccent(accent: string, root: HTMLElement = document.documentElement): void {
  root.style.setProperty('--accent', accent);
  root.style.setProperty('--accent-contrast', contrastText(accent));
}
