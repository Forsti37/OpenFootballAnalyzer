// SPDX-License-Identifier: GPL-3.0-only
// M5 SRC-5: talks to the hidden capture window (src/preload-capture). Electron-free: the window
// itself is behind `CaptureChannel` (see window-capture-electron.ts), so ordering, timeouts and
// a crashing window are unit-tested without one.
import { z } from 'zod';

/** What the live recorder needs from a running window capture. */
export interface CaptureSession {
  readonly info: { width: number; height: number; fps: number; audio: boolean };
  /** Starts recording; chunks form one Matroska stream. Call once. */
  begin(handlers: CaptureHandlers): void;
  /** Stops and flushes. Resolves after the last chunk was delivered (bounded, never rejects). */
  stop(): Promise<void>;
  dispose(): void;
}

export interface CaptureHandlers {
  onData(chunk: Uint8Array): void;
  /** `closed`: the captured window is gone. `failed`: capture or encoder broke. */
  onEnd(reason: 'closed' | 'failed'): void;
  onStalled(stalled: boolean): void;
}

export interface CaptureChannel {
  send(channel: string, payload?: unknown): void;
  on(channel: string, listener: (payload: unknown) => void): void;
  /** The capture window crashed or was destroyed. */
  onGone(listener: () => void): void;
  destroy(): void;
}

const readySchema = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  audio: z.boolean(),
});

const OPEN_TIMEOUT_MS = 10_000;
const STOP_TIMEOUT_MS = 3_000;

export interface OpenCaptureOptions {
  fps: number;
  audio: boolean;
  openTimeoutMs?: number;
  stopTimeoutMs?: number;
}

/** Rejects when the window cannot be captured; the channel is destroyed then. */
export async function openCaptureSession(
  channel: CaptureChannel,
  options: OpenCaptureOptions,
): Promise<CaptureSession> {
  let handlers: CaptureHandlers | null = null;
  let disposed = false;
  let endReason: 'closed' | 'failed' | null = null;
  let resolveStopped!: () => void;
  const stopped = new Promise<void>((resolve) => {
    resolveStopped = resolve;
  });

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    resolveStopped();
    channel.destroy();
  };
  const end = (reason: 'closed' | 'failed'): void => {
    if (disposed || endReason !== null) return;
    endReason = reason;
    handlers?.onEnd(reason);
  };

  channel.on('capture:chunk', (payload) => {
    if (!disposed && payload instanceof Uint8Array) handlers?.onData(payload);
  });
  channel.on('capture:stalled', (payload) => {
    if (!disposed) handlers?.onStalled(payload === true);
  });
  channel.on('capture:ended', (payload) => {
    end(payload === 'closed' ? 'closed' : 'failed');
  });
  channel.on('capture:stopped', resolveStopped);

  let ready: z.infer<typeof readySchema>;
  try {
    ready = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('capture timeout'));
      }, options.openTimeoutMs ?? OPEN_TIMEOUT_MS);
      const fail = (): void => {
        clearTimeout(timer);
        reject(new Error('capture failed'));
      };
      channel.on('capture:ready', (payload) => {
        const parsed = readySchema.safeParse(payload);
        if (!parsed.success) {
          fail();
          return;
        }
        clearTimeout(timer);
        resolve(parsed.data);
      });
      channel.on('capture:error', fail);
      channel.onGone(() => {
        fail(); // no effect once ready
        resolveStopped();
        end('failed');
      });
      channel.send('capture:open', { fps: options.fps, audio: options.audio });
    });
  } catch (error) {
    dispose();
    throw error;
  }

  return {
    info: { ...ready, fps: options.fps },
    begin: (next) => {
      handlers = next;
      if (endReason !== null) next.onEnd(endReason);
      else channel.send('capture:record');
    },
    stop: async () => {
      if (disposed) return;
      channel.send('capture:stop');
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([
        stopped,
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, options.stopTimeoutMs ?? STOP_TIMEOUT_MS);
        }),
      ]);
      clearTimeout(timer);
    },
    dispose,
  };
}
