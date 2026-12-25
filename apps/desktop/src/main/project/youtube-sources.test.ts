// SPDX-License-Identifier: GPL-3.0-only
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeAppDatabase, openAppDatabase, type AppDatabase } from '../db/open-database';
import { JobRunner } from '../jobs/job-runner';
import { createProjectService, type ProjectService } from './project-service';
import { createRecentProjects } from './recent-projects';
import { createSourceService } from './source-service';

const APP_MIGRATIONS = join(__dirname, '..', 'db', 'migrations');
const PROJECT_MIGRATIONS = join(__dirname, 'migrations');
const FIXTURE = join(__dirname, '../../../test/fixtures/testsrc-5s.mp4');

function waitJob(jobs: JobRunner, jobId: string): Promise<string> {
  return new Promise((resolve) => {
    const off = jobs.onProgress((e) => {
      if (e.jobId !== jobId || e.status === 'running' || e.status === 'queued') return;
      off();
      resolve(e.status);
    });
  });
}

describe('youtube sources', () => {
  let root: string;
  let appDb: AppDatabase;
  let projects: ProjectService;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'ofa-yt-'));
    appDb = openAppDatabase(join(root, 'app.sqlite'), APP_MIGRATIONS);
    projects = createProjectService({
      migrationsFolder: PROJECT_MIGRATIONS,
      recent: createRecentProjects(appDb),
      instance: { instanceId: 't', host: 'h', user: 'u', pid: process.pid, appVersion: '0' },
      isProcessAlive: () => false,
    });
  });
  afterEach(() => {
    projects.close();
    closeAppDatabase(appDb);
    rmSync(root, { recursive: true, force: true });
  });

  const service = (jobs = new JobRunner(), ytdlp?: string, probeFails = false) =>
    createSourceService({
      projects,
      jobs,
      resolveFfprobePath: () => 'ffprobe',
      youtubeEmbed: { isPackaged: true },
      probeMedia: () =>
        probeFails
          ? Promise.reject(new Error('probe failed'))
          : Promise.resolve({
              durationMs: 5000,
              fps: { num: 25, den: 1 },
              width: 1280,
              height: 720,
              videoCodec: 'h264',
              audioCodec: 'aac',
            }),
      ...(ytdlp
        ? { resolveYtdlpPath: () => ytdlp, resolveFfmpegDir: () => join(root, 'ffmpeg') }
        : {}),
    });

  it('adds a validated id as a streaming YouTube source and rejects junk', () => {
    expect(projects.create(root, 'YT').ok).toBe(true);
    const sources = service();
    expect(sources.addYoutube('not-an-id')).toEqual({ ok: false, error: 'invalid' });
    const added = sources.addYoutube('dQw4w9wgGcQ');
    expect(added.ok).toBe(true);
    if (!added.ok) throw new Error('add');
    expect(added.source.streaming).toBe(true);
    expect(added.source.origin).toEqual({ kind: 'youtube', videoId: 'dQw4w9wgGcQ' });
    expect(added.source.mediaUrl).toContain('youtube-nocookie.com/embed/dQw4w9wgGcQ');
    expect(added.source.copied).toBe(false);
  });

  it('stores player duration once', () => {
    expect(projects.create(root, 'YT').ok).toBe(true);
    const sources = service();
    const added = sources.addYoutube('dQw4w9wgGcQ');
    if (!added.ok) throw new Error('add');
    expect(sources.setRemoteMeta({ sourceId: added.source.id, durationMs: 5000 })).toEqual({
      ok: true,
    });
    expect(sources.list()[0]?.durationMs).toBe(5000);
    expect(sources.setRemoteMeta({ sourceId: added.source.id, durationMs: 6000 })).toEqual({
      ok: false,
      error: 'already_set',
    });
  });

  it('downloads with a fake yt-dlp script and keeps the YouTube origin', async () => {
    const created = projects.create(root, 'YT');
    if (!created.ok) throw new Error('create');
    const fake = join(root, 'fake-ytdlp.mjs');
    writeFileSync(
      fake,
      `import { copyFileSync, writeFileSync } from 'node:fs';
const args = process.argv.slice(2);
const output = args[args.indexOf('-o') + 1];
writeFileSync(${JSON.stringify(join(root, 'output.txt'))}, output);
copyFileSync(${JSON.stringify(FIXTURE)}, output);
console.log('download: 100.0%');
`,
    );
    const jobs = new JobRunner();
    const sources = service(jobs, fake);
    const added = sources.addYoutube('dQw4w9wgGcQ');
    if (!added.ok) throw new Error('add');
    const started = sources.startDownload({
      sourceId: added.source.id,
      drive: {
        getFile: () => Promise.reject(new Error('no drive')),
        fetchMedia: () => Promise.reject(new Error('no drive')),
      },
    });
    if (!started.ok) throw new Error(`start ${started.error}`);
    expect(await waitJob(jobs, started.jobId)).toBe('succeeded');
    const [dto] = sources.list();
    expect(dto?.copied).toBe(true);
    expect(dto?.streaming).toBe(false);
    expect(dto?.origin).toEqual({ kind: 'youtube', videoId: 'dQw4w9wgGcQ' });
    const mediaNames = readdirSync(join(created.project.path, 'media'));
    expect(mediaNames.some((name) => name.endsWith('.mp4') && !name.includes('.ytdl.'))).toBe(true);
    // yt-dlp follows links: a name that can be guessed could be planted in a synced project.
    expect(basename(readFileSync(join(root, 'output.txt'), 'utf8'))).toMatch(
      /^[0-9A-Z]{26}\.ytdl\.mp4$/,
    );
    expect(mediaNames.some((name) => name.includes('.ytdl.') || name.endsWith('.part'))).toBe(
      false,
    );
  });

  it('removes the downloaded file again when probing it fails', async () => {
    const created = projects.create(root, 'YT');
    if (!created.ok) throw new Error('create');
    const fake = join(root, 'fake-ytdlp.mjs');
    writeFileSync(
      fake,
      `import { copyFileSync } from 'node:fs';
const args = process.argv.slice(2);
copyFileSync(${JSON.stringify(FIXTURE)}, args[args.indexOf('-o') + 1]);
`,
    );
    const jobs = new JobRunner();
    const sources = service(jobs, fake, true);
    const added = sources.addYoutube('dQw4w9wgGcQ');
    if (!added.ok) throw new Error('add');
    const started = sources.startDownload({
      sourceId: added.source.id,
      drive: {
        getFile: () => Promise.reject(new Error('no drive')),
        fetchMedia: () => Promise.reject(new Error('no drive')),
      },
    });
    if (!started.ok) throw new Error(`start ${started.error}`);
    expect(await waitJob(jobs, started.jobId)).toBe('failed');
    expect(sources.list()[0]?.copied).toBe(false);
    // No orphaned multi-GB file without a source row.
    expect(readdirSync(join(created.project.path, 'media'))).toEqual([]);
  });

  it('stores the per-project rights skip flag', () => {
    expect(projects.create(root, 'YT').ok).toBe(true);
    const sources = service();
    expect(sources.youtubeRightsSkip()).toBe(false);
    expect(sources.setYoutubeRightsSkip(true)).toBe(true);
    expect(sources.youtubeRightsSkip()).toBe(true);
  });
});
