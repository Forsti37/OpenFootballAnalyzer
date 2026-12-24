// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it, vi } from 'vitest';
import { openCaptureSession, type CaptureChannel } from './window-capture-host';

function fakeChannel() {
  const listeners = new Map<string, (payload: unknown) => void>();
  let gone: () => void = () => undefined;
  const sent: string[] = [];
  const destroy = vi.fn();
  const channel: CaptureChannel = {
    send: (name) => sent.push(name),
    on: (name, listener) => listeners.set(name, listener),
    onGone: (listener) => {
      gone = listener;
    },
    destroy,
  };
  return {
    channel,
    sent,
    destroy,
    emit: (name: string, payload?: unknown) => listeners.get(name)?.(payload),
    crash: () => {
      gone();
    },
  };
}

const READY = { width: 1920, height: 1080, audio: true };
const handlers = () => ({ onData: vi.fn(), onEnd: vi.fn(), onStalled: vi.fn() });

async function opened() {
  const fake = fakeChannel();
  const promise = openCaptureSession(fake.channel, { fps: 30, audio: true, stopTimeoutMs: 30 });
  fake.emit('capture:ready', READY);
  return { fake, session: await promise };
}

describe('openCaptureSession', () => {
  it('starts recording only on begin and forwards chunks, stalls and the end once', async () => {
    const { fake, session } = await opened();
    expect(session.info).toEqual({ ...READY, fps: 30 });
    expect(fake.sent).toEqual(['capture:open']);
    const h = handlers();
    session.begin(h);
    expect(fake.sent).toEqual(['capture:open', 'capture:record']);
    fake.emit('capture:chunk', new Uint8Array([1, 2]));
    fake.emit('capture:chunk', 'not bytes');
    expect(h.onData).toHaveBeenCalledTimes(1);
    fake.emit('capture:stalled', true);
    expect(h.onStalled).toHaveBeenCalledWith(true);
    fake.emit('capture:ended', 'closed');
    fake.emit('capture:ended', 'failed');
    fake.crash();
    expect(h.onEnd.mock.calls).toEqual([['closed']]);
  });

  it('reports a window that closed between open and begin instead of recording nothing', async () => {
    const { fake, session } = await opened();
    fake.emit('capture:ended', 'closed');
    const h = handlers();
    session.begin(h);
    expect(h.onEnd).toHaveBeenCalledWith('closed');
    expect(fake.sent).not.toContain('capture:record');
  });

  it('delivers chunks flushed during stop and resolves on `stopped`', async () => {
    const { fake, session } = await opened();
    const h = handlers();
    session.begin(h);
    const stop = session.stop();
    fake.emit('capture:chunk', new Uint8Array([9]));
    fake.emit('capture:stopped');
    await stop;
    expect(h.onData).toHaveBeenCalledTimes(1);
  });

  it('bounds stop when the capture window hangs, and ends as failed when it crashes', async () => {
    const hanging = await opened();
    hanging.session.begin(handlers());
    await hanging.session.stop();

    const crashed = await opened();
    const h = handlers();
    crashed.session.begin(h);
    crashed.fake.crash();
    expect(h.onEnd).toHaveBeenCalledWith('failed');
  });

  it('rejects and closes the window on error, crash, bad data and timeout', async () => {
    for (const act of [
      (f: ReturnType<typeof fakeChannel>) => f.emit('capture:error'),
      (f: ReturnType<typeof fakeChannel>) => {
        f.crash();
      },
      (f: ReturnType<typeof fakeChannel>) => f.emit('capture:ready', { width: 0 }),
      () => undefined,
    ]) {
      const fake = fakeChannel();
      const promise = openCaptureSession(fake.channel, {
        fps: 30,
        audio: false,
        openTimeoutMs: 20,
      });
      act(fake);
      await expect(promise).rejects.toThrow();
      expect(fake.destroy).toHaveBeenCalledTimes(1);
    }
  });
});
