// SPDX-License-Identifier: GPL-3.0-only
// Test-only: a real LIVE HLS event stream (bundled ffmpeg testsrc, `-re`) behind a local HTTP
// server, so the live recorder sees what a club web stream would deliver.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const repoRoot = join(__dirname, '..', '..', '..');
export const bundledFfmpeg = join(
  repoRoot,
  'vendor',
  'ffmpeg',
  process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg',
);

/** Secret-looking path segment, so tests can check it never lands on disk. */
export const FAKE_LIVE_PATH_TOKEN = 'SECRETPATHTOKEN';

export interface FakeLiveHls {
  /** http://127.0.0.1:<port>/hls/<PATH_TOKEN>/index.m3u8 (the path carries a token on purpose). */
  url: string;
  /** Network loss: open connections are destroyed, new ones refused; the stream goes on. */
  goOffline: () => Promise<void>;
  /** Serve the same URL again. */
  goOnline: () => Promise<void>;
  close: () => Promise<void>;
}

const CONTENT_TYPES: Record<string, string> = {
  '.m3u8': 'application/vnd.apple.mpegurl',
  '.ts': 'video/mp2t',
};

export function killTree(child: ChildProcess): void {
  if (child.pid === undefined || child.exitCode !== null) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
  } else {
    child.kill('SIGKILL');
  }
}

function segmentCount(dir: string): number {
  return existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.ts')).length : 0;
}

/** `video`: a file to repeat instead of the test card (pictures for the guide). */
export async function startFakeLiveHls(video?: string): Promise<FakeLiveHls> {
  if (!existsSync(bundledFfmpeg)) {
    throw new Error(`Bundled ffmpeg missing (${bundledFfmpeg}); run pnpm ffmpeg:fetch`);
  }
  const dir = mkdtempSync(join(tmpdir(), 'ofa-e2e-live-'));
  const ffmpeg = spawn(
    bundledFfmpeg,
    [
      '-hide_banner',
      '-loglevel',
      'error',
      ...(video === undefined
        ? ['-re', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=25']
        : ['-stream_loop', '-1', '-re', '-i', video]),
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:sample_rate=44100',
      '-c:v',
      'libx264',
      '-profile:v',
      'baseline',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-g',
      '50',
      '-c:a',
      'aac',
      '-f',
      'hls',
      '-hls_time',
      '1',
      '-hls_list_size',
      '0',
      '-hls_playlist_type',
      'event',
      '-hls_segment_filename',
      join(dir, 'seg%05d.ts'),
      join(dir, 'index.m3u8'),
    ],
    { stdio: 'ignore', windowsHide: true },
  );

  const server: Server = createServer((req, res) => {
    const prefix = `/hls/${FAKE_LIVE_PATH_TOKEN}/`;
    const path = (req.url ?? '').split('?')[0] ?? '';
    const name = path.startsWith(prefix) ? path.slice(prefix.length) : '';
    // Flat directory only: no traversal.
    if (!/^[\w.-]+$/.test(name) || !existsSync(join(dir, name))) {
      res.writeHead(404).end();
      return;
    }
    const ext = name.slice(name.lastIndexOf('.'));
    res.writeHead(200, {
      'content-type': CONTENT_TYPES[ext] ?? 'application/octet-stream',
      'cache-control': 'no-store',
    });
    res.end(readFileSync(join(dir, name)));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;

  const goOffline = async (): Promise<void> => {
    if (!server.listening) return;
    const closed = new Promise<void>((resolve) =>
      server.close(() => {
        resolve();
      }),
    );
    server.closeAllConnections();
    await closed;
  };
  const goOnline = async (): Promise<void> => {
    if (server.listening) return;
    await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  };

  const close = async (): Promise<void> => {
    killTree(ffmpeg);
    await goOffline();
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // Windows may hold the last segment briefly; the temp dir is disposable.
    }
  };

  const deadline = Date.now() + 30_000;
  while (segmentCount(dir) < 2) {
    if (ffmpeg.exitCode !== null || Date.now() > deadline) {
      await close();
      throw new Error('fake live HLS: ffmpeg did not produce 2 segments');
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  const url = `http://127.0.0.1:${String(port)}/hls/${FAKE_LIVE_PATH_TOKEN}/index.m3u8`;
  return { url, goOffline, goOnline, close };
}

export interface FakeLiveHlsVariants {
  /** Bytes of a flat file of the live output (master.m3u8, v0.m3u8, segments), or null. */
  read: (name: string) => Buffer | null;
  contentType: (name: string) => string;
  close: () => Promise<void>;
}

/**
 * Two-variant live HLS (640x360 and 320x180) with a master playlist, written by one ffmpeg
 * process. The caller serves the files itself (see fake-club-site.ts). Names: master.m3u8,
 * v0.m3u8 (high), v1.m3u8 (low), v<N>_seg<NNNNN>.ts.
 */
export async function startFakeLiveHlsVariants(): Promise<FakeLiveHlsVariants> {
  if (!existsSync(bundledFfmpeg)) {
    throw new Error(`Bundled ffmpeg missing (${bundledFfmpeg}); run pnpm ffmpeg:fetch`);
  }
  const dir = mkdtempSync(join(tmpdir(), 'ofa-e2e-live2-'));
  const ffmpeg = spawn(
    bundledFfmpeg,
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-re',
      '-f',
      'lavfi',
      '-i',
      'testsrc=size=640x360:rate=25',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:sample_rate=44100',
      '-filter_complex',
      '[0:v]split=2[a][b];[b]scale=320:180[lo]',
      '-map',
      '[a]',
      '-map',
      '1:a',
      '-map',
      '[lo]',
      '-map',
      '1:a',
      '-c:v',
      'libx264',
      '-profile:v',
      'baseline',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-g',
      '50',
      '-b:v:0',
      '800k',
      '-b:v:1',
      '300k',
      '-c:a',
      'aac',
      '-f',
      'hls',
      '-hls_time',
      '1',
      '-hls_list_size',
      '0',
      '-hls_playlist_type',
      'event',
      '-var_stream_map',
      'v:0,a:0 v:1,a:1',
      '-master_pl_name',
      'master.m3u8',
      '-hls_segment_filename',
      join(dir, 'v%v_seg%05d.ts'),
      join(dir, 'v%v.m3u8'),
    ],
    { stdio: 'ignore', windowsHide: true },
  );

  const close = (): Promise<void> => {
    killTree(ffmpeg);
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // Windows may hold the last segment briefly; the temp dir is disposable.
    }
    return Promise.resolve();
  };

  const deadline = Date.now() + 30_000;
  const ready = (): boolean =>
    existsSync(dir) &&
    readdirSync(dir).filter((n) => /^v0_seg\d+\.ts$/.test(n)).length >= 2 &&
    readdirSync(dir).filter((n) => /^v1_seg\d+\.ts$/.test(n)).length >= 2;
  while (!ready()) {
    if (ffmpeg.exitCode !== null || Date.now() > deadline) {
      await close();
      throw new Error('fake live HLS variants: ffmpeg did not produce 2 segments per variant');
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return {
    read: (name) =>
      /^[\w.-]+$/.test(name) && existsSync(join(dir, name)) ? readFileSync(join(dir, name)) : null,
    contentType: (name) =>
      CONTENT_TYPES[name.slice(name.lastIndexOf('.'))] ?? 'application/octet-stream',
    close,
  };
}
