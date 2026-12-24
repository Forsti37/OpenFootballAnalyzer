// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  defineChannel,
  handleChannel,
  invokeChannel,
  IpcValidationError,
  type IpcHandlerRegistry,
  type IpcInvoker,
} from './define-channel';

const echo = defineChannel('test:echo', z.object({ n: z.number() }), z.object({ n: z.number() }));

/** In-memory stand-in for ipcMain + ipcRenderer, wired together. */
function createFakeIpc(): IpcInvoker & IpcHandlerRegistry & { sender: string } {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  const fake = {
    sender: 'app',
    handle(channel: string, listener: (event: unknown, ...args: unknown[]) => unknown) {
      handlers.set(channel, listener);
    },
    invoke(channel: string, ...args: unknown[]): Promise<unknown> {
      const handler = handlers.get(channel);
      if (!handler) return Promise.reject(new Error(`no handler for ${channel}`));
      return Promise.resolve(handler({ sender: fake.sender }, ...args));
    },
  };
  return fake;
}

const onlyApp = (event: unknown): boolean => (event as { sender: string }).sender === 'app';

describe('typed IPC', () => {
  it('round-trips a valid request', async () => {
    const ipc = createFakeIpc();
    handleChannel(ipc, echo, ({ n }) => ({ n: n * 2 }), onlyApp);
    await expect(invokeChannel(ipc, echo, { n: 21 })).resolves.toEqual({ n: 42 });
  });

  it('rejects an invalid request before it is sent', async () => {
    const ipc = createFakeIpc();
    handleChannel(ipc, echo, ({ n }) => ({ n }), onlyApp);
    // @ts-expect-error -- deliberately wrong payload type
    await expect(invokeChannel(ipc, echo, { n: 'x' })).rejects.toBeInstanceOf(IpcValidationError);
  });

  it('re-validates untrusted requests in main', async () => {
    const ipc = createFakeIpc();
    handleChannel(ipc, echo, ({ n }) => ({ n }), onlyApp);
    await expect(ipc.invoke(echo.name, { n: 'x' })).rejects.toThrow(/Invalid request/);
  });

  it('rejects a handler response that breaks the schema', async () => {
    const ipc = createFakeIpc();
    handleChannel(ipc, echo, () => ({ n: 'oops' }) as unknown as { n: number }, onlyApp);
    await expect(ipc.invoke(echo.name, { n: 1 })).rejects.toThrow(/Invalid response/);
  });

  it('refuses unauthorized senders', async () => {
    const ipc = createFakeIpc();
    handleChannel(ipc, echo, ({ n }) => ({ n }), onlyApp);
    ipc.sender = 'evil-frame';
    await expect(invokeChannel(ipc, echo, { n: 1 })).rejects.toThrow(/Unauthorized/);
  });
});
