// SPDX-License-Identifier: GPL-3.0-only
import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
  openSync,
  closeSync,
  renameSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeAppDatabase, openAppDatabase, type AppDatabase } from '../db/open-database';
import { liveRecordings, recordingGaps, videoSources } from '../project/project-schema';
import { JobRunner } from '../jobs/job-runner';
import { createProjectService, type ProjectService } from '../project/project-service';
import { createRecentProjects } from '../project/recent-projects';
import { createSourceService, safeDriveFileName } from '../project/source-service';
import { createLiveService, type LiveService } from './live-service';
import type { LiveSourceState } from './live-source-check';
import { createStreamSecretStore, type StreamSecretStore } from './stream-secret-store';
import type { CaptureHandlers, CaptureSession } from './window-capture-host';

const APP_MIGRATIONS = join(__dirname, '..', 'db', 'migrations');
const PROJECT_MIGRATIONS = join(__dirname, '..', 'project', 'migrations');
const FIXTURE = join(__dirname, '../../../test/fixtures/testsrc-5s.mp4');
const FAKE = join(__dirname, 'fake-ffmpeg.mjs');
const URL_SECRET = 'https://user:pw@cdn.example.com/live/index.m3u8?token=TOPSECRET123';
const BIG = 50 * 1024 ** 3;

const videoProbe = {
  streams: [
    { codec_type: 'video', codec_name: 'h264', width: 1920, height: 1080, r_frame_rate: '25/1' },
    { codec_type: 'audio', codec_name: 'aac' },
  ],
};

async function until(check: () => boolean | Promise<boolean>, what: string): Promise<void> {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`timeout waiting for ${what}`);
}

const jobDone = async (jobs: JobRunner, id: string): Promise<string> => {
  await until(() => {
    const status = jobs.get(id)?.status;
    return status !== undefined && status !== 'queued' && status !== 'running';
  }, 'job');
  return jobs.get(id)?.status ?? 'unknown';
};

function allFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? allFiles(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}

describe('live service', () => {
  let root: string;
  let appDb: AppDatabase;
  let projects: ProjectService;
  let jobs: JobRunner;
  let secrets: StreamSecretStore;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'ofa-live-'));
    appDb = openAppDatabase(join(root, 'app.sqlite'), APP_MIGRATIONS);
    projects = createProjectService({
      migrationsFolder: PROJECT_MIGRATIONS,
      recent: createRecentProjects(appDb),
      instance: { instanceId: 't', host: 'h', user: 'u', pid: process.pid, appVersion: '0' },
      isProcessAlive: () => false,
    });
    jobs = new JobRunner();
    secrets = createStreamSecretStore({
      filePath: join(root, 'live-urls.bin'),
      cipher: {
        isEncryptionAvailable: () => false,
        encryptString: () => Buffer.alloc(0),
        decryptString: () => '',
      },
    });
    process.env.FAKE_FIXTURE = FIXTURE;
  });
  afterEach(() => {
    delete process.env.FAKE_IGNORE_Q;
    delete process.env.FAKE_FAIL;
    delete process.env.FAKE_FINALISE_FAIL;
    delete process.env.FAKE_FINALISE_HANG;
    delete process.env.FAKE_NO_SEGMENT;
    delete process.env.FAKE_PID_FILE;
    delete process.env.FAKE_DROP_FILE;
    delete process.env.FAKE_STALL;
    projects.close();
    closeAppDatabase(appDb);
    rmSync(root, { recursive: true, force: true });
  });

  const make = (extra: Partial<Parameters<typeof createLiveService>[0]> = {}): LiveService => {
    const sources = createSourceService({
      projects,
      jobs,
      resolveFfprobePath: () => 'ffprobe',
      youtubeEmbed: { isPackaged: true },
    });
    return createLiveService({
      projects,
      jobs,
      sources,
      resolveFfmpegPath: () => 'ffmpeg',
      resolveFfprobePath: () => 'ffprobe',
      secretStore: secrets,
      freeBytes: () => Promise.resolve(BIG),
      probeLive: () => Promise.resolve(videoProbe),
      checkSource: () => Promise.resolve('ended'),
      probeMedia: () =>
        Promise.resolve({
          durationMs: 5000,
          fps: { num: 25, den: 1 },
          width: 1280,
          height: 720,
          videoCodec: 'h264',
          audioCodec: 'aac',
        }),
      spawnFfmpeg: (args) =>
        spawn(process.execPath, [FAKE, ...args], { stdio: ['pipe', 'pipe', 'pipe'] }),
      stopGraceMs: 300,
      ...extra,
    });
  };

  const open = (): string => {
    const created = projects.create(root, 'Live');
    if (!created.ok) throw new Error('create');
    return created.project.path;
  };

  it('rejects invalid URLs, a missing project and a read-only project', async () => {
    const live = make();
    expect(await live.start({ url: URL_SECRET })).toEqual({ ok: false, error: 'no_project' });
    open();
    expect(await live.start({ url: 'file:///C:/x.m3u8' })).toEqual({ ok: false, error: 'invalid' });
    expect(await live.start({ url: 'https://x.example/a.mp4' })).toEqual({
      ok: false,
      error: 'invalid',
    });
  });

  it('refuses to start below the disk limit and when the stream is unreachable', async () => {
    open();
    expect(
      await make({ freeBytes: () => Promise.resolve(100) }).start({ url: URL_SECRET }),
    ).toEqual({ ok: false, error: 'disk_full' });
    expect(
      await make({ probeLive: () => Promise.reject(new Error('x')) }).start({ url: URL_SECRET }),
    ).toEqual({ ok: false, error: 'unreachable' });
    expect(
      await make({ probeLive: () => Promise.resolve({ streams: [] }) }).start({ url: URL_SECRET }),
    ).toEqual({ ok: false, error: 'unreachable' });
  });

  it('records, stops, finalises to MP4, keeps segments and deletes them on request', async () => {
    const projectPath = open();
    const live = make();
    const started = await live.start({ url: URL_SECRET });
    if (!started.ok) throw new Error(`start ${started.error}`);
    const { source } = started;
    expect(source.origin).toEqual({
      kind: 'live',
      display: 'https://***@cdn.example.com/…/index.m3u8',
    });
    expect(source.streaming).toBe(true);
    expect(source.copied).toBe(false);
    expect(source.mediaUrl).toMatch(
      /^ofa-media:\/\/[0-9a-z]+\/recordings\/[0-9A-Za-z]+\/index\.m3u8$/,
    );

    await until(async () => ((await live.status()).recordings[0]?.durationMs ?? 0) > 0, 'progress');
    const running = await live.status();
    expect(running.recordings[0]).toMatchObject({
      sourceId: source.id,
      kind: 'hls',
      state: 'recording',
      segmentsKept: false,
    });
    expect(running.lowDisk).toBe(false);
    expect(running.freeBytes).toBe(BIG);
    expect(await live.deleteSegments(source.id)).toEqual({ ok: false, error: 'not_finalized' });

    // A synced project could bring a link under this name, and ffmpeg follows links.
    const planted = join(projectPath, 'media', `${safeDriveFileName(`${source.label}.mp4`)}.remux`);
    mkdirSync(dirname(planted), { recursive: true });
    writeFileSync(planted, 'foreign');
    const stopped = await live.stop(source.id);
    if (!stopped.ok) throw new Error('stop');
    expect(await jobDone(jobs, stopped.finaliseJobId)).toBe('succeeded');
    expect(readFileSync(planted, 'utf8')).toBe('foreign');
    rmSync(planted);
    expect(await live.stop(source.id)).toEqual({ ok: false, error: 'not_recording' });

    const [dto] = createSourceService({
      projects,
      jobs,
      resolveFfprobePath: () => 'ffprobe',
    }).list();
    expect(dto?.copied).toBe(true);
    expect(dto?.streaming).toBe(false);
    expect(dto?.durationMs).toBe(5000);
    expect(dto?.mediaUrl).toMatch(/\/media\/.+\.mp4$/);
    expect(dto?.origin?.kind).toBe('live');
    const mp4 = readdirSync(join(projectPath, 'media')).filter((n) => n.endsWith('.mp4'));
    expect(mp4).toHaveLength(1);
    expect(readdirSync(join(projectPath, 'media')).some((n) => /\.(part|remux)$/.test(n))).toBe(
      false,
    );

    const done = (await live.status()).recordings[0];
    expect(done).toMatchObject({ state: 'finalized', segmentsKept: true, error: null });
    const recDir = join(projectPath, source.mediaUrl.split('/').slice(3, 5).join('/'));
    expect(existsSync(join(recDir, 'index.m3u8'))).toBe(true);
    expect(readFileSync(join(recDir, 'index.m3u8'), 'utf8')).toContain('#EXT-X-ENDLIST');

    const deleted = await live.deleteSegments(source.id);
    expect(deleted.ok && deleted.freedBytes).toBeGreaterThan(0);
    expect(existsSync(recDir)).toBe(false);
    expect((await live.status()).recordings[0]).toMatchObject({
      state: 'finalized',
      segmentsKept: false,
    });
    expect(statSync(join(projectPath, 'media', mp4[0] ?? '')).size).toBeGreaterThan(0);
  });

  it('never writes the stream URL into the project folder', async () => {
    const projectPath = open();
    const live = make();
    const started = await live.start({ url: URL_SECRET });
    if (!started.ok) throw new Error('start');
    await until(async () => ((await live.status()).recordings[0]?.durationMs ?? 0) > 0, 'progress');
    const stopped = await live.stop(started.source.id);
    if (!stopped.ok) throw new Error('stop');
    await jobDone(jobs, stopped.finaliseJobId);
    projects.close();
    for (const file of allFiles(projectPath)) {
      const text = readFileSync(file).toString('latin1');
      expect(text, file).not.toContain('TOPSECRET123');
      expect(text, file).not.toContain('user:pw');
    }
  });

  it('records a web stream with headers: probe + secret store get them, project folder never', async () => {
    const projectPath = open();
    const seen: unknown[] = [];
    const live = make({
      probeLive: (_kind, _url, headers) => {
        seen.push(headers);
        return Promise.resolve(videoProbe);
      },
    });
    const headers = { Cookie: 'sid=COOKIEWEB987', Referer: 'https://club.example/' };
    expect(await live.startFromWebstream({ url: 'rtsp://cam/x', headers, label: 'x' })).toEqual({
      ok: false,
      error: 'invalid',
    });
    const started = await live.startFromWebstream({
      url: 'https://cdn.example.com/live/index.m3u8?token=WEBTOKEN',
      headers,
      label: 'club.example · 1080p',
    });
    if (!started.ok) throw new Error('start');
    expect(seen).toEqual([headers]);
    expect(started.source.label).toBe('club.example · 1080p');
    await until(async () => ((await live.status()).recordings[0]?.durationMs ?? 0) > 0, 'progress');
    const stopped = await live.stop(started.source.id);
    if (!stopped.ok) throw new Error('stop');
    await jobDone(jobs, stopped.finaliseJobId);
    projects.close();
    for (const file of allFiles(projectPath)) {
      const text = readFileSync(file).toString('latin1');
      expect(text, file).not.toContain('COOKIEWEB987');
      expect(text, file).not.toContain('WEBTOKEN');
    }
  });

  it('stops gracefully and finalises when the disk runs low, flagging disk_full', async () => {
    open();
    let low = false;
    const live = make({
      diskCheckMs: 40,
      stopGraceMs: 10_000,
      freeBytes: () => Promise.resolve(low ? 10 : BIG),
    });
    const started = await live.start({ url: URL_SECRET });
    if (!started.ok) throw new Error('start');
    await until(async () => ((await live.status()).recordings[0]?.durationMs ?? 0) > 0, 'progress');
    low = true;
    await until(
      async () => (await live.status()).recordings[0]?.state === 'finalized',
      'auto finalise',
    );
    const rec = (await live.status()).recordings[0];
    expect(rec?.error).toBe('disk_full');
    expect(rec?.segmentsKept).toBe(true);
  });

  it('kills a recorder that ignores q and still finalises with an ENDLIST', async () => {
    const projectPath = open();
    process.env.FAKE_IGNORE_Q = '1';
    const live = make({ stopGraceMs: 150 });
    const started = await live.start({ url: URL_SECRET });
    if (!started.ok) throw new Error('start');
    await until(async () => ((await live.status()).recordings[0]?.durationMs ?? 0) > 0, 'progress');
    const stopped = await live.stop(started.source.id);
    if (!stopped.ok) throw new Error('stop');
    expect(await jobDone(jobs, stopped.finaliseJobId)).toBe('succeeded');
    const dirs = readdirSync(join(projectPath, 'recordings'));
    expect(
      readFileSync(join(projectPath, 'recordings', dirs[0] ?? '', 'index.m3u8'), 'utf8'),
    ).toContain('#EXT-X-ENDLIST');
  });

  it('marks a recorder that dies before any media as failed/unreachable', async () => {
    open();
    process.env.FAKE_FAIL = '1';
    const live = make();
    const started = await live.start({ url: URL_SECRET });
    if (!started.ok) throw new Error('start');
    await until(async () => (await live.status()).recordings[0]?.state === 'failed', 'failed');
    expect((await live.status()).recordings[0]?.error).toBe('unreachable');
    await until(async () => (await secrets.get(recordingId())) === null, 'secret removed');
  });

  const recordingId = (): string => {
    const row = projects.database()?.select({ id: liveRecordings.id }).from(liveRecordings).get();
    return row?.id ?? '';
  };

  it('stop before the first segment fails the row without a finalise job or secret', async () => {
    open();
    process.env.FAKE_NO_SEGMENT = '1';
    const live = make();
    const started = await live.start({ url: URL_SECRET });
    if (!started.ok) throw new Error('start');
    const id = recordingId();
    expect(await secrets.get(id)).toBe(URL_SECRET);
    expect(await live.stop(started.source.id)).toEqual({ ok: false, error: 'not_recording' });
    expect((await live.status()).recordings[0]).toMatchObject({
      state: 'failed',
      error: 'unreachable',
    });
    expect(jobs.list().some((job) => job.type === 'live.finalise')).toBe(false);
    expect(await secrets.get(id)).toBeNull();
    expect(live.hasActive()).toBe(false);
  });

  it('is active from the first recording until the last one is saved', async () => {
    open();
    const onActiveChange = vi.fn();
    const live = make({ onActiveChange });
    const first = await live.start({ url: URL_SECRET });
    const second = await live.start({ url: URL_SECRET });
    if (!first.ok || !second.ok) throw new Error('start');
    await until(
      async () => (await live.status()).recordings.every((r) => r.durationMs > 0),
      'progress',
    );
    const firstStop = await live.stop(first.source.id);
    if (!firstStop.ok) throw new Error('stop');
    await jobDone(jobs, firstStop.finaliseJobId);
    expect(onActiveChange.mock.calls).toEqual([[true]]);
    const secondStop = await live.stop(second.source.id);
    if (!secondStop.ok) throw new Error('stop');
    // Still saving: the PC must not go to sleep yet.
    expect(onActiveChange.mock.calls).toEqual([[true]]);
    await jobDone(jobs, secondStop.finaliseJobId);
    expect(onActiveChange.mock.calls).toEqual([[true], [false]]);
  });

  it.each(['no media', 'finalise fails', 'project closed'])(
    'does not stay active after a recording that ends badly: %s',
    async (how) => {
      open();
      if (how === 'no media') process.env.FAKE_NO_SEGMENT = '1';
      if (how === 'finalise fails') process.env.FAKE_FINALISE_FAIL = '1';
      const onActiveChange = vi.fn();
      const live = make({ onActiveChange });
      const started = await live.start({ url: URL_SECRET });
      if (!started.ok) throw new Error('start');
      if (how !== 'no media') {
        await until(
          async () => ((await live.status()).recordings[0]?.durationMs ?? 0) > 0,
          'progress',
        );
      }
      if (how === 'project closed') live.onProjectClosed(projects.current()?.id ?? '');
      else await live.stop(started.source.id);
      await until(() => onActiveChange.mock.calls.length === 2, 'inactive');
      expect(onActiveChange.mock.calls).toEqual([[true], [false]]);
    },
  );

  it('removes the URL secret after a finalise failure', async () => {
    open();
    process.env.FAKE_FINALISE_FAIL = '1';
    const live = make();
    const started = await live.start({ url: URL_SECRET });
    if (!started.ok) throw new Error('start');
    await until(async () => ((await live.status()).recordings[0]?.durationMs ?? 0) > 0, 'progress');
    const stopped = await live.stop(started.source.id);
    if (!stopped.ok) throw new Error('stop');
    await jobDone(jobs, stopped.finaliseJobId);
    expect(await secrets.get(recordingId())).toBeNull();
  });

  it('keeps the address when the project is closed, so reopening can offer to continue', async () => {
    open();
    const live = make();
    const started = await live.start({ url: URL_SECRET });
    if (!started.ok) throw new Error('start');
    await until(async () => ((await live.status()).recordings[0]?.durationMs ?? 0) > 0, 'progress');
    const id = recordingId();
    live.onProjectClosed(projects.current()?.id ?? '');
    await until(() => !live.hasActive(), 'recorder gone');
    expect(await secrets.get(id)).toBe(URL_SECRET);
    expect((await live.status()).recordings[0]).toMatchObject({
      state: 'recoverable',
      canResume: true,
    });
  });

  it('keeps the playlist source and reports finalise_failed when the remux fails', async () => {
    open();
    process.env.FAKE_FINALISE_FAIL = '1';
    const live = make();
    const started = await live.start({ url: URL_SECRET });
    if (!started.ok) throw new Error('start');
    await until(async () => ((await live.status()).recordings[0]?.durationMs ?? 0) > 0, 'progress');
    const stopped = await live.stop(started.source.id);
    if (!stopped.ok) throw new Error('stop');
    expect(await jobDone(jobs, stopped.finaliseJobId)).toBe('failed');
    expect((await live.status()).recordings[0]).toMatchObject({
      state: 'failed',
      error: 'finalise_failed',
    });
    expect(await live.deleteSegments(started.source.id)).toEqual({
      ok: false,
      error: 'not_finalized',
    });
  });

  it('stopAll finalises running recordings (app quit)', async () => {
    open();
    const live = make();
    const started = await live.start({ url: URL_SECRET });
    if (!started.ok) throw new Error('start');
    await until(async () => ((await live.status()).recordings[0]?.durationMs ?? 0) > 0, 'progress');
    await live.stopAll();
    expect((await live.status()).recordings[0]?.state).toBe('finalized');
    expect(live.hasActive()).toBe(false);
  });

  it('stopAll cancels a finalise that outlives the quit budget and kills its ffmpeg', async () => {
    open();
    process.env.FAKE_FINALISE_HANG = '1';
    const pidFile = join(root, 'finalise.pid');
    process.env.FAKE_PID_FILE = pidFile;
    const live = make({ quitFinaliseTimeoutMs: 400 });
    const started = await live.start({ url: URL_SECRET });
    if (!started.ok) throw new Error('start');
    await until(async () => ((await live.status()).recordings[0]?.durationMs ?? 0) > 0, 'progress');
    const stopped = await live.stop(started.source.id);
    if (!stopped.ok) throw new Error('stop');
    await until(() => existsSync(pidFile), 'finalise ffmpeg started');
    const pid = Number(readFileSync(pidFile, 'utf8'));
    await live.stopAll();
    expect(jobs.get(stopped.finaliseJobId)?.status).toBe('cancelled');
    await until(() => {
      try {
        process.kill(pid, 0);
        return false;
      } catch {
        return true;
      }
    }, 'finalise ffmpeg killed');
    // Finished at the next start: reported as failed but the row is still `stopped`.
    const row = projects.database()?.select().from(liveRecordings).get();
    expect(row?.state).toBe('stopped');
    expect(live.hasActive()).toBe(false);
  });

  it('starts without Authorization unless the stream stays on its own host', async () => {
    open();
    const seen: unknown[] = [];
    const headers = { Authorization: 'Bearer x', Cookie: 'sid=1' };
    for (const state of ['blocked', 'offline', 'live'] as const) {
      const live = make({
        checkSource: () => Promise.resolve(state),
        probeLive: (_kind, _url, sent) => {
          seen.push(sent);
          return Promise.reject(new Error('enough'));
        },
      });
      await live.startFromWebstream({ url: URL_SECRET, headers, label: 'x' });
    }
    expect(seen).toEqual([{ Cookie: 'sid=1' }, { Cookie: 'sid=1' }, headers]);
  });

  describe('suggested angle offset (SYNC-2)', () => {
    const clock = { t: 0 };
    const rows = () => projects.database()?.select().from(videoSources).all() ?? [];
    const begin = async (live: LiveService, at: number) => {
      clock.t = at;
      const started = await live.start({ url: URL_SECRET });
      if (!started.ok) throw new Error(`start ${started.error}`);
      return started.source.id;
    };
    const offsetOf = (id: string) => rows().find((r) => r.id === id)?.offsetMs;

    it('uses the start times while the main video is being recorded', async () => {
      open();
      const live = make({ now: () => clock.t });
      const main = await begin(live, 1_000_000);
      const second = await begin(live, 1_004_000);
      expect(offsetOf(main)).toBe(0);
      expect(offsetOf(second)).toBe(4_000);
      expect(rows().map((r) => r.synced)).toEqual([false, false]);
      await live.stopAll();
    });

    it('subtracts what the main recording lost in gaps', async () => {
      open();
      const live = make({ now: () => clock.t });
      await begin(live, 1_000_000);
      const recording = projects.database()?.select().from(liveRecordings).get();
      projects
        .database()
        ?.insert(recordingGaps)
        .values({
          id: 'gap',
          recordingId: recording?.id ?? '',
          atMs: 2000,
          lostFrom: 1_002_000,
          lostUntil: 1_005_000,
        })
        .run();
      expect(offsetOf(await begin(live, 1_010_000))).toBe(7_000);
      await live.stopAll();
    });

    it('stays 0 when the main recording is finished', async () => {
      open();
      const live = make({ now: () => clock.t });
      await begin(live, 1_000_000);
      await live.stopAll();
      expect(offsetOf(await begin(live, 1_060_000))).toBe(0);
      await live.stopAll();
    });

    it('stays 0 when the main video is an imported file, even with a recording running', async () => {
      open();
      projects
        .database()
        ?.insert(videoSources)
        .values({
          id: 'file',
          label: 'Datei',
          path: 'media/match.mp4',
          copied: true,
          durationMs: 60_000,
          fpsNum: 25,
          fpsDen: 1,
          width: 1280,
          height: 720,
          videoCodec: 'h264',
          audioCodec: null,
          createdAt: 1,
        })
        .run();
      const live = make({ now: () => clock.t });
      const first = await begin(live, 1_000_000);
      const second = await begin(live, 1_004_000);
      expect([offsetOf(first), offsetOf(second)]).toEqual([0, 0]);
      await live.stopAll();
    });
  });

  describe('reconnect and recovery (LIVE-5)', () => {
    const drop = (): void => {
      writeFileSync(join(root, 'drop'), '');
    };
    /** Starts a recording whose stream can be dropped; `source` answers the reconnect checks. */
    const record = async (
      source: { state: LiveSourceState },
      extra: Parameters<typeof make>[0] = {},
    ) => {
      process.env.FAKE_DROP_FILE = join(root, 'drop');
      const live = make({
        checkSource: () => Promise.resolve(source.state),
        reconnectDelayMs: () => 20,
        ...extra,
      });
      const started = await live.start({ url: URL_SECRET });
      if (!started.ok) throw new Error('start');
      const first = async () => (await live.status()).recordings[0];
      const reach = (state: string) => until(async () => (await first())?.state === state, state);
      await until(async () => ((await first())?.durationMs ?? 0) > 0, 'media');
      return { live, sourceId: started.source.id, first, reach };
    };
    const playlist = (path: string): string =>
      readFileSync(allFiles(path).find((f) => f.endsWith('index.m3u8')) ?? '', 'utf8');

    it('continues the same recording after a drop and stores one closed gap', async () => {
      const path = open();
      const source: { state: LiveSourceState } = { state: 'offline' };
      const { live, sourceId, first, reach } = await record(source);
      drop();
      await reach('reconnecting');
      const lost = await first();
      expect(lost?.reconnectSince).toEqual(expect.any(Number));
      expect(lost?.gaps).toEqual([{ atMs: 2000, lostMs: null }]);
      // Players stop reloading for good when they see it.
      expect(playlist(path)).not.toContain('ENDLIST');
      source.state = 'live';
      await reach('recording');
      const back = await first();
      expect(back?.gaps).toHaveLength(1);
      expect(back?.gaps[0]?.lostMs).toBeGreaterThanOrEqual(0);
      expect(back?.durationMs).toBeGreaterThan(2000);
      expect(back?.reconnectSince).toBeNull();
      const stopped = await live.stop(sourceId);
      if (!stopped.ok) throw new Error(stopped.error);
      expect(await jobDone(jobs, stopped.finaliseJobId)).toBe('succeeded');
      expect(await first()).toMatchObject({ state: 'finalized', error: null });
      expect((await first())?.gaps).toHaveLength(1);
    });

    it('saves without a gap when the stream has really ended', async () => {
      open();
      const { first, reach } = await record({ state: 'ended' });
      drop();
      await reach('finalized');
      expect(await first()).toMatchObject({ error: null, gaps: [] });
    });

    it('gives up after the budget and says why', async () => {
      open();
      const { first, reach } = await record({ state: 'offline' }, { reconnectBudgetMs: 150 });
      drop();
      await reach('finalized');
      expect(await first()).toMatchObject({ error: 'connection_lost', gaps: [] });
    });

    it('stops with stream_changed for DRM and for another resolution', async () => {
      open();
      const blocked = await record({ state: 'blocked' });
      drop();
      await blocked.reach('finalized');
      expect((await blocked.first())?.error).toBe('stream_changed');
      projects.close();

      projects.create(root, 'Second');
      let height = 1080;
      const changed = await record(
        { state: 'live' },
        {
          probeLive: () =>
            Promise.resolve({
              streams: [{ ...videoProbe.streams[0], height }, videoProbe.streams[1]],
            }),
        },
      );
      height = 720;
      drop();
      await changed.reach('finalized');
      expect((await changed.first())?.error).toBe('stream_changed');
    });

    it('treats a stream that no longer grows as lost', async () => {
      open();
      process.env.FAKE_STALL = '1';
      const { reach } = await record({ state: 'offline' }, { stallMs: 200 });
      await reach('reconnecting');
    });

    it('stop, app quit and project close end the wait at once', async () => {
      open();
      const slow = { reconnectDelayMs: () => 60_000 };
      const stopping = await record({ state: 'offline' }, slow);
      drop();
      await stopping.reach('reconnecting');
      const stopped = await stopping.live.stop(stopping.sourceId);
      if (!stopped.ok) throw new Error(stopped.error);
      expect(await jobDone(jobs, stopped.finaliseJobId)).toBe('succeeded');
      projects.close();

      projects.create(root, 'Quit');
      const quitting = await record({ state: 'offline' }, slow);
      drop();
      await quitting.reach('reconnecting');
      await quitting.live.stopAll();
      expect((await quitting.first())?.state).toBe('finalized');
      projects.close();

      projects.create(root, 'Close');
      const closing = await record({ state: 'offline' }, slow);
      drop();
      await closing.reach('reconnecting');
      closing.live.onProjectClosed(projects.current()?.id ?? '');
      await until(() => !closing.live.hasActive(), 'recorder gone');
    });

    /** A row as a killed app leaves it: state `recording`, last listed segment missing. */
    const crashed = async () => {
      const path = open();
      const { live, sourceId } = await record({ state: 'live' });
      live.onProjectClosed(projects.current()?.id ?? '');
      await until(() => !live.hasActive(), 'recorder gone');
      const file = allFiles(path).find((f) => f.endsWith('index.m3u8')) ?? '';
      writeFileSync(
        file,
        `${readFileSync(file, 'utf8').replace('#EXT-X-ENDLIST\n', '')}#EXTINF:2.0,\nseg_000009.ts\n`,
      );
      return { path, sourceId };
    };

    it('asks after a crash, then continues into the same source', async () => {
      const { path, sourceId } = await crashed();
      const live = make({ checkSource: () => Promise.resolve('live'), reconnectDelayMs: () => 20 });
      expect((await live.status()).recordings[0]).toMatchObject({
        state: 'recoverable',
        canResume: true,
      });
      const both = await Promise.all([
        live.recover({ sourceId, action: 'resume' }),
        live.recover({ sourceId, action: 'resume' }),
      ]);
      // Two clicks never start two writers.
      expect(both.filter((r) => r.ok)).toHaveLength(1);
      await until(
        async () => (await live.status()).recordings[0]?.state === 'recording',
        'recording again',
      );
      expect((await live.status()).recordings[0]?.gaps).toHaveLength(1);
      expect(playlist(path)).not.toContain('seg_000009');
      await live.stopAll();
      expect((await live.status()).recordings).toHaveLength(1);
      expect((await live.status()).recordings[0]?.state).toBe('finalized');
    });

    it('never continues in a folder with a planted link, but still saves', async () => {
      const { path, sourceId } = await crashed();
      const dir = dirname(allFiles(path).find((f) => f.endsWith('index.m3u8')) ?? '');
      // A junction needs no special right on Windows; elsewhere the type is ignored.
      symlinkSync(root, join(dir, 'seg_000010.ts'), 'junction');
      const live = make({ checkSource: () => Promise.resolve('live') });
      expect((await live.recover({ sourceId, action: 'resume' })).ok).toBe(false);
      expect((await live.status()).recordings[0]?.state).toBe('recoverable');
      expect(await live.recover({ sourceId, action: 'save' })).toEqual({ ok: true });
      await until(
        async () => (await live.status()).recordings[0]?.state === 'finalized',
        'finalised',
      );
    });

    it('only saves, also when the address is gone', async () => {
      const { sourceId } = await crashed();
      await secrets.delete(recordingId());
      const live = make();
      expect((await live.status()).recordings[0]).toMatchObject({
        state: 'recoverable',
        canResume: false,
      });
      expect(await live.recover({ sourceId, action: 'resume' })).toEqual({
        ok: false,
        error: 'no_address',
      });
      expect(await live.recover({ sourceId, action: 'save' })).toEqual({ ok: true });
      await until(
        async () => (await live.status()).recordings[0]?.state === 'finalized',
        'finalised',
      );
      expect(await live.recover({ sourceId, action: 'save' })).toEqual({
        ok: false,
        error: 'not_recoverable',
      });
    });

    it('does not take an incomplete probe for another stream', async () => {
      open();
      let probe: unknown = videoProbe;
      const { reach } = await record(
        { state: 'live' },
        { probeLive: () => Promise.resolve(probe) },
      );
      // Joined between two keyframes: no size, no frame rate.
      probe = { streams: [{ codec_type: 'video', codec_name: 'h264' }] };
      drop();
      await reach('reconnecting');
      await reach('recording');
    });

    it('stops at once while the source is being checked', async () => {
      open();
      const { live, sourceId, reach } = await record(
        { state: 'offline' },
        { checkSource: () => new Promise(() => undefined) },
      );
      drop();
      await reach('reconnecting');
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect((await live.stop(sourceId)).ok).toBe(true);
    });

    it('keeps address and offer while the segments are not there yet', async () => {
      const { path, sourceId } = await crashed();
      const segment = allFiles(path).find((f) => f.endsWith('seg_000000.ts')) ?? '';
      renameSync(segment, `${segment}.away`);
      const live = make();
      expect(await live.recover({ sourceId, action: 'save' })).toEqual({
        ok: false,
        error: 'busy',
      });
      expect((await live.status()).recordings[0]).toMatchObject({
        state: 'recoverable',
        canResume: true,
      });
      renameSync(`${segment}.away`, segment);
      expect(await live.recover({ sourceId, action: 'save' })).toEqual({ ok: true });
    });

    it('never continues over segments that are only missing right now', async () => {
      const { path, sourceId } = await crashed();
      const file = allFiles(path).find((f) => f.endsWith('index.m3u8')) ?? '';
      const more = [10, 11].map((n) => `#EXTINF:2.0,\nseg_0000${String(n)}.ts\n`).join('');
      writeFileSync(file, readFileSync(file, 'utf8') + more);
      const before = readFileSync(file, 'utf8');
      const live = make();
      const busy = { ok: false, error: 'busy' };
      // The second click must not find a list the first one has shortened.
      expect(await live.recover({ sourceId, action: 'resume' })).toEqual(busy);
      expect(await live.recover({ sourceId, action: 'resume' })).toEqual(busy);
      expect(readFileSync(file, 'utf8')).toBe(before);

      // Same when the list is short but the files are there.
      writeFileSync(file, before.slice(0, before.indexOf('#EXTINF:2.0,\nseg_000009')));
      for (const n of ['09', '10', '11']) {
        writeFileSync(join(dirname(file), `seg_0000${n}.ts`), 'x');
      }
      expect(await live.recover({ sourceId, action: 'resume' })).toEqual(busy);
    });

    it('is over when the project closes just before it would be saved', async () => {
      const { sourceId } = await crashed();
      const onActiveChange = vi.fn();
      const live = make({
        onActiveChange,
        secretStore: {
          ...secrets,
          delete: async (id) => {
            await secrets.delete(id);
            live.onProjectClosed(projects.current()?.id ?? '');
          },
        },
      });
      await live.recover({ sourceId, action: 'save' });
      expect(live.hasActive()).toBe(false);
      expect(onActiveChange.mock.calls).toEqual([[true], [false]]);
    });

    it('keeps the original list when it saves without a missing segment', async () => {
      const { path, sourceId } = await crashed();
      expect(await make().recover({ sourceId, action: 'save' })).toEqual({ ok: true });
      const backup = allFiles(path).find((f) => f.endsWith('.bak')) ?? '';
      expect(readFileSync(backup, 'utf8')).toContain('seg_000009.ts');
    });

    it('tries a failed MP4 again at the next start and clears the error', async () => {
      const { sourceId } = await crashed();
      process.env.FAKE_FINALISE_FAIL = '1';
      const live = make();
      await live.recover({ sourceId, action: 'save' });
      const first = async (l: typeof live) => (await l.status()).recordings[0];
      await until(async () => (await first(live))?.state === 'failed', 'failed');
      expect((await first(live))?.error).toBe('finalise_failed');
      delete process.env.FAKE_FINALISE_FAIL;
      const next = make();
      await until(async () => (await first(next))?.state === 'finalized', 'finalised');
      expect((await first(next))?.error).toBeNull();
    });

    it('does not make a second MP4 when the row was finished meanwhile', async () => {
      const { path } = await crashed();
      const db = projects.database();
      db?.update(liveRecordings).set({ state: 'stopped' }).run();
      const live = make();
      await live.status();
      db?.update(liveRecordings).set({ state: 'finalized' }).run();
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(allFiles(path).filter((f) => f.includes('.mp4'))).toEqual([]);
    });

    it('waits for a player that is reading the playlist', async () => {
      const { path, sourceId } = await crashed();
      const file = allFiles(path).find((f) => f.endsWith('index.m3u8')) ?? '';
      const reader = openSync(file, 'r');
      setTimeout(() => {
        closeSync(reader);
      }, 400);
      expect(await make().recover({ sourceId, action: 'save' })).toEqual({ ok: true });
    });

    // Other systems replace open files without complaint.
    it.runIf(process.platform === 'win32')(
      'keeps the recording recoverable when its files stay locked',
      async () => {
        const { path, sourceId } = await crashed();
        const file = allFiles(path).find((f) => f.endsWith('index.m3u8')) ?? '';
        const reader = openSync(file, 'r');
        const live = make();
        try {
          expect(await live.recover({ sourceId, action: 'save' })).toEqual({
            ok: false,
            error: 'busy',
          });
        } finally {
          closeSync(reader);
        }
        expect((await live.status()).recordings[0]?.state).toBe('recoverable');
        expect(allFiles(path).filter((f) => f.endsWith('.tmp'))).toEqual([]);
        expect(await live.recover({ sourceId, action: 'save' })).toEqual({ ok: true });
      },
    );

    it('never follows a tampered recording folder', async () => {
      const { sourceId } = await crashed();
      projects.database()?.update(liveRecordings).set({ dir: '../elsewhere' }).run();
      const live = make();
      expect(await live.recover({ sourceId, action: 'save' })).toEqual({
        ok: false,
        error: 'not_recoverable',
      });
    });

    it('finishes an MP4 that was interrupted by quitting, without asking', async () => {
      await crashed();
      projects.database()?.update(liveRecordings).set({ state: 'stopped' }).run();
      const live = make();
      await until(
        async () => (await live.status()).recordings[0]?.state === 'finalized',
        'finalised',
      );
    });
  });

  describe('window recording (SRC-5)', () => {
    const fakeCapture = (audio = true) => {
      let handlers: CaptureHandlers | null = null;
      const dispose = vi.fn();
      const capture: CaptureSession = {
        info: { width: 1920, height: 1080, fps: 60, audio },
        begin: (h) => {
          handlers = h;
          h.onData(Buffer.from('first'));
        },
        // The encoder flushes its last chunk while stopping.
        stop: () => {
          handlers?.onData(Buffer.from('last'));
          return Promise.resolve();
        },
        dispose,
      };
      return { capture, dispose, handlers: () => handlers };
    };
    const stdinOf = (projectPath: string): string => {
      const file = allFiles(projectPath).find((f) => f.endsWith('stdin.bin'));
      return file ? readFileSync(file, 'utf8') : '';
    };

    it('feeds ffmpeg, reports sound and stalls, flushes on stop and finalises', async () => {
      const projectPath = open();
      const sound: boolean[] = [];
      const live = make({ onSoundCapture: (active) => sound.push(active) });
      const fake = fakeCapture();
      const started = await live.startFromWindow('Window recording', () =>
        Promise.resolve(fake.capture),
      );
      if (!started.ok) throw new Error(started.error);
      expect(started.audio).toBe(true);
      expect(started.source.label).toMatch(/^Window recording \d{4}-/);
      expect(live.hasWindowRecording()).toBe(true);
      expect(sound).toEqual([true]);
      await until(async () => ((await live.status()).recordings[0]?.durationMs ?? 0) > 0, 'media');
      fake.handlers()?.onStalled(true);
      expect((await live.status()).recordings[0]).toMatchObject({
        kind: 'window',
        display: '',
        state: 'recording',
        stalled: true,
        capturesAudio: true,
      });

      const stopped = await live.stop(started.source.id);
      if (!stopped.ok) throw new Error(stopped.error);
      expect(await jobDone(jobs, stopped.finaliseJobId)).toBe('succeeded');
      expect(stdinOf(projectPath)).toBe('firstlast');
      expect(fake.dispose).toHaveBeenCalled();
      expect(sound).toEqual([true, false]);
      expect(live.hasWindowRecording()).toBe(false);
      expect((await live.status()).recordings[0]).toMatchObject({
        kind: 'window',
        state: 'finalized',
        error: null,
        stalled: false,
        capturesAudio: false,
      });
    });

    it('saves the match and says why when the window closes or the capture breaks', async () => {
      open();
      const live = make();
      for (const [reason, error] of [
        ['closed', 'window_closed'],
        ['failed', 'capture_failed'],
      ] as const) {
        const fake = fakeCapture(false);
        const started = await live.startFromWindow('Window recording', () =>
          Promise.resolve(fake.capture),
        );
        if (!started.ok) throw new Error(started.error);
        const find = async () =>
          (await live.status()).recordings.find((r) => r.sourceId === started.source.id);
        await until(async () => ((await find())?.durationMs ?? 0) > 0, 'media');
        fake.handlers()?.onEnd(reason);
        await until(async () => (await find())?.state === 'finalized', 'finalised');
        expect((await find())?.error).toBe(error);
      }
    });

    it('unmutes and closes the capture when ffmpeg dies or the start fails', async () => {
      open();
      const sound: boolean[] = [];
      const live = make({ onSoundCapture: (active) => sound.push(active) });
      process.env.FAKE_FAIL = '1';
      const dying = fakeCapture();
      const started = await live.startFromWindow('Window recording', () =>
        Promise.resolve(dying.capture),
      );
      expect(started.ok).toBe(true);
      await until(async () => (await live.status()).recordings[0]?.state === 'failed', 'failed');
      expect((await live.status()).recordings[0]?.error).toBe('capture_failed');
      expect(dying.dispose).toHaveBeenCalled();
      expect(sound).toEqual([true, false]);

      expect(
        await live.startFromWindow('Window recording', () => Promise.reject(new Error('x'))),
      ).toEqual({
        ok: false,
        error: 'capture_failed',
      });

      // Project closed while the capture window opened.
      const late = fakeCapture();
      const result = await live.startFromWindow('Window recording', () => {
        projects.close();
        return Promise.resolve(late.capture);
      });
      expect(result).toEqual({ ok: false, error: 'no_project' });
      expect(late.dispose).toHaveBeenCalled();
      expect(sound).toEqual([true, false, true, false]);
    });

    it('keeps the match when ffmpeg dies mid-match or cannot keep up', async () => {
      open();
      const sound: boolean[] = [];
      const live = make({ onSoundCapture: (active) => sound.push(active) });
      // The second chunk is over the 64 MB backlog limit.
      for (const chunk of [Buffer.from('CRASH'), Buffer.alloc(65 * 1024 * 1024)]) {
        const fake = fakeCapture();
        const started = await live.startFromWindow('Window recording', () =>
          Promise.resolve(fake.capture),
        );
        if (!started.ok) throw new Error(started.error);
        const find = async () =>
          (await live.status()).recordings.find((r) => r.sourceId === started.source.id);
        await until(async () => ((await find())?.durationMs ?? 0) > 0, 'media');
        fake.handlers()?.onData(chunk);
        await until(async () => (await find())?.state === 'finalized', 'finalised');
        expect((await find())?.error).toBe('ffmpeg_failed');
        expect(fake.dispose).toHaveBeenCalled();
      }
      expect(sound).toEqual([true, false, true, false]);
    });

    it('closes the capture and unmutes on app quit and on project close', async () => {
      open();
      const sound: boolean[] = [];
      const live = make({ onSoundCapture: (active) => sound.push(active) });
      const quitting = fakeCapture();
      await live.startFromWindow('Window recording', () => Promise.resolve(quitting.capture));
      await until(async () => ((await live.status()).recordings[0]?.durationMs ?? 0) > 0, 'media');
      await live.stopAll();
      expect((await live.status()).recordings[0]?.state).toBe('finalized');
      expect(quitting.dispose).toHaveBeenCalled();

      const closing = fakeCapture();
      await live.startFromWindow('Window recording', () => Promise.resolve(closing.capture));
      live.onProjectClosed(projects.current()?.id ?? '');
      await until(() => !live.hasActive(), 'recorder gone');
      expect(closing.dispose).toHaveBeenCalled();
      expect(sound).toEqual([true, false, true, false]);
    });

    it('does not open the capture when recording is impossible', async () => {
      const openCapture = vi.fn<() => Promise<CaptureSession>>();
      expect(await make().startFromWindow('x', openCapture)).toEqual({
        ok: false,
        error: 'no_project',
      });
      open();
      const full = make({ freeBytes: () => Promise.resolve(100) });
      expect(await full.startFromWindow('x', openCapture)).toEqual({
        ok: false,
        error: 'disk_full',
      });
      expect(openCapture).not.toHaveBeenCalled();
    });
  });
});
