// SPDX-License-Identifier: GPL-3.0-only
// Main builds every YouTube URL. The renderer only ever sends a validated 11-char id.
import { isYouTubeVideoId } from './youtube-id';

export const YOUTUBE_EMBED_ORIGIN = 'https://openfootballanalyzer.app';
export const YOUTUBE_NOCOOKIE_EMBED_BASE = 'https://www.youtube-nocookie.com/embed';

export interface YoutubeEmbedOptions {
  isPackaged: boolean;
  e2eEmbedBase?: string | undefined;
}

/** Unpackaged e2e only: iframe loads a local fake embed page instead of YouTube. */
export function youtubeEmbedBase(options: YoutubeEmbedOptions): string {
  const raw = options.isPackaged ? undefined : options.e2eEmbedBase?.trim();
  if (!raw) return YOUTUBE_NOCOOKIE_EMBED_BASE;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return YOUTUBE_NOCOOKIE_EMBED_BASE;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return YOUTUBE_NOCOOKIE_EMBED_BASE;
  }
  return raw.replace(/\/$/, '');
}

export function youtubeEmbedUrl(videoId: string, options: YoutubeEmbedOptions): string {
  if (!isYouTubeVideoId(videoId)) throw new Error('invalid youtube video id');
  const base = youtubeEmbedBase(options);
  const url = new URL(`${base}/${videoId}`);
  url.searchParams.set('enablejsapi', '1');
  url.searchParams.set('origin', YOUTUBE_EMBED_ORIGIN);
  url.searchParams.set('rel', '0');
  url.searchParams.set('modestbranding', '1');
  url.searchParams.set('playsinline', '1');
  return url.href;
}

export function youtubeEmbedFrameSrc(options: YoutubeEmbedOptions): string[] {
  const sources = ['https://www.youtube-nocookie.com'];
  if (!options.isPackaged && options.e2eEmbedBase) {
    try {
      sources.push(new URL(options.e2eEmbedBase).origin);
    } catch {
      // Ignore a malformed test hook; production CSP stays YouTube-only.
    }
  }
  return sources;
}
