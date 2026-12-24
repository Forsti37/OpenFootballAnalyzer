// SPDX-License-Identifier: GPL-3.0-only
// M5 SRC-5: lists windows for the picker and starts the recording of one. The renderer only gets
// opaque ids of the latest list; window handles, titles and thumbnails are never stored.
import type {
  CaptureWindow,
  WindowCaptureList,
  WindowCaptureStartRequest,
  WindowCaptureStartResult,
} from '@ofa/ipc';
import { ulid } from 'ulid';
import type { LiveService } from './live-service';
import type { CaptureSession } from './window-capture-host';

/** One entry of Electron's desktopCapturer, reduced to what is needed. */
export interface CapturerSource {
  /** `window:<handle>:<n>` */
  id: string;
  name: string;
  thumbnail: string | null;
}

export interface WindowCaptureServiceOptions {
  live: Pick<LiveService, 'startFromWindow' | 'hasWindowRecording'>;
  getWindows: (withThumbnails: boolean) => Promise<CapturerSource[]>;
  /** Capturer ids of every window of this app. */
  ownWindowIds: () => string[];
  /** Capturer ids of the web-stream window and its popups (the only own ones to offer). */
  webstreamWindowIds: () => string[];
  openCapture: (
    sourceId: string,
    options: { fps: number; audio: boolean },
  ) => Promise<CaptureSession>;
}

export interface WindowCaptureService {
  list(): Promise<WindowCaptureList>;
  start(request: WindowCaptureStartRequest): Promise<WindowCaptureStartResult>;
}

/** The third part of the id differs between Electron APIs; the handle identifies the window. */
const handleOf = (sourceId: string): string => sourceId.split(':').slice(0, 2).join(':');

export function createWindowCaptureService(
  options: WindowCaptureServiceOptions,
): WindowCaptureService {
  let known = new Map<string, string>();
  let starting = false;

  const offered = async (withThumbnails: boolean): Promise<CapturerSource[]> => {
    const windows = await options.getWindows(withThumbnails);
    const webstream = new Set(options.webstreamWindowIds().map(handleOf));
    const own = new Set(options.ownWindowIds().map(handleOf));
    return windows.filter((w) => {
      const handle = handleOf(w.id);
      return webstream.has(handle) || !own.has(handle);
    });
  };

  const openWithSoundFallback = async (
    sourceId: string,
    request: WindowCaptureStartRequest,
  ): Promise<CaptureSession> => {
    try {
      return await options.openCapture(sourceId, { fps: request.fps, audio: request.audio });
    } catch (error) {
      // A PC without sound output refuses the whole capture; a silent match beats none.
      if (!request.audio) throw error;
      return options.openCapture(sourceId, { fps: request.fps, audio: false });
    }
  };

  return {
    list: async () => {
      const windows = await offered(true);
      const webstream = new Set(options.webstreamWindowIds().map(handleOf));
      const next = new Map<string, string>();
      const entries: CaptureWindow[] = windows.map((w) => {
        const id = ulid();
        next.set(id, w.id);
        return {
          id,
          title: w.name.slice(0, 200),
          thumbnail: w.thumbnail,
          isWebstream: webstream.has(handleOf(w.id)),
        };
      });
      known = next;
      entries.sort((a, b) => Number(b.isWebstream) - Number(a.isWebstream));
      return { windows: entries };
    },
    start: async (request) => {
      if (starting || options.live.hasWindowRecording()) return { ok: false, error: 'busy' };
      const sourceId = known.get(request.id);
      if (sourceId === undefined) return { ok: false, error: 'not_found' };
      starting = true;
      try {
        // The window may have been closed since the list was shown.
        const handle = handleOf(sourceId);
        const current = await offered(false).catch(() => []);
        if (!current.some((w) => handleOf(w.id) === handle)) {
          return { ok: false, error: 'not_found' };
        }
        return await options.live.startFromWindow(request.label, () =>
          openWithSoundFallback(sourceId, request),
        );
      } finally {
        starting = false;
      }
    },
  };
}
