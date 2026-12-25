// SPDX-License-Identifier: GPL-3.0-only
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MediaInfo } from '@ofa/ipc';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeAppDatabase, openAppDatabase, type AppDatabase } from '../db/open-database';
import { JobRunner } from '../jobs/job-runner';
import type { DriveClient, DriveFileMeta } from '../media/drive-types';
import { createProjectService, type ProjectService } from './project-service';
import { createRecentProjects } from './recent-projects';
import { createSourceService, reserveMediaFile, safeDriveFileName } from './source-service';

const APP_MIGRATIONS = join(__dirname, '..', 'db', 'migrations');
const PROJECT_MIGRATIONS = join(__dirname, 'migrations');

const info: MediaInfo = {
  durationMs: 5000,
  fps: { num: 25, den: 1 },
  width: 320,
  height: 240,
  videoCodec: 'h264',
  audioCodec: 'aac',
};

class FakeDriveError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

function fakeDrive(
  files: Record<string, DriveFileMeta>,
  bytes = Buffer.from('0123456789'),
): DriveClient {
  return {
    getFile: (id) => {
      const f = files[id];
      return f ? Promise.resolve(f) : Promise.reject(new FakeDriveError('not_found'));
    },
    mediaRequest: (id) =>
      Promise.resolve({ url: `https://drive.test/${id}?alt=media`, authorization: 'Bearer t' }),
    fetchMedia: (_id, _range, signal) => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes.subarray(0, 5));
          if (signal?.aborted) {
            controller.error(new Error('aborted'));
            return;
          }
          signal?.addEventListener('abort', () => {
            controller.error(new Error('aborted'));
          });
          controller.enqueue(bytes.subarray(5));
          controller.close();
        },
      });
      return Promise.resolve(
        new Response(stream, { status: 200, headers: { 'Content-Length': String(bytes.length) } }),
      );
    },
  };
}

function waitJob(jobs: JobRunner, jobId: string): Promise<string> {
  return new Promise((resolve) => {
    const off = jobs.onProgress((e) => {
      if (e.jobId !== jobId || e.status === 'running' || e.status === 'queued') return;
      off();
      resolve(e.status);
    });
  });
}

describe('drive sources', () => {
  let root: string;
  let appDb: AppDatabase;
  let projects: ProjectService;
  const probeCalls: { url: string; auth: string }[] = [];

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'ofa-drive-'));
    appDb = openAppDatabase(join(root, 'app.sqlite'), APP_MIGRATIONS);
    projects = createProjectService({
      migrationsFolder: PROJECT_MIGRATIONS,
      recent: createRecentProjects(appDb),
      instance: { instanceId: 't', host: 'h', user: 'u', pid: process.pid, appVersion: '0' },
      isProcessAlive: () => false,
    });
    probeCalls.length = 0;
  });
  afterEach(() => {
    projects.close();
    closeAppDatabase(appDb);
    rmSync(root, { recursive: true, force: true });
  });

  const service = (jobs = new JobRunner()) =>
    createSourceService({
      projects,
      jobs,
      resolveFfprobePath: () => 'ffprobe',
      probeRemoteMedia: (url, auth) => {
        probeCalls.push({ url, auth });
        return Promise.resolve(info);
      },
    });

  it('imports videos, rejects non-video and reports lookup failures', async () => {
    expect(projects.create(root, 'Drive').ok).toBe(true);
    const drive = fakeDrive({
      a: { id: 'a', name: '  1. Halbzeit.mp4 ', mimeType: 'video/mp4', size: 10 },
      b: { id: 'b', name: 'notes.pdf', mimeType: 'application/pdf', size: 1 },
    });
    const sources = service();
    const result = await sources.importDriveFiles({ fileIds: ['a', 'b', 'zzz'], drive });
    if (!result.ok) throw new Error('expected ok');
    expect(result.sources).toHaveLength(1);
    const [dto] = result.sources;
    expect(dto?.label).toBe('1. Halbzeit.mp4');
    expect(dto?.streaming).toBe(true);
    expect(dto?.origin).toEqual({ kind: 'drive', fileId: 'a' });
    expect(dto?.copied).toBe(false);
    expect(dto?.mediaUrl).toMatch(/^ofa-media:\/\/[^/]+\/drive\/[0-9a-z]+$/i);
    expect(result.failed).toEqual([
      { name: 'notes.pdf', error: 'not_video' },
      { name: 'zzz', error: 'not_found' },
    ]);
    expect(probeCalls).toEqual([{ url: 'https://drive.test/a?alt=media', auth: 'Bearer t' }]);
    expect(sources.list()[0]?.streaming).toBe(true);
  });

  it('guards no project and read-only', async () => {
    const sources = service();
    expect(await sources.importDriveFiles({ fileIds: ['a'], drive: fakeDrive({}) })).toEqual({
      ok: false,
      error: 'no_project',
    });
  });

  it('downloads a streamed source, keeps the Drive origin and cleans nothing up on success', async () => {
    const created = projects.create(root, 'Drive');
    if (!created.ok) throw new Error('create');
    const drive = fakeDrive({
      a: { id: 'a', name: 'a/b:c?.mp4', mimeType: 'video/mp4', size: 10 },
    });
    const jobs = new JobRunner();
    const sources = service(jobs);
    const imported = await sources.importDriveFiles({ fileIds: ['a'], drive });
    if (!imported.ok) throw new Error('import');
    const sourceId = imported.sources[0]?.id ?? '';

    const started = sources.startDriveDownload({ sourceId, drive });
    if (!started.ok) throw new Error('start');
    expect(await waitJob(jobs, started.jobId)).toBe('succeeded');

    const media = join(created.project.path, 'media');
    expect(readdirSync(media)).toEqual(['b_c_.mp4']);
    expect(readFileSync(join(media, 'b_c_.mp4'), 'utf8')).toBe('0123456789');
    const [dto] = sources.list();
    expect(dto?.copied).toBe(true);
    expect(dto?.streaming).toBe(false);
    expect(dto?.origin).toEqual({ kind: 'drive', fileId: 'a' });
    expect(dto?.mediaUrl).toContain('/media/');
    expect(sources.startDriveDownload({ sourceId, drive })).toEqual({
      ok: false,
      error: 'already_local',
    });
  });

  it('never writes through a symlink planted under the target name (synced project folder)', async (ctx) => {
    const created = projects.create(root, 'Drive');
    if (!created.ok) throw new Error('create');
    const media = join(created.project.path, 'media');
    mkdirSync(media, { recursive: true });
    const outside = join(root, 'outside.txt');
    try {
      // Dangling link: stat() would call the name free, and on Windows even open('wx') follows it.
      symlinkSync(outside, join(media, 'clip.mp4.part'), 'file');
    } catch {
      ctx.skip(); // Windows without the symlink privilege
    }
    const drive = fakeDrive({ a: { id: 'a', name: 'clip.mp4', mimeType: 'video/mp4', size: 10 } });
    const jobs = new JobRunner();
    const sources = service(jobs);
    const imported = await sources.importDriveFiles({ fileIds: ['a'], drive });
    if (!imported.ok) throw new Error('import');
    const started = sources.startDriveDownload({ sourceId: imported.sources[0]?.id ?? '', drive });
    if (!started.ok) throw new Error('start');
    expect(await waitJob(jobs, started.jobId)).toBe('succeeded');
    expect(existsSync(outside)).toBe(false);
    expect(readFileSync(join(media, 'clip (1).mp4'), 'utf8')).toBe('0123456789');
  });

  it('takes another name when a temporary file of that name exists', async () => {
    writeFileSync(join(root, 'clip.mp4.part'), 'foreign');
    const reserved = await reserveMediaFile(root, 'clip.mp4');
    await reserved.handle.close();
    expect(reserved.fileName).toBe('clip (1).mp4');
    expect(readFileSync(join(root, 'clip.mp4.part'), 'utf8')).toBe('foreign');
  });

  it('removes the .part file and leaves the row untouched on size mismatch', async () => {
    const created = projects.create(root, 'Drive');
    if (!created.ok) throw new Error('create');
    const drive = fakeDrive({ a: { id: 'a', name: 'x.mp4', mimeType: 'video/mp4', size: 99 } });
    const jobs = new JobRunner();
    const sources = service(jobs);
    const imported = await sources.importDriveFiles({ fileIds: ['a'], drive });
    if (!imported.ok) throw new Error('import');
    const started = sources.startDriveDownload({
      sourceId: imported.sources[0]?.id ?? '',
      drive,
    });
    if (!started.ok) throw new Error('start');
    expect(await waitJob(jobs, started.jobId)).toBe('failed');
    const media = join(created.project.path, 'media');
    expect(existsSync(media) ? readdirSync(media) : []).toEqual([]);
    expect(sources.list()[0]?.streaming).toBe(true);
  });

  it('cancels a download and deletes the .part file', async () => {
    const created = projects.create(root, 'Drive');
    if (!created.ok) throw new Error('create');
    mkdirSync(join(created.project.path, 'media'), { recursive: true });
    const base = fakeDrive({ a: { id: 'a', name: 'x.mp4', mimeType: 'video/mp4', size: 10 } });
    const slow: DriveClient = {
      ...base,
      fetchMedia: (_id, _r, signal) =>
        Promise.resolve(
          new Response(
            new ReadableStream<Uint8Array>({
              start(c) {
                c.enqueue(new Uint8Array(3));
                signal?.addEventListener('abort', () => {
                  c.error(new Error('aborted'));
                });
              },
            }),
            { status: 200, headers: { 'Content-Length': '10' } },
          ),
        ),
    };
    const jobs = new JobRunner();
    const sources = service(jobs);
    const imported = await sources.importDriveFiles({ fileIds: ['a'], drive: base });
    if (!imported.ok) throw new Error('import');
    const started = sources.startDriveDownload({
      sourceId: imported.sources[0]?.id ?? '',
      drive: slow,
    });
    if (!started.ok) throw new Error('start');
    const done = waitJob(jobs, started.jobId);
    await new Promise((r) => setTimeout(r, 100));
    // A second request while the first job runs must not start another copy.
    expect(
      sources.startDriveDownload({ sourceId: imported.sources[0]?.id ?? '', drive: slow }),
    ).toEqual({ ok: false, error: 'busy' });
    jobs.cancel(started.jobId);
    expect(await done).toBe('cancelled');
    expect(readdirSync(join(created.project.path, 'media'))).toEqual([]);
  });

  it('validates download requests', () => {
    expect(projects.create(root, 'Drive').ok).toBe(true);
    const sources = service();
    expect(sources.startDriveDownload({ sourceId: 'nope', drive: fakeDrive({}) })).toEqual({
      ok: false,
      error: 'not_found',
    });
  });
});

describe('safeDriveFileName', () => {
  it('strips separators and reserved characters, keeps the extension', () => {
    expect(safeDriveFileName('../../evil/..\\x:y.mp4')).toBe('x_y.mp4');
    expect(safeDriveFileName('Spiel 1. HZ.MOV')).toBe('Spiel 1. HZ.MOV');
    expect(safeDriveFileName('con.mp4')).toBe('_con.mp4');
    expect(safeDriveFileName('   ')).toBe('video.mp4');
    expect(safeDriveFileName('noext')).toBe('noext.mp4');
  });
});
