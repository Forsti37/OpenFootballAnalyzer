// SPDX-License-Identifier: GPL-3.0-only
// A tiny stand-in for Google (OAuth + Drive v3) for the SRC-3 e2e test. Listens on 127.0.0.1 and
// is wired in through OFA_E2E_GOOGLE_BASE (honoured by unpackaged builds only).
import { createReadStream, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export const FAKE_ACCESS_TOKEN = 'e2e-access-token';

export interface FakeDriveFile {
  id: string;
  name: string;
  /** Absolute path of the bytes served for this id. */
  path: string;
}

export interface FakeGoogle {
  base: string;
  close(): Promise<void>;
  /** Requests seen on the media endpoint: status + Range header, for assertions. */
  mediaRequests: { id: string; range: string | null; status: number }[];
  revokeCalls: number;
}

function json(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(text),
  });
  res.end(text);
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', reject);
  });
}

function serveMedia(
  req: IncomingMessage,
  res: ServerResponse,
  file: FakeDriveFile,
  fake: FakeGoogle,
): void {
  const size = statSync(file.path).size;
  const header = req.headers.range ?? null;
  const record = (status: number): void => {
    fake.mediaRequests.push({ id: file.id, range: header, status });
  };
  const match = header === null ? null : /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match) {
    record(200);
    res.writeHead(200, {
      'Content-Type': 'video/mp4',
      'Content-Length': size,
      'Accept-Ranges': 'bytes',
    });
    if (req.method === 'HEAD') res.end();
    else createReadStream(file.path).pipe(res);
    return;
  }
  const first = match[1] === '' ? Math.max(0, size - Number(match[2])) : Number(match[1]);
  const last = match[1] === '' || match[2] === '' ? size - 1 : Math.min(Number(match[2]), size - 1);
  if (first > last || first >= size) {
    record(416);
    res.writeHead(416, { 'Content-Range': `bytes */${size}` });
    res.end();
    return;
  }
  record(206);
  res.writeHead(206, {
    'Content-Type': 'video/mp4',
    'Content-Length': last - first + 1,
    'Content-Range': `bytes ${first}-${last}/${size}`,
    'Accept-Ranges': 'bytes',
  });
  if (req.method === 'HEAD') res.end();
  else createReadStream(file.path, { start: first, end: last }).pipe(res);
}

export async function startFakeGoogle(files: FakeDriveFile[]): Promise<FakeGoogle> {
  const byId = new Map(files.map((file) => [file.id, file]));
  const fake: FakeGoogle = {
    base: '',
    mediaRequests: [],
    revokeCalls: 0,
    close: () => Promise.resolve(),
  };
  const server: Server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (req.method === 'GET' && url.pathname === '/auth') {
        const redirect = url.searchParams.get('redirect_uri');
        const state = url.searchParams.get('state');
        if (!redirect || !state) {
          json(res, 400, { error: 'bad_request' });
          return;
        }
        const back = new URL(redirect);
        back.searchParams.set('code', 'c1');
        back.searchParams.set('state', state);
        back.searchParams.set('picked_file_ids', files.map((file) => file.id).join(','));
        back.searchParams.set('scope', 'https://www.googleapis.com/auth/drive.file');
        res.writeHead(302, { Location: back.href });
        res.end();
        return;
      }
      if (req.method === 'POST' && url.pathname === '/token') {
        await readBody(req);
        json(res, 200, {
          access_token: FAKE_ACCESS_TOKEN,
          refresh_token: 'e2e-refresh-token',
          expires_in: 3600,
          token_type: 'Bearer',
          scope: 'https://www.googleapis.com/auth/drive.file',
        });
        return;
      }
      if (req.method === 'POST' && url.pathname === '/revoke') {
        await readBody(req);
        fake.revokeCalls += 1;
        res.writeHead(200);
        res.end();
        return;
      }
      if (req.headers.authorization !== `Bearer ${FAKE_ACCESS_TOKEN}`) {
        json(res, 401, { error: { code: 401 } });
        return;
      }
      if (url.pathname === '/drive/v3/about') {
        json(res, 200, {
          user: { displayName: 'E2E Analyst', emailAddress: 'e2e@example.test' },
        });
        return;
      }
      const fileMatch = /^\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname);
      const file = fileMatch?.[1] ? byId.get(decodeURIComponent(fileMatch[1])) : undefined;
      if (!file) {
        json(res, 404, { error: { code: 404 } });
        return;
      }
      if (url.searchParams.get('alt') === 'media') {
        serveMedia(req, res, file, fake);
        return;
      }
      json(res, 200, {
        id: file.id,
        name: file.name,
        mimeType: 'video/mp4',
        size: String(statSync(file.path).size),
      });
      return;
    })().catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  fake.base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  fake.close = () =>
    new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => {
        resolve();
      });
    });
  return fake;
}
