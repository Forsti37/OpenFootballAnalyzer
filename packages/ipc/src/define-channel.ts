// SPDX-License-Identifier: GPL-3.0-only
// Typed, validated IPC. Kept free of Electron imports so main, preload and tests share it;
// callers pass ipcMain / ipcRenderer (or fakes) that satisfy the minimal interfaces below.
import type { z } from 'zod';

export interface Channel<Req extends z.ZodType, Res extends z.ZodType> {
  readonly name: string;
  readonly request: Req;
  readonly response: Res;
}

export type AnyChannel = Channel<z.ZodType, z.ZodType>;
export type RequestOf<C extends AnyChannel> = z.input<C['request']>;
export type ResponseOf<C extends AnyChannel> = z.output<C['response']>;

export function defineChannel<Req extends z.ZodType, Res extends z.ZodType>(
  name: string,
  request: Req,
  response: Res,
): Channel<Req, Res> {
  return { name, request, response };
}

/** The subset of Electron's ipcRenderer the preload bridge needs. */
export interface IpcInvoker {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
}

/** The subset of Electron's ipcMain the main process needs. */
export interface IpcHandlerRegistry {
  handle(channel: string, listener: (event: unknown, ...args: unknown[]) => unknown): void;
}

export class IpcValidationError extends Error {
  constructor(channel: string, direction: 'request' | 'response', cause: z.ZodError) {
    super(`Invalid ${direction} on IPC channel "${channel}": ${cause.message}`, { cause });
    this.name = 'IpcValidationError';
  }
}

/** Renderer side (via preload): validates the request before sending and the response after. */
export async function invokeChannel<C extends AnyChannel>(
  ipc: IpcInvoker,
  channel: C,
  request: RequestOf<C>,
): Promise<ResponseOf<C>> {
  const parsedRequest = channel.request.safeParse(request);
  if (!parsedRequest.success) {
    throw new IpcValidationError(channel.name, 'request', parsedRequest.error);
  }
  // Send the original input, not the parsed output: each side parses input exactly once, so
  // schemas may use .transform() (e.g. ISO string → Date) without being applied twice.
  const raw = await ipc.invoke(channel.name, request);
  const parsedResponse = channel.response.safeParse(raw);
  if (!parsedResponse.success) {
    throw new IpcValidationError(channel.name, 'response', parsedResponse.error);
  }
  return parsedResponse.data as ResponseOf<C>;
}

/**
 * Main side: the request is untrusted input, so it is validated again here; the response is
 * validated too so a handler bug cannot leak unexpected data to the renderer.
 * `authorize` rejects calls from frames other than the app's own UI.
 */
export function handleChannel<C extends AnyChannel>(
  ipc: IpcHandlerRegistry,
  channel: C,
  handler: (
    request: z.output<C['request']>,
  ) => Promise<z.input<C['response']>> | z.input<C['response']>,
  authorize: (event: unknown) => boolean,
): void {
  ipc.handle(channel.name, async (event, rawRequest) => {
    if (!authorize(event)) throw new Error(`Unauthorized sender on IPC channel "${channel.name}"`);
    const parsedRequest = channel.request.safeParse(rawRequest);
    if (!parsedRequest.success) {
      throw new IpcValidationError(channel.name, 'request', parsedRequest.error);
    }
    // safeParse on a generic schema loses the output type; the parse above guarantees it.
    const result: unknown = await handler(parsedRequest.data as z.output<C['request']>);
    const parsedResponse = channel.response.safeParse(result);
    if (!parsedResponse.success) {
      throw new IpcValidationError(channel.name, 'response', parsedResponse.error);
    }
    // Return the handler's input-shaped value; the renderer side parses it (see invokeChannel).
    return result;
  });
}
