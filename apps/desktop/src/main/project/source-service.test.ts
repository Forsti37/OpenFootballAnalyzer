// SPDX-License-Identifier: GPL-3.0-only
import { copyFileSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MediaInfo } from '@ofa/ipc';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeAppDatabase, openAppDatabase, type AppDatabase } from '../db/open-database';
import { JobRunner } from '../jobs/job-runner';
import type { ProbeMediaFn } from '../media/probe-media';
import { createProjectService } from './project-service';
import { createRecentProjects } from './recent-projects';
import { createSourceService, isRemoteOrDevicePath } from './source-service';

const APP_MIGRATIONS = join(__dirname, '..', 'db', 'migrations');
const PROJECT_MIGRATIONS = join(__dirname, 'migrations');
const FIXTURE = join(__dirname, '../../../test/fixtures/testsrc-5s.mp4');

/** Stub probe so unit tests do not need ffprobe on PATH (Linux CI `check` job). */
const stubProbe: ProbeMediaFn = (): Promise<MediaInfo> =>
  Promise.resolve({
    durationMs: 5000,
    fps: { num: 25, den: 1 },
    width: 320,
    height: 240,
    videoCodec: 'h264',
    audioCodec: 'aac',
  });

describe('sourceService', () => {
  let root: string;
  let appDb: AppDatabase;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'ofa-source-'));
    appDb = openAppDatabase(join(root, 'app.sqlite'), APP_MIGRATIONS);
  });

  afterEach(() => {
    closeAppDatabase(appDb);
    rmSync(root, { recursive: true, force: true });
  });

  it('copies the fixture into media/, probes it, and lists a video_sources row', async () => {
    if (!existsSync(FIXTURE)) return;

    const recent = createRecentProjects(appDb);
    const projects = createProjectService({
      migrationsFolder: PROJECT_MIGRATIONS,
      recent,
      instance: {
        instanceId: 'test',
        host: 'host',
        user: 'user',
        pid: process.pid,
        appVersion: '0.0.0',
      },
      isProcessAlive: () => false,
    });
    const created = projects.create(root, 'Import Test');
    expect(created.ok).toBe(true);

    const jobs = new JobRunner();
    const sources = createSourceService({
      projects,
      jobs,
      resolveFfprobePath: () => 'ffprobe',
      probeMedia: stubProbe,
    });

    const result = await sources.importFile({
      absolutePath: FIXTURE,
      copyIntoProject: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok || result.result.kind !== 'job') throw new Error('expected job');
    const jobId = result.result.jobId;

    await new Promise<void>((resolve, reject) => {
      const off = jobs.onProgress((event) => {
        if (event.jobId !== jobId) return;
        if (event.status === 'succeeded') {
          off();
          resolve();
        } else if (event.status === 'failed' || event.status === 'cancelled') {
          off();
          reject(new Error(event.error ?? event.status));
        }
      });
    });

    const list = sources.list();
    expect(list).toHaveLength(1);
    expect(list[0]?.copied).toBe(true);
    expect(list[0]?.durationMs).toBe(5000);
    expect(list[0]?.fps).toEqual({ num: 25, den: 1 });
    expect(list[0]?.codecWarning).toBe(false);
    expect(list[0]?.mediaUrl).toMatch(/^ofa-media:\/\//);
    expect(list[0]?.mediaUrl).toContain('/media/');

    projects.close();
  }, 30_000);

  it('links without copy when copyIntoProject is false', async () => {
    if (!existsSync(FIXTURE)) return;

    const recent = createRecentProjects(appDb);
    const projects = createProjectService({
      migrationsFolder: PROJECT_MIGRATIONS,
      recent,
      instance: {
        instanceId: 'test',
        host: 'host',
        user: 'user',
        pid: process.pid,
        appVersion: '0.0.0',
      },
      isProcessAlive: () => false,
    });
    expect(projects.create(root, 'Link Test').ok).toBe(true);

    const outside = join(root, 'outside.mp4');
    copyFileSync(FIXTURE, outside);

    const sources = createSourceService({
      projects,
      jobs: new JobRunner(),
      resolveFfprobePath: () => 'ffprobe',
      probeMedia: stubProbe,
    });
    const result = await sources.importFile({
      absolutePath: outside,
      copyIntoProject: false,
    });
    expect(result.ok).toBe(true);
    if (!result.ok || result.result.kind !== 'source') throw new Error('expected source');
    expect(result.result.source.copied).toBe(false);
    expect(result.result.source.mediaUrl).toContain('/external/');
    expect(sources.list()).toHaveLength(1);
    projects.close();
  }, 30_000);

  it('rejects import without an open project', async () => {
    const recent = createRecentProjects(appDb);
    const projects = createProjectService({
      migrationsFolder: PROJECT_MIGRATIONS,
      recent,
      instance: {
        instanceId: 'test',
        host: 'host',
        user: 'user',
        pid: process.pid,
        appVersion: '0.0.0',
      },
      isProcessAlive: () => false,
    });
    const sources = createSourceService({
      projects,
      jobs: new JobRunner(),
      resolveFfprobePath: () => 'ffprobe',
      probeMedia: stubProbe,
    });
    const result = await sources.importFile({
      absolutePath: FIXTURE,
      copyIntoProject: true,
    });
    expect(result).toEqual({ ok: false, error: 'no_project' });
  });

  it('copies nothing into media/ when the source cannot be probed', async () => {
    const projects = createProjectService({
      migrationsFolder: PROJECT_MIGRATIONS,
      recent: createRecentProjects(appDb),
      instance: {
        instanceId: 'test',
        host: 'host',
        user: 'user',
        pid: process.pid,
        appVersion: '0',
      },
      isProcessAlive: () => false,
    });
    const created = projects.create(root, 'Probe Fail');
    if (!created.ok) throw new Error('project not created');
    const jobs = new JobRunner();
    const sources = createSourceService({
      projects,
      jobs,
      resolveFfprobePath: () => 'ffprobe',
      probeMedia: () => Promise.reject(new Error('not a video')),
    });

    const result = await sources.importFile({ absolutePath: FIXTURE, copyIntoProject: true });
    if (!result.ok || result.result.kind !== 'job') throw new Error('expected job');
    const jobId = result.result.jobId;
    const status = await new Promise<string>((resolve) => {
      const off = jobs.onProgress((event) => {
        if (event.jobId !== jobId || event.status === 'running' || event.status === 'queued')
          return;
        off();
        resolve(event.status);
      });
    });

    expect(status).toBe('failed');
    expect(readdirSync(join(created.project.path, 'media'))).toEqual([]);
    expect(sources.list()).toEqual([]);
    projects.close();
  });
});

describe('isRemoteOrDevicePath', () => {
  it('flags UNC and device paths, not local ones', () => {
    expect(isRemoteOrDevicePath('\\\\server\\share\\match.mp4')).toBe(true);
    expect(isRemoteOrDevicePath('//server/share/match.mp4')).toBe(true);
    expect(isRemoteOrDevicePath('\\\\?\\C:\\match.mp4')).toBe(true);
    expect(isRemoteOrDevicePath('\\\\.\\PhysicalDrive0')).toBe(true);
    expect(isRemoteOrDevicePath('C:\\Videos\\match.mp4')).toBe(false);
    expect(isRemoteOrDevicePath('/home/analyst/match.mp4')).toBe(false);
  });
});
