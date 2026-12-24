// SPDX-License-Identifier: GPL-3.0-only
// M5 LIVE-5: our own ffmpeg-written HLS event playlist, read back and repaired after a crash.

const EXTINF = '#EXTINF:';
const DISCONTINUITY = '#EXT-X-DISCONTINUITY';
/** A synced project may be tampered with: no paths, no URLs, only our own segment names. */
const SEGMENT_NAME = /^seg_\d{6,}\.ts$/;
/** What our recorder writes around the entries; any other tag ends the usable part. */
const HEADER_TAG =
  /^#(?:EXTM3U|EXT-X-(?:VERSION:\d+|TARGETDURATION:\d+|MEDIA-SEQUENCE:0|PLAYLIST-TYPE:EVENT|INDEPENDENT-SEGMENTS|ENDLIST))$/;

export interface RepairedPlaylist {
  text: string;
  durationMs: number;
  segments: number;
}

/** Sum of all EXTINF durations, in integer milliseconds. */
export function localPlaylistDurationMs(text: string): number {
  let seconds = 0;
  for (const line of text.split(/\r?\n/)) seconds += Number(extinfValue(line.trim()) ?? 0);
  return Math.round(seconds * 1000);
}

/**
 * Keeps all entries up to the first one that is unusable (segment file not in `existing`, foreign
 * name, unknown tag, or cut off by the crash). The result is written from scratch and copies no
 * line: ffmpeg may split lines differently than we do, so a copied one could smuggle in a path.
 * It has no ENDLIST, so the recorder can append to it.
 */
export function repairLocalPlaylist(text: string, existing: ReadonlySet<string>): RepairedPlaylist {
  const entries: string[] = [];
  let duration: string | null = null;
  let joined = false;
  let longest = 0;
  let segments = 0;

  for (const raw of text.split(/\r\n|\n|\r/)) {
    const line = raw.trim();
    if (line === '' || HEADER_TAG.test(line)) continue;
    if (line === DISCONTINUITY) {
      joined = true;
      continue;
    }
    if (line.startsWith(EXTINF)) {
      duration = extinfValue(line);
      if (duration === null) break;
      continue;
    }
    if (duration === null || !SEGMENT_NAME.test(line) || !existing.has(line)) break;
    if (joined) entries.push(DISCONTINUITY);
    entries.push(`${EXTINF}${duration},`, line);
    longest = Math.max(longest, Number(duration));
    duration = null;
    joined = false;
    segments += 1;
  }

  const header = [
    '#EXTM3U',
    '#EXT-X-VERSION:6',
    `#EXT-X-TARGETDURATION:${String(Math.max(1, Math.ceil(longest)))}`,
    '#EXT-X-MEDIA-SEQUENCE:0',
    '#EXT-X-PLAYLIST-TYPE:EVENT',
    '#EXT-X-INDEPENDENT-SEGMENTS',
  ];
  const repaired = `${[...header, ...entries].join('\n')}\n`;
  return { text: repaired, durationMs: localPlaylistDurationMs(repaired), segments };
}

function extinfValue(line: string): string | null {
  return /^#EXTINF:(\d{1,5}(?:\.\d{1,9})?),/.exec(line)?.[1] ?? null;
}
