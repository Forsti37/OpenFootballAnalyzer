// SPDX-License-Identifier: GPL-3.0-only
export const YOUTUBE_VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

export function isYouTubeVideoId(value: string): boolean {
  return YOUTUBE_VIDEO_ID_PATTERN.test(value);
}

/** Watch URL built only from a validated id. Never pass user text through. */
export function youtubeWatchUrl(videoId: string): string {
  if (!isYouTubeVideoId(videoId)) throw new Error('invalid youtube video id');
  return `https://www.youtube.com/watch?v=${videoId}`;
}
