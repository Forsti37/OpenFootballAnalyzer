// SPDX-License-Identifier: GPL-3.0-only
// LIVE-5: a live recording survives a lost stream and a hard-killed app.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { LiveRecordingStatus, OfaApi } from '@ofa/ipc';
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import { bundledFfmpeg, startFakeLiveHls, type FakeLiveHls } from './fake-live-hls';

const bundledFfprobe = bundledFfmpeg.replace(/ffmpeg(\.exe)?$/, 'ffprobe$1');
const tagPanelHeading = /^(Tag-Panel|Tag panel)$/;

let app: ElectronApplication;
let mainPid: number;
let userDataDir: string;
let projectsDir: string;
let fake: FakeLiveHls;

async function launch(): Promise<void> {
  app = await electron.launch({
    args: [join(__dirname, '..', 'out', 'main', 'index.js'), '--lang=en-US'],
    env: { ...process.env, OFA_USER_DATA_DIR: userDataDir, OFA_PROJECTS_DIR: projectsDir },
  });
  // `app.process()` may be a wrapper on Windows; this is the real main process.
  mainPid = await app.evaluate(() => process.pid);
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Kills only the main process (no tree kill): ffmpeg must not outlive it on its own. */
async function hardKill(): Promise<void> {
  const wrapper = app.process();
  process.kill(mainPid, 'SIGKILL');
  await expect.poll(() => isAlive(mainPid), { timeout: 10_000 }).toBe(false);
  wrapper.kill('SIGKILL');
  // Windows releases the profile's file handles a moment later.
  await new Promise((resolve) => setTimeout(resolve, 1500));
}

function removeTempDir(path: string): void {
  try {
    rmSync(path, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'EPERM' && code !== 'EBUSY' && code !== 'ENOTEMPTY') throw error;
  }
}

function listFilesRecursive(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...listFilesRecursive(full));
    else out.push(full);
  }
  return out;
}

async function createProjectFromUi(page: Page, name: string): Promise<string> {
  await page.getByRole('textbox', { name: /^(Name)$/ }).fill(name);
  await page.getByRole('button', { name: /^(Anlegen|Create)$/ }).click();
  await expect(page.getByRole('heading', { name: tagPanelHeading })).toBeVisible();
  const current = await page.evaluate(() =>
    (window as unknown as { ofa: OfaApi }).ofa.project.current(),
  );
  if (current === null) throw new Error('expected an open project');
  return current.path;
}

async function recordingStatus(page: Page): Promise<LiveRecordingStatus | null> {
  const status = await page.evaluate(() =>
    (window as unknown as { ofa: OfaApi }).ofa.live.status(),
  );
  return status.recordings[0] ?? null;
}

async function durationMs(page: Page): Promise<number> {
  return (await recordingStatus(page))?.durationMs ?? 0;
}

async function state(page: Page): Promise<string | null> {
  return (await recordingStatus(page))?.state ?? null;
}

/** Starts a recording through the UI and waits for more than 4 s of media. */
async function startRecording(
  name: string,
): Promise<{ page: Page; projectPath: string; sourceId: string; playlist: string }> {
  const page = await app.firstWindow();
  const projectPath = await createProjectFromUi(page, name);
  await page.getByRole('button', { name: 'Import video…' }).first().click();
  await page.getByTestId('live-url-input').fill(fake.url);
  await page.getByTestId('live-start').click();
  await expect(page.getByTestId('live-badge')).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => durationMs(page), { timeout: 30_000 }).toBeGreaterThan(4000);

  const sources = await page.evaluate(() =>
    (window as unknown as { ofa: OfaApi }).ofa.source.list(),
  );
  const source = sources[0];
  if (!source) throw new Error('expected a source');
  // ofa-media://<project>/recordings/<recId>/index.m3u8
  const playlist = join(projectPath, ...source.mediaUrl.split('/').slice(3));
  return { page, projectPath, sourceId: source.id, playlist };
}

/** Remembers the ids of the sleep blockers the app starts from now on. */
async function watchKeepAwake(): Promise<void> {
  await app.evaluate(({ powerSaveBlocker }) => {
    const ids: number[] = [];
    const start = powerSaveBlocker.start.bind(powerSaveBlocker);
    powerSaveBlocker.start = (type) => {
      const id = start(type);
      ids.push(id);
      return id;
    };
    (globalThis as unknown as { keepAwakeIds: number[] }).keepAwakeIds = ids;
  });
}

/** For every blocker started so far: does it still keep the PC awake? */
const keepAwake = (): Promise<boolean[]> =>
  app.evaluate(({ powerSaveBlocker }) =>
    (globalThis as unknown as { keepAwakeIds: number[] }).keepAwakeIds.map((id) =>
      powerSaveBlocker.isStarted(id),
    ),
  );

async function stopRecording(page: Page): Promise<void> {
  await page.getByTestId('live-stop').click();
  await page.getByTestId('live-stop-confirm').click();
  await expect.poll(() => state(page), { timeout: 60_000 }).toBe('finalized');
}

/** Exactly one MP4, as long as the recording says, and decodable from start to end. */
async function expectOneGoodMp4(page: Page, projectPath: string): Promise<void> {
  const mp4s = listFilesRecursive(join(projectPath, 'media')).filter((f) => f.endsWith('.mp4'));
  expect(mp4s).toHaveLength(1);
  const file = mp4s[0] ?? '';
  const seconds = Number(
    execFileSync(bundledFfprobe, [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'csv=p=0',
      file,
    ]).toString(),
  );
  expect(Math.abs(seconds * 1000 - (await durationMs(page)))).toBeLessThanOrEqual(1500);
  // Throws on a non-zero exit code.
  execFileSync(bundledFfmpeg, ['-v', 'error', '-i', file, '-f', 'null', '-'], { stdio: 'ignore' });
}

async function expectOneClosedGap(page: Page): Promise<void> {
  await expect.poll(async () => (await recordingStatus(page))?.gaps.length).toBe(1);
  await expect
    .poll(async () => (await recordingStatus(page))?.gaps[0]?.lostMs ?? 0)
    .toBeGreaterThan(0);
  await expect(page.getByTestId('timeline-gap')).toHaveCount(1);
  await expect(page.getByTestId('timeline-gap')).toBeVisible();
}

/** The player keeps loading and plays across the join, at the live edge. */
async function expectPlaysPast(page: Page, joinMs: number): Promise<void> {
  const video = page.locator('video').first();
  const seekableEnd = () =>
    video.evaluate((v: HTMLVideoElement) => (v.seekable.length > 0 ? v.seekable.end(0) : 0));
  await expect.poll(seekableEnd, { timeout: 30_000 }).toBeGreaterThan(joinMs / 1000 + 3);
  await video.evaluate(
    async (v: HTMLVideoElement, at) => {
      v.muted = true;
      v.currentTime = at;
      await v.play();
    },
    joinMs / 1000 - 1,
  );
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 20_000 })
    .toBeGreaterThan(joinMs / 1000 + 1);
}

/** Record, kill the app, start it again and open the project: the recovery question shows. */
async function killWhileRecording(name: string): Promise<{
  page: Page;
  projectPath: string;
  sourceId: string;
  recordedMs: number;
}> {
  const { projectPath, sourceId, playlist } = await startRecording(name);
  // Electron writes the key for encrypted secrets about 10 s after the first start of a new
  // profile. Every later start has it from the beginning, which is the case tested here.
  await expect
    .poll(
      () => {
        try {
          return readFileSync(join(userDataDir, 'Local State'), 'utf8').includes('encrypted_key');
        } catch {
          return false;
        }
      },
      { timeout: 30_000 },
    )
    .toBe(true);
  await hardKill();

  // No orphaned ffmpeg keeps writing.
  const afterKill = readFileSync(playlist, 'utf8');
  await new Promise((resolve) => setTimeout(resolve, 3000));
  expect(readFileSync(playlist, 'utf8')).toBe(afterKill);
  const recordedMs = [...afterKill.matchAll(/^#EXTINF:([\d.]+),/gm)].reduce(
    (sum, match) => sum + Number(match[1]) * 1000,
    0,
  );

  await launch();
  const page = await app.firstWindow();
  await page.getByRole('button', { name: new RegExp(`^${name}`) }).click();
  await expect(page.getByTestId('live-recovery')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('live-recovery-resume')).toBeVisible();
  await expect(page.getByTestId('live-recovery-save')).toBeVisible();
  expect(await recordingStatus(page)).toMatchObject({ state: 'recoverable', canResume: true });
  return { page, projectPath, sourceId, recordedMs: Math.round(recordedMs) };
}

test.beforeEach(async () => {
  test.setTimeout(180_000);
  userDataDir = mkdtempSync(join(tmpdir(), 'ofa-e2e-'));
  projectsDir = mkdtempSync(join(tmpdir(), 'ofa-e2e-projects-'));
  fake = await startFakeLiveHls();
  await launch();
});

test.afterEach(async () => {
  try {
    await app.close();
  } catch {
    // already exited
  }
  if (isAlive(mainPid)) process.kill(mainPid, 'SIGKILL');
  await fake.close();
  removeTempDir(userDataDir);
  removeTempDir(projectsDir);
});

test('LIVE-5: stream drops and returns', async () => {
  await watchKeepAwake();
  const { page, projectPath } = await startRecording('E2E Drop');

  await fake.goOffline();
  await expect(page.getByTestId('live-reconnecting')).toBeVisible({ timeout: 45_000 });
  expect(await keepAwake()).toEqual([true]);
  const tag = await page.evaluate(() =>
    (window as unknown as { ofa: OfaApi }).ofa.tags.create({
      categoryId: 'regain',
      startMs: 1000,
      endMs: 3000,
    }),
  );
  expect(tag).toMatchObject({ ok: true });
  const offlineMs = await durationMs(page);

  await fake.goOnline();
  await expect.poll(() => state(page), { timeout: 45_000 }).toBe('recording');
  await expect.poll(() => durationMs(page), { timeout: 30_000 }).toBeGreaterThan(offlineMs);
  await expectOneClosedGap(page);
  await expectPlaysPast(page, offlineMs);
  expect(await keepAwake()).toEqual([true]);

  await stopRecording(page);
  await expect.poll(keepAwake).toEqual([false]);
  await expectOneGoodMp4(page, projectPath);
});

test('LIVE-5: hard kill, continue', async () => {
  const { page, projectPath, recordedMs } = await killWhileRecording('E2E Kill Resume');

  await page.getByTestId('live-recovery-resume').click();
  await expect.poll(() => state(page), { timeout: 45_000 }).toBe('recording');
  await expect.poll(() => durationMs(page), { timeout: 30_000 }).toBeGreaterThan(recordedMs);
  await expectOneClosedGap(page);
  await expectPlaysPast(page, recordedMs);

  await stopRecording(page);
  await expectOneGoodMp4(page, projectPath);
});

test('LIVE-5: hard kill, only save', async () => {
  const { page, projectPath, sourceId } = await killWhileRecording('E2E Kill Save');

  await page.getByTestId('live-recovery-save').click();
  await expect.poll(() => state(page), { timeout: 60_000 }).toMatch(/^(finalized|failed)$/);
  expect(await recordingStatus(page)).toMatchObject({ state: 'finalized', error: null });
  await expectOneGoodMp4(page, projectPath);
  const sources = await page.evaluate(() =>
    (window as unknown as { ofa: OfaApi }).ofa.source.list(),
  );
  expect(sources.map((source) => source.id)).toEqual([sourceId]);
});
