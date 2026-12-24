// SPDX-License-Identifier: GPL-3.0-only
// Receives the OAuth redirect on 127.0.0.1 (Google's loopback flow for desktop apps). One path,
// one request that matters, then the server is gone. Nothing from the query is trusted before
// the `state` matches.
import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { DRIVE_MAX_PICKED_FILES } from '@ofa/ipc';
import { isDriveFileId } from './drive-error';

export const LOOPBACK_PATH = '/oauth2/callback';
export const LOOPBACK_TIMEOUT_MS = 5 * 60_000;

export type LoopbackResult =
  | { ok: true; code: string; pickedFileIds: string[] }
  | { ok: false; error: 'cancelled' | 'auth_failed' | 'timeout' };

export interface LoopbackServer {
  readonly port: number;
  readonly redirectUri: string;
  /** Settles once: callback, timeout, abort or close(). */
  readonly result: Promise<LoopbackResult>;
  /** Stops listening without a callback (settles `result` as cancelled). */
  close(): void;
}

export interface LoopbackOptions {
  state: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

function sha256(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

/** Constant time and length-independent: compares fixed-size digests. */
export function safeEqual(a: string, b: string): boolean {
  return timingSafeEqual(sha256(a), sha256(b));
}

type Outcome = 'ok' | 'cancelled' | 'error';

const PAGE: Record<Outcome, { de: [string, string]; en: [string, string] }> = {
  ok: {
    de: ['Fertig', 'Du kannst dieses Fenster schließen und zu OpenFootballAnalyzer zurückkehren.'],
    en: ['Done', 'You can close this window and return to OpenFootballAnalyzer.'],
  },
  cancelled: {
    de: ['Abgebrochen', 'Es wurde nichts importiert. Du kannst dieses Fenster schließen.'],
    en: ['Cancelled', 'Nothing was imported. You can close this window.'],
  },
  error: {
    de: [
      'Anmeldung fehlgeschlagen',
      'Bitte schließe dieses Fenster und versuche es in OpenFootballAnalyzer erneut.',
    ],
    en: ['Sign-in failed', 'Please close this window and try again in OpenFootballAnalyzer.'],
  },
};

/** Static, script-free page (only fixed strings, never echoes the query). */
export function callbackPage(outcome: Outcome): string {
  const { de, en } = PAGE[outcome];
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>OpenFootballAnalyzer</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0d1012;color:#e7ebee;font:15px/1.5 system-ui,sans-serif}main{max-width:28rem;padding:2rem}h1{font-size:1.2rem;margin:0 0 .5rem}p{margin:.25rem 0;color:#98a2ab}hr{border:0;border-top:1px solid #2c3338;margin:1.25rem 0}</style></head>
<body><main lang="de"><h1>${de[0]}</h1><p>${de[1]}</p><hr><div lang="en"><h1>${en[0]}</h1><p>${en[1]}</p></div></main></body></html>`;
}

function send(res: ServerResponse, status: number, body: string, onDone: () => void): void {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    Connection: 'close',
  });
  res.end(body, onDone);
}

export function parsePickedFileIds(raw: string | null): string[] {
  if (!raw) return [];
  const ids = raw
    .split(',')
    .map((id) => id.trim())
    .filter(isDriveFileId);
  return [...new Set(ids)].slice(0, DRIVE_MAX_PICKED_FILES);
}

function interpret(url: URL): LoopbackResult {
  const error = url.searchParams.get('error');
  if (error) return { ok: false, error: error === 'access_denied' ? 'cancelled' : 'auth_failed' };
  const code = url.searchParams.get('code');
  if (!code || code.length > 2048) return { ok: false, error: 'auth_failed' };
  return {
    ok: true,
    code,
    pickedFileIds: parsePickedFileIds(url.searchParams.get('picked_file_ids')),
  };
}

export async function startLoopbackServer(options: LoopbackOptions): Promise<LoopbackServer> {
  const server: Server = createServer();
  let settle!: (result: LoopbackResult) => void;
  const flags = { settled: false };
  const result = new Promise<LoopbackResult>((resolve) => {
    settle = (value) => {
      if (flags.settled) return;
      flags.settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
      server.close();
      server.closeAllConnections();
      resolve(value);
    };
  });
  const timer = setTimeout(() => {
    settle({ ok: false, error: 'timeout' });
  }, options.timeoutMs ?? LOOPBACK_TIMEOUT_MS);
  const onAbort = (): void => {
    settle({ ok: false, error: 'cancelled' });
  };
  if (options.signal?.aborted) onAbort();
  else options.signal?.addEventListener('abort', onAbort, { once: true });

  server.on('request', (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname !== LOOPBACK_PATH) {
      res.writeHead(404, { 'Content-Length': 0, Connection: 'close' });
      res.end();
      return;
    }
    if (req.method !== 'GET') {
      res.writeHead(405, { Allow: 'GET', 'Content-Length': 0, Connection: 'close' });
      res.end();
      return;
    }
    // A request with the wrong state is not ours (stray tab, local probe): answer 400 and keep
    // waiting for the real redirect instead of failing the sign-in.
    const state = url.searchParams.get('state');
    if (state === null || !safeEqual(state, options.state)) {
      send(res, 400, callbackPage('error'), () => undefined);
      return;
    }
    const outcome = interpret(url);
    const page = outcome.ok ? 'ok' : outcome.error === 'cancelled' ? 'cancelled' : 'error';
    send(res, outcome.ok ? 200 : 400, callbackPage(page), () => {
      settle(outcome);
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  }).catch((error: unknown) => {
    settle({ ok: false, error: 'auth_failed' });
    throw error;
  });

  const port = (server.address() as AddressInfo).port;
  // Aborted while binding: settle() ran before the server listened, so close it now.
  if (flags.settled) server.close();
  return {
    port,
    redirectUri: `http://127.0.0.1:${port}${LOOPBACK_PATH}`,
    result,
    close: () => {
      settle({ ok: false, error: 'cancelled' });
    },
  };
}
