// SPDX-License-Identifier: GPL-3.0-only
import {
  copyFileSync,
  existsSync,
  readdirSync,
  statSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { createServer as createNetServer, type AddressInfo } from 'node:net';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import type { AppSettingsPatch, OfaApi } from '@ofa/ipc';
import { startFakeClubSite } from './fake-club-site';
import { startFakeColorPage } from './fake-color-page';
import { startFakeGoogle } from './fake-google-server';
import {
  bundledFfmpeg,
  FAKE_LIVE_PATH_TOKEN,
  killTree,
  repoRoot,
  startFakeLiveHls,
} from './fake-live-hls';
import { startFakeYoutubeEmbed } from './fake-youtube-embed';
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';

// Runs against the production build (`electron-vite build` → out/), each test with a fresh
// throwaway profile (userData) so the real app database is never touched.
let app: ElectronApplication;
let userDataDir: string;
let projectsDir: string;

const settingsButton = /^(Einstellungen|Settings)$/;
const startHeading = /^(Spielprojekt|Match project)$/;
const tagPanelHeading = /^(Tag-Panel|Tag panel)$/;
const takeOverButton = /^(Übernehmen|Take over)$/;
const createButton = /^(Anlegen|Create)$/;
const closeProjectButton = /^(Projekt schließen|Close project)$/;

/** Imports the generated 5 s fixture like a user would (a real File) and waits for the copy. */
async function importFixtureVideo(window: Page): Promise<void> {
  const fixturePath = join(__dirname, '..', 'test', 'fixtures', 'testsrc-5s.mp4');
  // A real user-picked File (like drag & drop): the renderer never passes a path string.
  await window.evaluate(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.id = 'e2e-file';
    input.hidden = true;
    document.body.append(input);
  });
  await window.setInputFiles('#e2e-file', fixturePath);
  const importResult = await window.evaluate(async () => {
    const ofa = (window as unknown as { ofa: OfaApi }).ofa;
    const input = document.getElementById('e2e-file');
    const file = input instanceof HTMLInputElement ? input.files?.[0] : undefined;
    if (!file) throw new Error('no file selected');
    const started = await ofa.source.importFile(file, true);
    if (!started.ok) return started;
    if (started.result.kind === 'source') return started;
    const jobId = started.result.jobId;
    await new Promise<void>((resolve, reject) => {
      const off = ofa.jobs.onProgress((event) => {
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
    return started;
  });
  expect(importResult).toMatchObject({ ok: true });
}

function launch(extraEnv: Record<string, string> = {}): Promise<ElectronApplication> {
  return electron.launch({
    // Fixed UI language so results do not depend on the machine's OS locale (CI runs en-US,
    // the analyst's PC de-AT). Tests that cover German switch explicitly in settings.
    args: [join(__dirname, '..', 'out', 'main', 'index.js'), '--lang=en-US'],
    env: {
      ...process.env,
      OFA_USER_DATA_DIR: userDataDir,
      OFA_PROJECTS_DIR: projectsDir,
      // Save dialogs (TAG-9 CSV export) write here instead of opening a native dialog.
      OFA_E2E_SAVE_PATH: join(userDataDir, 'export.csv'),
      // Open dialog of the OFA JSON import (IO-4) reads this file instead.
      OFA_E2E_OPEN_PATH: join(userDataDir, 'import.ofa.json'),
      ...extraEnv,
    },
  });
}

/** Creates via the start screen so React state and the recent list stay in sync. */
async function createProjectFromUi(page: Page, name: string): Promise<string> {
  await page.getByRole('textbox', { name: /^(Name)$/ }).fill(name);
  await page.getByRole('button', { name: createButton }).click();
  await expect(page.getByRole('heading', { name: tagPanelHeading })).toBeVisible();
  const current = await page.evaluate(() =>
    (window as unknown as { ofa: OfaApi }).ofa.project.current(),
  );
  expect(current).not.toBeNull();
  if (current === null) throw new Error('expected an open project');
  expect(current.name).toBe(name);
  expect(current.path.startsWith(projectsDir)).toBe(true);
  return current.path;
}

/**
 * Windows keeps file handles briefly after SIGKILL (SQLite WAL/SHM, Electron profile).
 * Retry, then tolerate EPERM/EBUSY so teardown never fails a green assertion run.
 */
async function removeTempDir(path: string): Promise<void> {
  const maxAttempts = 8;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      rmSync(path, { recursive: true, force: true });
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      const retryable = code === 'EPERM' || code === 'EBUSY' || code === 'ENOTEMPTY';
      if (!retryable || attempt === maxAttempts - 1) {
        if (retryable) return;
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 150 * (attempt + 1)));
    }
  }
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * Simulates a crash: kills Electron's main process and waits until all of its processes are gone.
 * Never use `target.process().pid` for this: on Windows Playwright launches through a shell, so
 * that is the pid of cmd.exe and killing it leaves the app running.
 */
async function hardKill(target: ElectronApplication): Promise<void> {
  const { mainPid, pids } = await target.evaluate(({ app: electronApp }) => ({
    mainPid: process.pid,
    pids: electronApp.getAppMetrics().map((metric) => metric.pid),
  }));
  expect(pids).toContain(mainPid);
  process.kill(mainPid, 'SIGKILL');
  await expect
    .poll(() => pids.filter(isProcessAlive), { message: 'Electron processes after the kill' })
    .toEqual([]);
}

test.beforeEach(async () => {
  userDataDir = mkdtempSync(join(tmpdir(), 'ofa-e2e-'));
  projectsDir = mkdtempSync(join(tmpdir(), 'ofa-e2e-projects-'));
  app = await launch();
});

test.afterEach(async () => {
  // Kill tests may already have SIGKILL'd the process; close() must not fail the suite.
  try {
    await app.close();
  } catch {
    // already exited
  }
  await removeTempDir(userDataDir);
  await removeTempDir(projectsDir);
});

test('settings survive an app restart (SQLite)', async () => {
  const window = await app.firstWindow();
  await window.evaluate(() =>
    (window as unknown as { ofa: OfaApi }).ofa.settings.update({ language: 'de' }),
  );
  await app.close();

  app = await launch();
  const restarted = await app.firstWindow();
  const settings = await restarted.evaluate(() =>
    (window as unknown as { ofa: OfaApi }).ofa.settings.get(),
  );
  expect(settings).toEqual({
    language: 'de',
    projectsFolder: null,
    layout: null,
    quickAssignMs: 2500,
    sportscodeExport: null,
    tagsCsvExport: null,
    crashReports: false,
    autoUpdate: true,
  });
});

test('language can be switched in settings and is kept after restart', async () => {
  const window = await app.firstWindow();
  await window.getByRole('button', { name: /^(Einstellungen|Settings)$/ }).click();
  const select = window.getByRole('combobox');
  // Fresh profile: nothing stored, the dialog offers the OS language.
  await expect(select).toHaveValue('system');

  // Switch both ways so the test does not depend on the machine's OS language.
  // The modal hides the page behind it from the accessibility tree, so check the dialog itself.
  await select.selectOption('en');
  await expect(window.getByRole('dialog', { name: 'Settings' })).toBeVisible();
  await expect(window.locator('html')).toHaveAttribute('lang', 'en');
  await select.selectOption('de');
  await expect(window.getByRole('dialog', { name: 'Einstellungen' })).toBeVisible();
  await expect(window.locator('html')).toHaveAttribute('lang', 'de');

  await app.close();
  app = await launch();
  const restarted = await app.firstWindow();
  // No project open yet: start screen (workspace only appears after open).
  await expect(restarted.getByRole('heading', { name: 'Spielprojekt' })).toBeVisible();
  await expect(restarted.locator('html')).toHaveAttribute('lang', 'de');

  // Back to "system" clears the stored choice.
  await restarted.getByRole('button', { name: 'Einstellungen' }).click();
  await restarted.getByRole('combobox').selectOption('system');
  await expect(restarted.getByRole('combobox')).toHaveValue('system');
  const stored = await restarted.evaluate(() =>
    (window as unknown as { ofa: OfaApi }).ofa.settings.get(),
  );
  expect(stored).toEqual({
    language: null,
    projectsFolder: null,
    layout: null,
    quickAssignMs: 2500,
    sportscodeExport: null,
    tagsCsvExport: null,
    crashReports: false,
    autoUpdate: true,
  });
});

test('app window opens on the start screen', async () => {
  const window = await app.firstWindow();
  await expect(window).toHaveTitle('OpenFootballAnalyzer');
  await expect(
    window.getByRole('heading', { name: /^(Spielprojekt|Match project)$/ }),
  ).toBeVisible();
  const info = await window.evaluate(() =>
    (window as unknown as { ofa: OfaApi }).ofa.app.getInfo(),
  );
  expect(info.defaultProjectsFolder).toBe(projectsDir);
});

test('renderer has no Node access, only the typed window.ofa bridge', async () => {
  const window = await app.firstWindow();
  const globals = await window.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    return { require: typeof w.require, process: typeof w.process, ofa: typeof w.ofa };
  });
  expect(globals).toEqual({ require: 'undefined', process: 'undefined', ofa: 'object' });

  const info = await window.evaluate(() =>
    (window as unknown as { ofa: OfaApi }).ofa.app.getInfo(),
  );
  expect(info).toMatchObject({ name: expect.any(String), osLocale: expect.any(String) });
});

test('the window refuses to navigate to other local files', async () => {
  const window = await app.firstWindow();
  const before = window.url();
  await window.evaluate(() => {
    location.href = 'file:///C:/Windows/win.ini';
  });
  await window.waitForTimeout(500);
  expect(window.url()).toBe(before);
});

test('settings round-trip through IPC and invalid input is rejected', async () => {
  const window = await app.firstWindow();
  const updated = await window.evaluate(
    (patch: AppSettingsPatch) => (window as unknown as { ofa: OfaApi }).ofa.settings.update(patch),
    { language: 'en' } satisfies AppSettingsPatch as AppSettingsPatch,
  );
  expect(updated.language).toBe('en');

  const current = await window.evaluate(() =>
    (window as unknown as { ofa: OfaApi }).ofa.settings.get(),
  );
  expect(current).toEqual({
    language: 'en',
    projectsFolder: null,
    layout: null,
    quickAssignMs: 2500,
    sportscodeExport: null,
    tagsCsvExport: null,
    crashReports: false,
    autoUpdate: true,
  });

  // Simulates a compromised renderer sending a value outside the schema.
  const outcome = await window.evaluate(
    async (patch: unknown) => {
      try {
        await (window as unknown as { ofa: OfaApi }).ofa.settings.update(patch as AppSettingsPatch);
        return 'accepted';
      } catch {
        return 'rejected';
      }
    },
    { language: 'fr' },
  );
  expect(outcome).toBe('rejected');
});

test('create project, kill app, reopen from recent', async () => {
  const window = await app.firstWindow();
  const projectPath = await createProjectFromUi(window, 'E2E Reopen');
  await app.close();

  app = await launch();
  const restarted = await app.firstWindow();
  await expect(restarted.getByRole('heading', { name: startHeading })).toBeVisible();

  await restarted.getByRole('button', { name: /^E2E Reopen/ }).click();
  await expect(restarted.getByRole('heading', { name: tagPanelHeading })).toBeVisible();
  const current = await restarted.evaluate(() =>
    (window as unknown as { ofa: OfaApi }).ofa.project.current(),
  );
  expect(current).toMatchObject({ name: 'E2E Reopen', path: projectPath, readOnly: false });
});

test('foreign lock opens read-only; take over clears the banner', async () => {
  const window = await app.firstWindow();
  const projectPath = await createProjectFromUi(window, 'E2E Lock');

  await window.getByRole('button', { name: closeProjectButton }).click();
  await expect(window.getByRole('heading', { name: startHeading })).toBeVisible();

  // Fresh lock from another host → held, not stale (same-host dead PID would auto-takeover).
  writeFileSync(
    join(projectPath, '.lock'),
    JSON.stringify({
      instanceId: 'foreign-instance',
      host: 'OTHER-PC',
      user: 'colleague',
      pid: 42_424,
      heartbeatAt: Date.now(),
    }),
  );

  await window.getByRole('button', { name: /^E2E Lock/ }).click();
  await expect(window.getByRole('status')).toContainText('colleague');
  await expect(window.getByRole('status')).toContainText('OTHER-PC');
  await window.getByRole('button', { name: takeOverButton }).click();
  await expect(window.getByRole('status')).toHaveCount(0);
  await expect(window.getByRole('heading', { name: tagPanelHeading })).toBeVisible();

  const after = await window.evaluate(() =>
    (window as unknown as { ofa: OfaApi }).ofa.project.current(),
  );
  expect(after).toMatchObject({ name: 'E2E Lock', readOnly: false, lockHolder: null });
});

test('focus mode toggles via keymap (view.focusMode) and layout persists', async () => {
  const window = await app.firstWindow();
  await createProjectFromUi(window, 'E2E Layout');

  await expect(window.getByRole('heading', { name: /^(Bibliothek|Library)$/ })).toBeVisible();
  // Default binding is F11 (KEY-3); dispatched through the keymap registry.
  await window.keyboard.press('F11');
  await expect(window.getByRole('heading', { name: /^(Bibliothek|Library)$/ })).toHaveCount(0);
  await expect(window.getByRole('heading', { name: tagPanelHeading })).toBeVisible();
  await expect(window.locator('[data-focus-mode]')).toHaveCount(1);

  const focused = await window.evaluate(() =>
    (window as unknown as { ofa: OfaApi }).ofa.settings.get(),
  );
  expect(focused.layout?.focusMode).toBe(true);

  await app.close();
  app = await launch();
  const restarted = await app.firstWindow();
  await restarted.getByRole('button', { name: /^E2E Layout/ }).click();
  await expect(restarted.locator('[data-focus-mode]')).toHaveCount(1);
  await expect(restarted.getByRole('heading', { name: /^(Bibliothek|Library)$/ })).toHaveCount(0);

  await restarted.keyboard.press('F11');
  await expect(restarted.getByRole('heading', { name: /^(Bibliothek|Library)$/ })).toBeVisible();
});

test('rebound view.focusMode hotkey toggles focus mode', async () => {
  const window = await app.firstWindow();
  await createProjectFromUi(window, 'E2E Focus Rebind');

  await window.evaluate(async () => {
    const ofa = (window as unknown as { ofa: OfaApi }).ofa;
    await ofa.keymap.set({ 'view.focusMode': ['F10'] });
  });
  // Reload keymap into React state by restarting with the same userData.
  await app.close();
  app = await launch();
  const rebound = await app.firstWindow();
  await rebound.getByRole('button', { name: /^E2E Focus Rebind/ }).click();
  await expect(rebound.getByRole('heading', { name: /^(Bibliothek|Library)$/ })).toBeVisible();

  await rebound.keyboard.press('F11');
  await expect(rebound.getByRole('heading', { name: /^(Bibliothek|Library)$/ })).toBeVisible();
  await expect(rebound.locator('[data-focus-mode]')).toHaveCount(0);

  await rebound.keyboard.press('F10');
  await expect(rebound.getByRole('heading', { name: /^(Bibliothek|Library)$/ })).toHaveCount(0);
  await expect(rebound.locator('[data-focus-mode]')).toHaveCount(1);
});

test('import fixture MP4, play, seek and frame-step by 1/fps', async () => {
  const window = await app.firstWindow();
  await createProjectFromUi(window, 'E2E Player');

  await importFixtureVideo(window);

  // A File built by page script has no filesystem path and must be refused.
  const forged = await window.evaluate(() =>
    (window as unknown as { ofa: OfaApi }).ofa.source.importFile(
      new File(['x'], 'C:\\Windows\\win.ini'),
      false,
    ),
  );
  expect(forged).toEqual({ ok: false, error: 'not_found' });

  await expect(window.getByTestId('video-element')).toBeVisible({ timeout: 15_000 });
  await expect(window.getByTestId('timecode')).toHaveText('00:00:00.00');

  // Wait until metadata is ready so seeks are accurate.
  await window.waitForFunction(() => {
    const el = document.querySelector('[data-testid="video-element"]');
    if (!(el instanceof HTMLVideoElement)) return false;
    return el.readyState >= 1 && Number.isFinite(el.duration);
  });

  // Regression (CI flake): ofa-media must answer Range requests with 206 + Content-Length.
  // Without a known length Chromium treats the file as a live stream, collapses `seekable`
  // to [0, 0] and every seek snaps back to 0.
  const media = await window.evaluate(() => {
    const el = document.querySelector('[data-testid="video-element"]');
    if (!(el instanceof HTMLVideoElement)) throw new Error('missing video');
    const { seekable } = el;
    return {
      src: el.currentSrc,
      duration: el.duration,
      seekableEnd: seekable.length > 0 ? seekable.end(seekable.length - 1) : 0,
    };
  });
  expect(media.seekableEnd).toBeCloseTo(media.duration, 1);
  const ranged = await app.evaluate(async ({ net }, src) => {
    const response = await net.fetch(src, { headers: { Range: 'bytes=100-199' } });
    return {
      status: response.status,
      contentRange: response.headers.get('content-range'),
      contentLength: response.headers.get('content-length'),
      bytes: (await response.arrayBuffer()).byteLength,
    };
  }, media.src);
  expect(ranged).toMatchObject({ status: 206, contentLength: '100', bytes: 100 });
  expect(ranged.contentRange).toMatch(/^bytes 100-199\/\d+$/);

  await window.keyboard.press('Space');
  // Wait for real playback progress instead of a fixed sleep (slow CI runners).
  await expect
    .poll(() =>
      window.evaluate(() => {
        const video = document.querySelector('[data-testid="video-element"]');
        return video instanceof HTMLVideoElement ? video.currentTime : 0;
      }),
    )
    .toBeGreaterThan(0.1);
  await window.keyboard.press('Space');

  const afterPlay = await window.evaluate(() => {
    const video = document.querySelector('[data-testid="video-element"]');
    if (!(video instanceof HTMLVideoElement)) throw new Error('missing video');
    return Math.round(video.currentTime * 1000);
  });
  expect(afterPlay).toBeGreaterThan(0);

  // Seek to a known position, then frame-step forward by one frame (25 fps → 40 ms).
  // Dispatch real KeyboardEvents (Playwright press can miss Electron window listeners in CI).
  await window.evaluate(() => {
    const video = document.querySelector('[data-testid="video-element"]');
    if (!(video instanceof HTMLVideoElement)) throw new Error('missing video');
    video.pause();
    video.currentTime = 1;
  });
  await window.waitForFunction(() => {
    const video = document.querySelector('[data-testid="video-element"]');
    if (!(video instanceof HTMLVideoElement)) return false;
    return Math.abs(video.currentTime - 1) < 0.05;
  });
  // Let requestVideoFrameCallback / seeked update the player clock before frame-step.
  await expect(window.getByTestId('timecode')).toHaveText('00:00:01.00');

  await window.evaluate(() => {
    globalThis.dispatchEvent(
      new KeyboardEvent('keydown', { key: '.', code: 'Period', bubbles: true, cancelable: true }),
    );
  });
  await window.waitForFunction(() => {
    const video = document.querySelector('[data-testid="video-element"]');
    if (!(video instanceof HTMLVideoElement)) return false;
    return Math.round(video.currentTime * 1000) >= 1038;
  });
  const afterStep = await window.evaluate(() => {
    const video = document.querySelector('[data-testid="video-element"]');
    if (!(video instanceof HTMLVideoElement)) throw new Error('missing video');
    const fpsNum = Number(video.dataset.fpsNum);
    const fpsDen = Number(video.dataset.fpsDen);
    return {
      ms: Math.round(video.currentTime * 1000),
      frameMs: Math.round((1000 * fpsDen) / fpsNum),
    };
  });
  expect(afterStep.frameMs).toBe(40);
  expect(Math.abs(afterStep.ms - (1000 + afterStep.frameMs))).toBeLessThanOrEqual(2);

  await window.evaluate(() => {
    globalThis.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'ArrowRight',
        code: 'ArrowRight',
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  // Fixture is 5 s; +5 s from ~1.04 s clamps to the end.
  await window.waitForFunction(() => {
    const video = document.querySelector('[data-testid="video-element"]');
    if (!(video instanceof HTMLVideoElement)) return false;
    return Math.round(video.currentTime * 1000) >= 4900;
  });
});

test('keymap rebind in settings persists across restart', async () => {
  const window = await app.firstWindow();
  await window.getByRole('button', { name: /^(Einstellungen|Settings)$/ }).click();
  await window.getByRole('tab', { name: /^(Tastatur|Keyboard)$/ }).click();

  const row = window.locator('[data-action-id="player.playPause"]');
  await row.getByRole('button', { name: /^(Belegen|Rebind)$/ }).click();
  await expect(window.locator('[data-keymap-capturing="true"]')).toBeVisible();
  // Dispatch on the window so the capture-phase listener receives a real KeyboardEvent
  // (Playwright's keyboard.press can miss Electron capture listeners in CI).
  await window.evaluate(() => {
    // globalThis = DOM window inside evaluate; the outer `window` is the Playwright Page.
    globalThis.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'p', code: 'KeyP', bubbles: true, cancelable: true }),
    );
  });
  await expect(row.getByText('P', { exact: true })).toBeVisible();

  await app.close();
  app = await launch();
  const restarted = await app.firstWindow();
  const overrides = await restarted.evaluate(() =>
    (window as unknown as { ofa: OfaApi }).ofa.keymap.get(),
  );
  expect(overrides['player.playPause']).toEqual(['Space', 'K', 'P']);
});

test('PRJ-6: hard-kill during tagging keeps committed tags', async () => {
  const window = await app.firstWindow();
  await createProjectFromUi(window, 'E2E Kill Tags');

  const created = await window.evaluate(async () => {
    const ofa = (window as unknown as { ofa: OfaApi }).ofa;
    const a = await ofa.tags.create({
      id: 'kill-tag-a',
      categoryId: 'regain',
      startMs: 1000,
      endMs: 4000,
      note: 'committed-a',
    });
    const b = await ofa.tags.create({
      id: 'kill-tag-b',
      categoryId: 'shot',
      startMs: 5000,
      endMs: 9000,
      note: 'committed-b',
    });
    return { a, b, listed: await ofa.tags.list() };
  });
  expect(created.a).toMatchObject({ ok: true });
  expect(created.b).toMatchObject({ ok: true });
  expect(created.listed).toHaveLength(2);

  await hardKill(app);

  app = await launch();
  const restarted = await app.firstWindow();
  await restarted.getByRole('button', { name: /^E2E Kill Tags/ }).click();
  await expect(restarted.getByRole('heading', { name: tagPanelHeading })).toBeVisible();

  // The crashed instance left its lock behind; it must count as stale, not open read-only.
  const reopened = await restarted.evaluate(() =>
    (window as unknown as { ofa: OfaApi }).ofa.project.current(),
  );
  expect(reopened).toMatchObject({ name: 'E2E Kill Tags', readOnly: false });

  const tags = await restarted.evaluate(() =>
    (window as unknown as { ofa: OfaApi }).ofa.tags.list(),
  );
  expect(tags.map((tag) => tag.id).sort()).toEqual(['kill-tag-a', 'kill-tag-b']);
  expect(tags.map((tag) => tag.note).sort()).toEqual(['committed-a', 'committed-b']);
});

test('PRJ-7: undo/redo restores tags, template snapshot and layout', async () => {
  const window = await app.firstWindow();
  await createProjectFromUi(window, 'E2E Undo');

  // --- Tags ---
  await window.evaluate(async () => {
    const ofa = (window as unknown as { ofa: OfaApi }).ofa;
    await ofa.tags.create({
      id: 'undo-tag-1',
      categoryId: 'regain',
      startMs: 0,
      endMs: 3000,
      note: 'keep',
    });
    await ofa.tags.update({ id: 'undo-tag-1', note: 'changed' });
  });
  expect(
    await window.evaluate(async () => (window as unknown as { ofa: OfaApi }).ofa.tags.list()),
  ).toMatchObject([{ note: 'changed' }]);

  await window.evaluate(async () => {
    await (window as unknown as { ofa: OfaApi }).ofa.edit.undo();
  });
  expect(
    await window.evaluate(async () => (window as unknown as { ofa: OfaApi }).ofa.tags.list()),
  ).toMatchObject([{ note: 'keep' }]);

  await window.evaluate(async () => {
    await (window as unknown as { ofa: OfaApi }).ofa.edit.redo();
  });
  expect(
    await window.evaluate(async () => (window as unknown as { ofa: OfaApi }).ofa.tags.list()),
  ).toMatchObject([{ note: 'changed' }]);

  // --- Template snapshot (product rule: template edits are undoable) ---
  await window.evaluate(async () => {
    const ofa = (window as unknown as { ofa: OfaApi }).ofa;
    await ofa.template.setActive({
      templateId: 'spielanalyse',
      document: { name: 'Spielanalyse' },
    });
    await ofa.template.setActive({
      templateId: 'standards',
      document: { name: 'Standards' },
    });
  });
  await window.evaluate(async () => {
    await (window as unknown as { ofa: OfaApi }).ofa.edit.undo();
  });
  expect(
    await window.evaluate(async () =>
      (window as unknown as { ofa: OfaApi }).ofa.template.getActive(),
    ),
  ).toMatchObject({ templateId: 'spielanalyse' });

  // --- Layout via keymap (Ctrl+Z / edit.undo) ---
  await expect(window.getByRole('heading', { name: /^(Bibliothek|Library)$/ })).toBeVisible();
  await window.keyboard.press('F11');
  await expect(window.locator('[data-focus-mode]')).toHaveCount(1);

  await window.evaluate(() => {
    globalThis.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'z',
        code: 'KeyZ',
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(window.getByRole('heading', { name: /^(Bibliothek|Library)$/ })).toBeVisible();
  await expect(window.locator('[data-focus-mode]')).toHaveCount(0);

  await window.evaluate(() => {
    globalThis.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'y',
        code: 'KeyY',
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(window.locator('[data-focus-mode]')).toHaveCount(1);
});

test('library: new match creates a project with a squad snapshot', async () => {
  const window = await app.firstWindow();
  await expect(window.getByRole('heading', { name: /^(Bibliothek|Library)$/ })).toBeVisible();

  const created = await window.evaluate(async () => {
    const ofa = (window as unknown as { ofa: OfaApi }).ofa;
    const own = await ofa.library.createTeam({
      name: 'E2E Own',
      shortName: 'OWN',
      color: '#3D8BFD',
      kind: 'own',
    });
    const opponent = await ofa.library.createTeam({
      name: 'E2E Opp',
      shortName: 'OPP',
      color: '#EF4444',
      kind: 'opponent',
    });
    if (!own.ok || !opponent.ok) return { ok: false as const, stage: 'team' };
    const season = await ofa.library.createSeason({ teamId: own.team.id, label: '2026/27' });
    if (!season.ok) return { ok: false as const, stage: 'season' };
    const squad = await ofa.library.replaceSquad({
      seasonId: season.season.id,
      players: [{ firstName: 'Max', lastName: 'Muster', number: 10, positions: ['ST'] }],
    });
    if (!squad.ok) return { ok: false as const, stage: 'squad' };
    const match = await ofa.library.createMatch({
      seasonId: season.season.id,
      date: '2026-09-12',
      ownIsHome: true,
      opponentTeamId: opponent.team.id,
      competition: 'Testliga',
      venue: 'Home',
      notes: '',
    });
    if (!match.ok) return { ok: false as const, stage: 'match', error: match.error };
    const listed = await ofa.library.listMatches({ query: 'opp' });
    return {
      ok: true as const,
      projectName: match.project.name,
      matchId: match.match.id,
      listed: listed.length,
    };
  });

  expect(created).toMatchObject({ ok: true, listed: 1 });
  if (!created.ok) throw new Error(`library setup failed at ${created.stage}`);

  // IPC opened the project in main; reload so the renderer picks it up as initialProject.
  await window.reload();
  await expect(window.getByRole('heading', { name: tagPanelHeading })).toBeVisible();
  const current = await window.evaluate(() =>
    (window as unknown as { ofa: OfaApi }).ofa.project.current(),
  );
  expect(current?.name).toBe(created.projectName);

  const matches = await window.evaluate(() =>
    (window as unknown as { ofa: OfaApi }).ofa.library.listMatches({ query: 'Testliga' }),
  );
  expect(matches).toHaveLength(1);
  expect(matches[0]?.competition).toBe('Testliga');
});

test('TAG-2/3/4: fixed + start/stop tagging, quick-assign and inspector', async () => {
  const window = await app.firstWindow();
  // Same CI race as TAG-1: IPC language writes do not re-render the live UI.
  await window.getByRole('button', { name: /^(Einstellungen|Settings)$/ }).click();
  await window.getByRole('combobox').first().selectOption('de');
  await expect(window.locator('html')).toHaveAttribute('lang', 'de');
  await window.keyboard.press('Escape');
  await window.evaluate(() =>
    (window as unknown as { ofa: OfaApi }).ofa.settings.update({ quickAssignMs: 2500 }),
  );
  await createProjectFromUi(window, 'E2E Tagging');
  await expect(window.getByTestId('tag-template-select')).toHaveValue('starter-spielanalyse');

  // Fixed tag (Q = Ballgewinn): lead 3s / lag 5s around playhead 0 → 0–5000.
  await window.evaluate(() => {
    globalThis.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'q', code: 'KeyQ', bubbles: true, cancelable: true }),
    );
  });
  await expect(window.getByTestId('quick-assign')).toBeVisible();
  await expect(window.getByTestId('tag-toast')).toBeVisible();

  const afterFixed = await window.evaluate(async () => {
    const ofa = (window as unknown as { ofa: OfaApi }).ofa;
    return ofa.tags.list();
  });
  expect(afterFixed).toHaveLength(1);
  expect(afterFixed[0]).toMatchObject({
    categoryId: 'regain',
    startMs: 0,
    endMs: 5000,
    open: false,
    labelIds: ['own'],
  });

  // Quick-assign rating (F5) then Esc closes the window; inspector still shows the tag.
  await window.evaluate(() => {
    globalThis.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'F5', code: 'F5', bubbles: true, cancelable: true }),
    );
  });
  await window.evaluate(() => {
    globalThis.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        code: 'Escape',
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(window.getByTestId('quick-assign')).toHaveCount(0);
  await expect(window.getByTestId('tag-inspector')).toBeVisible();
  const rated = await window.evaluate(async () =>
    (window as unknown as { ofa: OfaApi }).ofa.tags.list(),
  );
  expect(rated[0]?.rating).toBe('good');

  // Start/stop (D = Pressing): open → pulse → Enter closes → assign window again.
  await window.evaluate(() => {
    globalThis.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'd', code: 'KeyD', bubbles: true, cancelable: true }),
    );
  });
  await expect(window.locator('[data-testid="tag-panel-buttons"] [data-open="true"]')).toHaveCount(
    1,
  );
  const openListed = await window.evaluate(async () =>
    (window as unknown as { ofa: OfaApi }).ofa.tags.list(),
  );
  const openTag = openListed.find((tag) => tag.categoryId === 'pressing');
  expect(openTag).toMatchObject({ open: true, categoryId: 'pressing' });

  await window.evaluate(() => {
    globalThis.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        code: 'Enter',
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(window.locator('[data-testid="tag-panel-buttons"] [data-open="true"]')).toHaveCount(
    0,
  );
  await expect(window.getByTestId('quick-assign')).toBeVisible();
  const closed = await window.evaluate(async () =>
    (window as unknown as { ofa: OfaApi }).ofa.tags.list(),
  );
  expect(closed.find((tag) => tag.categoryId === 'pressing')).toMatchObject({ open: false });

  // Inspector edits the selected (closed start/stop) tag.
  await window.getByTestId('tag-inspector').getByRole('button', { name: /^gut$/ }).click();
  const afterInspector = await window.evaluate(async () =>
    (window as unknown as { ofa: OfaApi }).ofa.tags.list(),
  );
  expect(afterInspector.find((tag) => tag.categoryId === 'pressing')?.rating).toBe('good');
});

test('TAG-2: the quick-assign window never swallows the next tag or play/pause', async () => {
  const window = await app.firstWindow();
  await window.evaluate(() =>
    (window as unknown as { ofa: OfaApi }).ofa.settings.update({ quickAssignMs: 2500 }),
  );
  await createProjectFromUi(window, 'E2E Rapid Tags');
  await expect(window.getByTestId('tag-template-select')).toHaveValue('starter-spielanalyse');

  const press = (key: string, code: string): Promise<void> =>
    window.evaluate(
      ([k, c]) => {
        globalThis.dispatchEvent(
          new KeyboardEvent('keydown', { key: k, code: c, bubbles: true, cancelable: true }),
        );
      },
      [key, code] as const,
    );
  const categories = (): Promise<string[]> =>
    window.evaluate(async () =>
      (await (window as unknown as { ofa: OfaApi }).ofa.tags.list()).map((t) => t.categoryId),
    );

  // Ballgewinn, then Ballverlust and Pressing (start/stop) inside the 2.5 s assign window.
  await press('q', 'KeyQ');
  await expect(window.getByTestId('quick-assign')).toBeVisible();
  await expect.poll(categories).toEqual(['regain']);
  await press('w', 'KeyW');
  await expect.poll(categories).toEqual(['regain', 'turnover']);
  await press('d', 'KeyD');
  await expect.poll(categories).toEqual(['regain', 'turnover', 'pressing']);
  // While Pressing is open, another category still tags.
  await press('e', 'KeyE');
  await expect.poll(categories).toEqual(['regain', 'turnover', 'pressing', 'shot']);
});

test('TAG-10: tags show in their lane; trimming an edge is saved and undoable', async () => {
  const window = await app.firstWindow();
  await createProjectFromUi(window, 'E2E Timeline');
  await importFixtureVideo(window);
  await expect(window.getByTestId('video-element')).toBeVisible({ timeout: 15_000 });
  await expect(window.getByTestId('timeline-ruler')).toBeVisible();

  // Q = Ballgewinn (lead 3 s / lag 5 s, clamped to the 5 s fixture) → 0–5000 ms.
  await window.evaluate(() => {
    globalThis.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'q', code: 'KeyQ', bubbles: true, cancelable: true }),
    );
  });
  const block = window.getByTestId('timeline-tag');
  await expect(block).toHaveCount(1);
  await expect(block).toHaveAttribute('data-end-ms', '5000');
  const lane = window.getByTestId('timeline-lane').filter({ has: block });
  await expect(lane).toHaveAttribute('data-lane', /^(Ballgewinn|Regain)$/);

  // Select (already selected by quick-assign), then drag the end handle to the left.
  await block.getByRole('button').click();
  const handle = window.getByTestId('timeline-trim-end');
  // Hovering waits until the handle stands still; a position read during a layout shift misses it.
  await handle.hover();
  const box = await handle.boundingBox();
  if (!box) throw new Error('no trim handle box');
  await window.mouse.down();
  await window.mouse.move(box.x - box.width * 20, box.y + box.height / 2, { steps: 5 });
  await window.mouse.up();

  const endAfterTrim = async (): Promise<number | undefined> =>
    (await window.evaluate(() => (window as unknown as { ofa: OfaApi }).ofa.tags.list()))[0]?.endMs;
  await expect.poll(endAfterTrim).toBeLessThan(5000);
  const trimmedEnd = await endAfterTrim();
  expect(trimmedEnd).toBeGreaterThanOrEqual(200);
  await expect(block).toHaveAttribute('data-end-ms', String(trimmedEnd));

  // One drag = one undo step.
  await window.evaluate(() => (window as unknown as { ofa: OfaApi }).ofa.edit.undo());
  await expect.poll(endAfterTrim).toBe(5000);
});

test('TAG-9: stats matrix counts, a cell narrows the tag list, CSV export', async () => {
  const window = await app.firstWindow();
  await createProjectFromUi(window, 'E2E Stats');
  await importFixtureVideo(window);
  await expect(window.getByTestId('video-element')).toBeVisible({ timeout: 15_000 });

  const press = (key: string): Promise<void> =>
    window.evaluate((k) => {
      globalThis.dispatchEvent(
        new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }),
      );
    }, key);
  await press('q'); // Ballgewinn
  await press('e'); // Abschluss
  await press('e'); // Abschluss
  await expect(window.getByTestId('timeline-tag')).toHaveCount(3);

  await window.getByRole('tab', { name: /^(Statistik|Stats)$/ }).click();
  // Default players × categories; nobody assigned → everything in the "no player" row.
  const shotCell = window.getByTestId('stats-cell-__none__-shot');
  await expect(shotCell).toHaveText('2');
  await expect(window.getByTestId('stats-cell-__none__-regain')).toHaveText('1');

  await window.getByTestId('stats-columns').selectOption('rating');
  await expect(window.getByTestId('stats-cell-__none__-__none__')).toHaveText('3');
  await window.getByTestId('stats-columns').selectOption('categories');

  await window.getByTestId('stats-export').click();
  await expect
    .poll(() =>
      existsSync(join(userDataDir, 'export.csv'))
        ? readFileSync(join(userDataDir, 'export.csv'), 'utf8')
        : '',
    )
    .toContain('no player;1;2;3');

  // ▶ is always visible (touch); starting a queue and then leaving the tab must pause the video.
  await window
    .getByRole('button', { name: /^(Play|Abspielen)/ })
    .first()
    .click();
  await window.getByTestId('stats-cell-__none__-shot').click();
  await expect
    .poll(() => window.getByTestId('video-element').evaluate((v: HTMLVideoElement) => v.paused))
    .toBe(true);
  await expect(window.getByRole('tab', { name: /^(Tags)$/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(window.getByTestId('tag-row')).toHaveCount(2);
  await expect(window.getByTestId('filter-selection')).toBeVisible();
  await window.getByTestId('filter-selection').click();
  await expect(window.getByTestId('tag-row')).toHaveCount(3);
});

test('TAG-5/6: pitch position + zone filter; Ctrl+L link, leads-to filter and undo', async () => {
  const window = await app.firstWindow();
  await createProjectFromUi(window, 'E2E Links');
  await importFixtureVideo(window);
  await expect(window.getByTestId('video-element')).toBeVisible({ timeout: 15_000 });

  const key = (k: string, ctrlKey = false): Promise<void> =>
    window.evaluate(
      ([k2, ctrl]) => {
        globalThis.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: k2,
            code: k2.length === 1 ? `Key${k2.toUpperCase()}` : k2,
            ctrlKey: ctrl,
            bubbles: true,
            cancelable: true,
          }),
        );
      },
      [k, ctrlKey] as const,
    );
  await key('q'); // Ballgewinn
  await key('e'); // Abschluss (inspector shows the last tag)
  await expect(window.getByTestId('timeline-tag')).toHaveCount(2);

  // TAG-5: click the attacking third, centre channel (x 90 %, y 50 %).
  const pitch = window.getByTestId('mini-pitch').locator('svg');
  await pitch.scrollIntoViewIfNeeded();
  const box = await pitch.boundingBox();
  if (!box) throw new Error('mini pitch not laid out');
  await window.mouse.click(box.x + box.width * 0.9, box.y + box.height * 0.5);
  await expect(window.getByTestId('pitch-zone')).toHaveText(/attacking third · centre/);
  await expect(window.getByTestId('pitch-marker')).toHaveCount(1);
  // A click must not steal focus: arrows keep seeking the video during a live match.
  await expect(window.getByTestId('mini-pitch')).not.toBeFocused();

  // TAG-6: Ctrl+L links the previous tag (regain) → current (shot).
  await key('l', true);
  await expect(window.getByTestId('tag-link-row')).toHaveCount(1);
  await expect(window.getByTestId('tag-link-row')).toContainText(/comes from/);

  await window.getByRole('tab', { name: /^(Tags)$/ }).click();
  await window.getByTestId('filter-toggle').click();
  await window.getByTestId('filter-zone-attacking-centre').click();
  await expect(window.getByTestId('tag-row')).toHaveCount(1);
  await window.getByTestId('filter-zone-attacking-centre').click();

  await window.getByTestId('filter-leads-to-shot').click();
  await expect(window.getByTestId('tag-row')).toHaveCount(1);
  await window.getByTestId('filter-linked-false').click();
  await expect(window.getByTestId('tag-row')).toHaveCount(0);
  await window.getByTestId('filter-linked-null').click();

  // Undo removes the link (last undoable action), so nothing leads to a shot any more.
  await key('z', true);
  await expect(window.getByTestId('tag-row')).toHaveCount(0);
  await expect(window.getByTestId('tag-link-row')).toHaveCount(0);
});

test('TAG-7/8: filter narrows the list, dims the timeline, and a saved filter survives restart', async () => {
  const window = await app.firstWindow();
  const projectPath = await createProjectFromUi(window, 'E2E Filters');
  await importFixtureVideo(window);
  await expect(window.getByTestId('video-element')).toBeVisible({ timeout: 15_000 });

  const press = (key: string): Promise<void> =>
    window.evaluate((k) => {
      globalThis.dispatchEvent(
        new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }),
      );
    }, key);
  await press('q'); // Ballgewinn
  await press('e'); // Abschluss
  await expect(window.getByTestId('timeline-tag')).toHaveCount(2);

  await window.getByRole('tab', { name: /^(Tags)$/ }).click();
  await expect(window.getByTestId('tag-row')).toHaveCount(2);

  // Note editing is keyboard reachable (focus the note cell, Enter to edit, Enter to save).
  const firstNote = window.getByTestId('tag-note').first();
  await firstNote.focus();
  await window.keyboard.press('Enter');
  await window.keyboard.type('Zu spät gepresst');
  await window.keyboard.press('Enter');
  await expect(window.getByTestId('tag-note').first()).toHaveText('Zu spät gepresst');

  await window.getByTestId('filter-toggle').click();
  await window.getByTestId('filter-category-shot').click();
  await expect(window.getByTestId('tag-row')).toHaveCount(1);
  await expect(window.locator('[data-testid="timeline-tag"][data-dimmed="true"]')).toHaveCount(1);

  await window.getByTestId('filter-save-as').click();
  await window.getByTestId('filter-save-name').fill('Nur Abschlüsse');
  await window.getByTestId('filter-save-submit').click();
  await expect(window.getByTestId('filter-saved')).toHaveValue(/.+/);

  // Saving again under the same name (any case) overwrites instead of duplicating.
  await window.getByTestId('filter-save-as').click();
  await window.getByTestId('filter-save-name').fill('nur abschlüsse');
  await expect(window.getByTestId('filter-overwrite-hint')).toBeVisible();
  await expect(window.getByTestId('filter-save-submit')).toHaveText(/^(Überschreiben|Overwrite)$/);
  await window.getByTestId('filter-save-submit').click();
  await expect(window.getByTestId('filter-saved').locator('option')).toHaveCount(2);

  // Time range applies on Enter only; a "from" after both tags hides everything, invalid text
  // reverts to the value in effect.
  const from = window.getByTestId('filter-fromMs');
  await from.fill('1:00');
  await expect(window.getByTestId('tag-row')).toHaveCount(1);
  await from.press('Enter');
  await expect(window.getByTestId('tag-row')).toHaveCount(0);
  await from.fill('');
  await from.press('Enter');
  await expect(window.getByTestId('tag-row')).toHaveCount(1);
  await from.fill('1:7');
  await from.press('Enter');
  await expect(from).toHaveValue('');

  // Text search narrows within the active filter (AND across groups); nothing matches here.
  await window.getByTestId('filter-text').fill('zzz');
  await expect(window.getByTestId('tag-row')).toHaveCount(0);

  await app.close();
  app = await launch();
  const restarted = await app.firstWindow();
  await restarted
    .getByRole('button', { name: /^E2E Filters/ })
    .first()
    .click();
  // The Tags tab is remembered in the layout; filters start empty in a new session.
  await expect(restarted.getByTestId('tag-row')).toHaveCount(2);
  await restarted.getByTestId('filter-toggle').click();
  // The overwrite kept the typed spelling.
  await restarted.getByTestId('filter-saved').selectOption({ label: 'nur abschlüsse' });
  await expect(restarted.getByTestId('tag-row')).toHaveCount(1);
  const current = await restarted.evaluate(() =>
    (window as unknown as { ofa: OfaApi }).ofa.project.current(),
  );
  expect(current?.path).toBe(projectPath);
});

test('TAG-1: starter template fills the tag panel; import activates buttons/hotkeys', async () => {
  const window = await app.firstWindow();
  // Category names follow the UI language. Writing the setting via IPC alone left the renderer in
  // the launch language (en-US) and raced on CI, so switch through the settings dialog.
  await window.getByRole('button', { name: /^(Einstellungen|Settings)$/ }).click();
  await window.getByRole('combobox').first().selectOption('de');
  await expect(window.locator('html')).toHaveAttribute('lang', 'de');
  await window.keyboard.press('Escape');
  await createProjectFromUi(window, 'E2E Tags');

  // Auto-activates Spielanalyse on first open.
  await expect(window.getByTestId('tag-template-select')).toHaveValue('starter-spielanalyse');
  const panel = window.getByTestId('tag-panel-buttons');
  await expect(panel.getByRole('button', { name: /Ballgewinn \[Q\]/ })).toBeVisible();
  await expect(panel.getByRole('button', { name: /Pressing \[D\]/ })).toBeVisible();

  // Switch starter via the select.
  await window.getByTestId('tag-template-select').selectOption('starter-torwart');
  await expect(panel.getByRole('button', { name: /Parade \[Q\]/ })).toBeVisible();
  await expect(panel.getByRole('button', { name: /Mitspielen \[D\]/ })).toBeVisible();

  // Import JSON (Standards) → new user template → set active snapshot → panel updates.
  const imported = await window.evaluate(async () => {
    const ofa = (window as unknown as { ofa: OfaApi }).ofa;
    const standards = await ofa.template.get('starter-standards');
    if (!standards) return { ok: false as const, reason: 'missing-starter' };
    const result = await ofa.template.import(JSON.stringify(standards));
    if (!result.ok) return { ok: false as const, reason: result.error };
    const document = JSON.parse(JSON.stringify(result.template)) as Record<string, unknown>;
    const active = await ofa.template.setActive({
      templateId: result.template.id,
      document,
    });
    if (!active.ok) return { ok: false as const, reason: active.error };
    return {
      ok: true as const,
      id: result.template.id,
      firstHotkey: result.template.categories[0]?.hotkey,
      firstNameDe: result.template.categories[0]?.name.de,
    };
  });
  expect(imported.ok).toBe(true);
  if (!imported.ok) throw new Error(imported.reason);

  await window.reload();
  await expect(window.getByRole('heading', { name: tagPanelHeading })).toBeVisible();
  await expect(window.getByTestId('tag-template-select')).toHaveValue(imported.id);
  await expect(
    window.getByTestId('tag-panel-buttons').getByRole('button', {
      name: new RegExp(`${imported.firstNameDe} \\[${imported.firstHotkey}\\]`),
    }),
  ).toBeVisible();
});

test('IO-1: export Sportscode XML with options', async () => {
  const window = await app.firstWindow();
  await createProjectFromUi(window, 'E2E Sportscode');
  await importFixtureVideo(window);
  await expect(window.getByTestId('video-element')).toBeVisible({ timeout: 15_000 });

  const press = (key: string): Promise<void> =>
    window.evaluate((k) => {
      globalThis.dispatchEvent(
        new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }),
      );
    }, key);
  await press('q'); // Ballgewinn
  await press('e'); // Abschluss (Shot)
  await press('e');
  await expect(window.getByTestId('timeline-tag')).toHaveCount(3);

  const exportPath = join(userDataDir, 'export.csv');
  const readExport = (): string => (existsSync(exportPath) ? readFileSync(exportPath, 'utf8') : '');
  const openDialog = async (): Promise<void> => {
    await window.getByTestId('project-menu').click();
    await window.getByTestId('project-menu-export-sportscode').click();
    await expect(window.getByTestId('sportscode-export-submit')).toBeVisible();
  };

  await openDialog();
  // No filter yet: "current filter" is disabled.
  await expect(window.getByTestId('sportscode-scope-filter')).toBeDisabled();
  await window.getByTestId('sportscode-anonymise').check();
  await expect(window.getByTestId('sportscode-anonymise-note-warning')).toBeVisible();
  await window.getByTestId('sportscode-language').selectOption('en');
  await window.getByTestId('sportscode-export-submit').click();
  await expect.poll(readExport).toContain('<ALL_INSTANCES>');
  const all = readExport();
  expect(all.match(/<instance>/g)).toHaveLength(3);
  expect(all).toContain('<code>Shot</code>');
  expect(all).toContain('<ROWS>');
  await expect(window.getByTestId('app-notice')).toContainText('export.csv');
  await expect(window.getByTestId('sportscode-export-submit')).toHaveCount(0);

  // Filter on category Shot, then export "current filter" (choices are remembered).
  rmSync(exportPath);
  await window.getByRole('tab', { name: /^(Tags)$/ }).click();
  await window.getByTestId('filter-toggle').click();
  await window.getByTestId('filter-category-shot').click();
  await expect(window.getByTestId('tag-row')).toHaveCount(2);
  await openDialog();
  await expect(window.getByTestId('sportscode-anonymise')).toBeChecked();
  await expect(window.getByTestId('sportscode-language')).toHaveValue('en');
  await window.getByTestId('sportscode-scope-filter').check();
  await window.getByTestId('sportscode-export-submit').click();
  await expect.poll(readExport).toContain('<ALL_INSTANCES>');
  expect(readExport().match(/<instance>/g)).toHaveLength(2);
});

test('IO-4: export project as OFA JSON and import it as a new project', async () => {
  const window = await app.firstWindow();
  await createProjectFromUi(window, 'E2E Export');
  await importFixtureVideo(window);
  await expect(window.getByTestId('video-element')).toBeVisible({ timeout: 15_000 });

  const key = (k: string, ctrlKey = false): Promise<void> =>
    window.evaluate(
      ([k2, ctrl]) => {
        globalThis.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: k2,
            code: k2.length === 1 ? `Key${k2.toUpperCase()}` : k2,
            ctrlKey: ctrl,
            bubbles: true,
            cancelable: true,
          }),
        );
      },
      [k, ctrlKey] as const,
    );
  await key('q'); // Ballgewinn
  await key('e'); // Abschluss
  await expect(window.getByTestId('timeline-tag')).toHaveCount(2);
  await key('l', true);
  await expect(window.getByTestId('tag-link-row')).toHaveCount(1);

  const exportPath = join(userDataDir, 'export.csv');
  await window.getByTestId('project-menu').click();
  await window.getByTestId('project-menu-export-ofa').click();
  await expect
    .poll(() => (existsSync(exportPath) ? readFileSync(exportPath, 'utf8') : ''))
    .toContain('"format": "ofa-project"');
  copyFileSync(exportPath, join(userDataDir, 'import.ofa.json'));

  await window.getByRole('button', { name: closeProjectButton }).click();
  await window.getByTestId('start-import-ofa').click();

  await expect(window.getByRole('heading', { name: tagPanelHeading })).toBeVisible();
  await window.getByRole('tab', { name: /^(Tags)$/ }).click();
  await expect(window.getByTestId('tag-row')).toHaveCount(2);
  await expect(window.getByText('E2E Export (2)').first()).toBeVisible();
});

test('IO-3: export tags as CSV with remembered options', async () => {
  const window = await app.firstWindow();
  await createProjectFromUi(window, 'E2E Tags CSV');
  await importFixtureVideo(window);
  await expect(window.getByTestId('video-element')).toBeVisible({ timeout: 15_000 });

  const press = (key: string): Promise<void> =>
    window.evaluate((k) => {
      globalThis.dispatchEvent(
        new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }),
      );
    }, key);
  await press('q');
  await press('e');
  await press('e');
  await expect(window.getByTestId('timeline-tag')).toHaveCount(3);

  const exportPath = join(userDataDir, 'export.csv');
  const readExport = (): string => (existsSync(exportPath) ? readFileSync(exportPath, 'utf8') : '');
  const openDialog = async (): Promise<void> => {
    await window.getByTestId('project-menu').click();
    await window.getByTestId('project-menu-export-tags-csv').click();
    await expect(window.getByTestId('tags-csv-export-submit')).toBeVisible();
  };

  await openDialog();
  await expect(window.getByTestId('tags-csv-scope-filter')).toBeDisabled();
  await window.getByTestId('tags-csv-language').selectOption('en');
  await window.getByTestId('tags-csv-export-submit').click();
  await expect.poll(readExport).toContain('Start;End;Start (s)');
  const all = readExport().replace(/^\uFEFF/, '');
  expect(
    all.split(/\r?\n/).filter((line) => line !== '' && !line.startsWith('Start;')),
  ).toHaveLength(3);
  await expect(window.getByTestId('app-notice')).toContainText('export.csv');

  rmSync(exportPath);
  await window.getByRole('tab', { name: /^(Tags)$/ }).click();
  await window.getByTestId('filter-toggle').click();
  await window.getByTestId('filter-category-shot').click();
  await expect(window.getByTestId('tag-row')).toHaveCount(2);
  await openDialog();
  await expect(window.getByTestId('tags-csv-language')).toHaveValue('en');
  await window.getByTestId('tags-csv-scope-filter').check();
  await window.getByTestId('tags-csv-export-submit').click();
  await expect.poll(readExport).toContain('Start;End;Start (s)');
  expect(
    readExport()
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/)
      .filter((line) => line !== '' && !line.startsWith('Start;')),
  ).toHaveLength(2);
});

test('IO-2: export Sportscode XML and import it as a new project', async () => {
  const window = await app.firstWindow();
  await createProjectFromUi(window, 'E2E Sportscode Import');
  await importFixtureVideo(window);
  await expect(window.getByTestId('video-element')).toBeVisible({ timeout: 15_000 });

  const press = (key: string): Promise<void> =>
    window.evaluate((k) => {
      globalThis.dispatchEvent(
        new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }),
      );
    }, key);
  await press('q');
  await press('e');
  await expect(window.getByTestId('timeline-tag')).toHaveCount(2);

  const exportPath = join(userDataDir, 'export.csv');
  await window.getByTestId('project-menu').click();
  await window.getByTestId('project-menu-export-sportscode').click();
  await expect(window.getByTestId('sportscode-export-submit')).toBeVisible();
  await window.getByTestId('sportscode-export-submit').click();
  await expect
    .poll(() => (existsSync(exportPath) ? readFileSync(exportPath, 'utf8') : ''))
    .toContain('<ALL_INSTANCES>');
  // Shared OFA_E2E_OPEN_PATH stub; the Sportscode importer reads bytes, not the extension.
  copyFileSync(exportPath, join(userDataDir, 'import.ofa.json'));

  await window.getByRole('button', { name: closeProjectButton }).click();
  await window.getByTestId('start-import-sportscode').click();

  await expect(window.getByRole('heading', { name: tagPanelHeading })).toBeVisible();
  const importedTags = await window.evaluate(() =>
    (window as unknown as { ofa: OfaApi }).ofa.tags.list(),
  );
  expect(importedTags).toHaveLength(2);
  await window.getByRole('tab', { name: /^(Tags)$/ }).click();
  await expect(window.getByTestId('tag-row')).toHaveCount(2);
});

test('SRC-3: pick two Drive videos, stream with seeking, download one', async () => {
  const fixturePath = join(__dirname, '..', 'test', 'fixtures', 'testsrc-5s.mp4');
  const fake = await startFakeGoogle([
    { id: 'fileAAAAAAAA1', name: '1. Halbzeit.mp4', path: fixturePath },
    { id: 'fileBBBBBBBB2', name: '2. Halbzeit.mp4', path: fixturePath },
  ]);
  try {
    // The fake Google is only honoured by an unpackaged build, wired at startup: relaunch.
    await app.close();
    app = await launch({ OFA_E2E_GOOGLE_BASE: fake.base });
    const window = await app.firstWindow();
    const tagCount = (): Promise<number> =>
      window.evaluate(
        async () => (await (window as unknown as { ofa: OfaApi }).ofa.tags.list()).length,
      );
    await createProjectFromUi(window, 'E2E Drive');

    // The OAuth client id is build-time only; e2e supplies its own through settings.
    const configured = await window.evaluate(() =>
      (window as unknown as { ofa: OfaApi }).ofa.drive.setClient({
        clientId: 'e2e.apps.googleusercontent.com',
        clientSecret: 'x',
      }),
    );
    expect(configured).toMatchObject({ configured: true, connected: false, customClient: true });

    await window.getByRole('button', { name: 'Import video…' }).first().click();
    await window.getByTestId('import-drive').click();

    await expect
      .poll(() =>
        window.evaluate(async () => {
          const list = await (window as unknown as { ofa: OfaApi }).ofa.source.list();
          return list.length;
        }),
      )
      .toBe(2);
    const listed = await window.evaluate(() =>
      (window as unknown as { ofa: OfaApi }).ofa.source.list(),
    );
    expect(listed.map((source) => source.label).sort()).toEqual([
      '1. Halbzeit.mp4',
      '2. Halbzeit.mp4',
    ]);
    for (const source of listed) {
      expect(source).toMatchObject({
        streaming: true,
        origin: { kind: 'drive' },
        copied: false,
      });
    }
    await expect(window.getByTestId('source-drive-badge')).toBeVisible();
    await expect(window.getByTestId('angle-button')).toHaveCount(2);

    // Streaming: metadata arrives, the whole file is seekable (Range forwarded) and a seek sticks.
    await window.waitForFunction(() => {
      const el = document.querySelector('[data-testid="video-element"]');
      return el instanceof HTMLVideoElement && el.readyState >= 1 && Number.isFinite(el.duration);
    });
    const stream = await window.evaluate(() => {
      const el = document.querySelector('[data-testid="video-element"]');
      if (!(el instanceof HTMLVideoElement)) throw new Error('missing video');
      const { seekable } = el;
      return {
        src: el.currentSrc,
        duration: el.duration,
        seekableEnd: seekable.length > 0 ? seekable.end(seekable.length - 1) : 0,
      };
    });
    expect(stream.src).toContain('/drive/');
    expect(stream.seekableEnd).toBeCloseTo(stream.duration, 1);
    await window.evaluate(() => {
      const video = document.querySelector('[data-testid="video-element"]');
      if (!(video instanceof HTMLVideoElement)) throw new Error('missing video');
      video.pause();
      video.currentTime = 1;
    });
    await window.waitForFunction(() => {
      const video = document.querySelector('[data-testid="video-element"]');
      return video instanceof HTMLVideoElement && Math.abs(video.currentTime - 1) < 0.05;
    });
    expect(
      fake.mediaRequests.some((request) => request.range !== null && request.status === 206),
    ).toBe(true);

    // A drive id nobody registered is not served (no open proxy to the user's Drive).
    const unknown = await app.evaluate(async ({ net }, src) => {
      const response = await net.fetch(src.replace(/\/drive\/[^/?#]+/, '/drive/not-a-source'));
      return response.status;
    }, stream.src);
    expect(unknown).toBe(404);

    // Tag while streaming, then download: the tag must survive and the source becomes local.
    await window.evaluate(() => {
      globalThis.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'q', code: 'KeyQ', bubbles: true, cancelable: true }),
      );
    });
    await expect.poll(() => tagCount()).toBe(1);

    const activeId = await window.evaluate(() => {
      const el = document.querySelector('[data-testid="video-element"]');
      return el instanceof HTMLVideoElement ? (el.dataset.sourceId ?? '') : '';
    });
    expect(activeId).not.toBe('');
    await window.getByTestId('source-download').click();
    await expect
      .poll(
        () =>
          window.evaluate(async (id) => {
            const list = await (window as unknown as { ofa: OfaApi }).ofa.source.list();
            const source = list.find((item) => item.id === id);
            return source ? { copied: source.copied, streaming: source.streaming } : null;
          }, activeId),
        { timeout: 20_000 },
      )
      .toEqual({ copied: true, streaming: false });
    const after = await window.evaluate(() =>
      (window as unknown as { ofa: OfaApi }).ofa.source.list(),
    );
    expect(after.find((source) => source.id === activeId)?.origin).toMatchObject({ kind: 'drive' });
    expect(after.filter((source) => source.streaming)).toHaveLength(1);
    expect(await tagCount()).toBe(1);
    // The <video> remounts on the new local URL but keeps the playhead (was paused at 1 s).
    await window.waitForFunction(() => {
      const video = document.querySelector('[data-testid="video-element"]');
      return (
        video instanceof HTMLVideoElement &&
        video.currentSrc.includes('/media/') &&
        video.readyState >= 1 &&
        Math.abs(video.currentTime - 1) < 0.05
      );
    });

    const connected = await window.evaluate(() =>
      (window as unknown as { ofa: OfaApi }).ofa.drive.status(),
    );
    expect(connected).toMatchObject({
      configured: true,
      connected: true,
      account: 'e2e@example.test',
    });
    const signedOut = await window.evaluate(() =>
      (window as unknown as { ofa: OfaApi }).ofa.drive.signOut(),
    );
    expect(signedOut.connected).toBe(false);
    expect(fake.revokeCalls).toBe(1);

    // Two pick requests at once (retry, second window) import the picked files only once.
    const before = (
      await window.evaluate(() => (window as unknown as { ofa: OfaApi }).ofa.source.list())
    ).length;
    const results = await window.evaluate(() => {
      const ofa = (window as unknown as { ofa: OfaApi }).ofa;
      return Promise.all([ofa.drive.pick(), ofa.drive.pick()]);
    });
    expect(results.map((result) => result.ok)).toEqual([true, true]);
    const total = (
      await window.evaluate(() => (window as unknown as { ofa: OfaApi }).ofa.source.list())
    ).length;
    expect(total).toBe(before + 2);
  } finally {
    await fake.close();
  }
});

test('SRC-2: paste a YouTube link, seek/tag, download a local copy', async () => {
  const fixturePath = join(__dirname, '..', 'test', 'fixtures', 'testsrc-5s.mp4');
  const fake = await startFakeYoutubeEmbed(fixturePath);
  const fakeYtdlp = join(__dirname, 'fake-ytdlp.mjs');
  try {
    await app.close();
    app = await launch({
      OFA_E2E_YOUTUBE_EMBED_BASE: fake.base,
      OFA_E2E_YTDLP: fakeYtdlp,
      OFA_E2E_YTDLP_FIXTURE: fixturePath,
    });
    const window = await app.firstWindow();
    await createProjectFromUi(window, 'E2E YouTube');
    await window.getByRole('button', { name: 'Import video…' }).first().click();
    await window
      .getByTestId('import-youtube-url')
      .fill('https://www.youtube.com/watch?v=dQw4w9wgGcQ');
    await window.getByTestId('import-youtube-add').click();
    await expect(window.getByTestId('source-youtube-badge')).toBeVisible();
    await expect(window.getByTestId('youtube-element')).toBeVisible();
    await expect
      .poll(() =>
        window.evaluate(async () => {
          const list = await (window as unknown as { ofa: OfaApi }).ofa.source.list();
          return list[0]?.durationMs ?? 0;
        }),
      )
      .toBeGreaterThan(0);
    await window.evaluate(() => {
      globalThis.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'ArrowRight',
          code: 'ArrowRight',
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    await expect(window.getByTestId('timecode')).not.toHaveText('00:00:00.00');
    await window.evaluate(() => {
      globalThis.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'q', code: 'KeyQ', bubbles: true, cancelable: true }),
      );
    });
    const tagCount = (): Promise<number> =>
      window.evaluate(
        async () => (await (window as unknown as { ofa: OfaApi }).ofa.tags.list()).length,
      );
    await expect.poll(() => tagCount()).toBe(1);
    await window.getByTestId('source-download').click();
    await window.getByTestId('youtube-rights-confirm').click();
    const activeId = await window.evaluate(async () => {
      const list = await (window as unknown as { ofa: OfaApi }).ofa.source.list();
      return list[0]?.id ?? '';
    });
    await expect
      .poll(
        () =>
          window.evaluate(async (id) => {
            const list = await (window as unknown as { ofa: OfaApi }).ofa.source.list();
            const source = list.find((item) => item.id === id);
            return source ? { copied: source.copied, streaming: source.streaming } : null;
          }, activeId),
        { timeout: 20_000 },
      )
      .toEqual({ copied: true, streaming: false });
    const after = await window.evaluate(() =>
      (window as unknown as { ofa: OfaApi }).ofa.source.list(),
    );
    expect(after[0]?.origin).toMatchObject({ kind: 'youtube', videoId: 'dQw4w9wgGcQ' });
    expect(await tagCount()).toBe(1);
    await expect(window.getByTestId('video-element')).toBeVisible({ timeout: 15_000 });
    await window.waitForFunction(() => {
      const video = document.querySelector('[data-testid="video-element"]');
      return (
        video instanceof HTMLVideoElement &&
        video.currentSrc.includes('/media/') &&
        video.readyState >= 1 &&
        video.currentTime > 0.5
      );
    });
  } finally {
    await fake.close();
  }
});

/** Every file under `dir` (recursive), for the "URL never lands on disk" scan. */
function listFilesRecursive(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...listFilesRecursive(full));
    else out.push(full);
  }
  return out;
}

test('LIVE-2/3: record a live HLS link, play it, tag, stop → MP4 with segments kept', async () => {
  test.setTimeout(120_000);
  const fake = await startFakeLiveHls();
  const liveSecret = 'SeCr3tT0kenXyz';
  try {
    const window = await app.firstWindow();
    const projectPath = await createProjectFromUi(window, 'E2E Live');
    await window.getByRole('button', { name: 'Import video…' }).first().click();
    await window.getByTestId('live-url-input').fill(`${fake.url}?token=${liveSecret}`);
    await window.getByTestId('live-start').click();

    await expect(window.getByTestId('live-badge')).toBeVisible({ timeout: 20_000 });
    const elapsed = async (): Promise<string> =>
      (await window.getByTestId('live-elapsed').textContent()) ?? '';
    const first = await elapsed();
    await expect.poll(elapsed, { timeout: 15_000 }).not.toBe(first);

    // hls.js plays the local recording through a MediaSource blob.
    await window.waitForFunction(
      () => {
        const video = document.querySelector('[data-testid="video-element"]');
        return (
          video instanceof HTMLVideoElement &&
          video.readyState >= 2 &&
          video.currentSrc.startsWith('blob:')
        );
      },
      undefined,
      { timeout: 30_000 },
    );
    const time = (): Promise<number> =>
      window.evaluate(() => {
        const video = document.querySelector('[data-testid="video-element"]');
        return video instanceof HTMLVideoElement ? video.currentTime : 0;
      });
    const paused = await window.evaluate(() => {
      const video = document.querySelector('[data-testid="video-element"]');
      return video instanceof HTMLVideoElement ? video.paused : true;
    });
    if (paused) await window.keyboard.press('Space');
    const t0 = await time();
    await expect.poll(time, { timeout: 15_000 }).toBeGreaterThan(t0);

    const status = await window.evaluate(() =>
      (window as unknown as { ofa: OfaApi }).ofa.live.status(),
    );
    const recording = status.recordings[0];
    if (!recording) throw new Error('expected a recording');
    // The folder is named after the recording id, not the source id: derive it from mediaUrl
    // (ofa-media://<project>/recordings/<recId>/index.m3u8).
    const liveSources = await window.evaluate(() =>
      (window as unknown as { ofa: OfaApi }).ofa.source.list(),
    );
    const recDir = join(
      projectPath,
      ...(liveSources[0]?.mediaUrl.split('/').slice(3, 5) ?? ['missing']),
    );
    expect(recDir).toContain('recordings');
    expect(existsSync(join(recDir, 'index.m3u8'))).toBe(true);

    await window.evaluate(() => {
      globalThis.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'q', code: 'KeyQ', bubbles: true, cancelable: true }),
      );
    });
    const tagCount = (): Promise<number> =>
      window.evaluate(
        async () => (await (window as unknown as { ofa: OfaApi }).ofa.tags.list()).length,
      );
    await expect.poll(() => tagCount()).toBe(1);

    await window.getByTestId('live-stop').click();
    await window.getByTestId('live-stop-confirm').click();
    await expect
      .poll(
        () =>
          window.evaluate(async () => {
            const live = await (window as unknown as { ofa: OfaApi }).ofa.live.status();
            const rec = live.recordings[0];
            return rec ? { state: rec.state, segmentsKept: rec.segmentsKept } : null;
          }),
        { timeout: 30_000 },
      )
      .toEqual({ state: 'finalized', segmentsKept: true });

    const sources = await window.evaluate(() =>
      (window as unknown as { ofa: OfaApi }).ofa.source.list(),
    );
    expect(sources[0]).toMatchObject({ copied: true, streaming: false, origin: { kind: 'live' } });
    await window.waitForFunction(
      () => {
        const video = document.querySelector('[data-testid="video-element"]');
        return (
          video instanceof HTMLVideoElement &&
          video.currentSrc.includes('/media/') &&
          video.readyState >= 1
        );
      },
      undefined,
      { timeout: 20_000 },
    );
    expect(await tagCount()).toBe(1);

    // The URL's query token and path token (live links often carry them) must never be persisted
    // on disk; only the masked display form (host + playlist name) may appear.
    for (const file of listFilesRecursive(projectPath)) {
      if (/\.(ts|mp4)$/.test(file)) continue; // media payload, not metadata
      const text = readFileSync(file).toString('latin1');
      expect(text, file).not.toContain(liveSecret);
      expect(text, file).not.toContain(FAKE_LIVE_PATH_TOKEN);
    }

    await window.getByTestId('live-delete-segments').click();
    await window.getByTestId('live-delete-segments-confirm').click();
    await expect.poll(() => existsSync(recDir)).toBe(false);
  } finally {
    await fake.close();
  }
});

function parseElapsedSeconds(text: string): number {
  const parts = text.split(':').map((part) => Number(part));
  if (parts.some((part) => !Number.isFinite(part))) return 0;
  if (parts.length === 3) return (parts[0] ?? 0) * 3600 + (parts[1] ?? 0) * 60 + (parts[2] ?? 0);
  if (parts.length === 2) return (parts[0] ?? 0) * 60 + (parts[1] ?? 0);
  return parts[0] ?? 0;
}

test('LIVE-4: DVR rewind, delay badge, tag at displayed time, slow-mo, Back to LIVE', async () => {
  test.setTimeout(180_000);
  const fake = await startFakeLiveHls();
  try {
    const window = await app.firstWindow();
    await createProjectFromUi(window, 'E2E Live DVR');
    await window.getByRole('button', { name: 'Import video…' }).first().click();
    await window.getByTestId('live-url-input').fill(fake.url);
    await window.getByTestId('live-start').click();

    await expect(window.getByTestId('live-badge')).toBeVisible({ timeout: 20_000 });
    await expect
      .poll(
        async () =>
          parseElapsedSeconds((await window.getByTestId('live-elapsed').textContent()) ?? ''),
        { timeout: 25_000 },
      )
      .toBeGreaterThanOrEqual(10);

    await window.waitForFunction(
      () => {
        const video = document.querySelector('[data-testid="video-element"]');
        return (
          video instanceof HTMLVideoElement &&
          video.readyState >= 2 &&
          video.currentSrc.startsWith('blob:')
        );
      },
      undefined,
      { timeout: 30_000 },
    );

    const videoState = (): Promise<{ time: number; paused: boolean; rate: number }> =>
      window.evaluate(() => {
        const video = document.querySelector('[data-testid="video-element"]');
        if (!(video instanceof HTMLVideoElement)) return { time: 0, paused: true, rate: 1 };
        return { time: video.currentTime, paused: video.paused, rate: video.playbackRate };
      });

    if ((await videoState()).paused) await window.keyboard.press('Space');
    // Need more than 5 s of media so −5 s does not clamp to 0.
    await expect
      .poll(async () => (await videoState()).time, { timeout: 20_000 })
      .toBeGreaterThan(8);

    if (!(await videoState()).paused) await window.keyboard.press('Space');
    await expect.poll(async () => (await videoState()).paused).toBe(true);
    await expect
      .poll(async () => window.getByTestId('timecode').textContent(), { timeout: 5_000 })
      .not.toBe('00:00:00.00');

    expect((await videoState()).time).toBeGreaterThan(8);

    // Timeline span is the growing DVR length (source duration stays 0). A ruler click
    // must not clamp the playhead to 0.
    const ruler = window.getByTestId('timeline-ruler');
    const rulerBox = await ruler.boundingBox();
    expect(rulerBox).not.toBeNull();
    if (rulerBox) {
      await ruler.click({ position: { x: rulerBox.width * 0.25, y: rulerBox.height / 2 } });
      await expect
        .poll(async () => (await videoState()).time, { timeout: 5_000 })
        .toBeGreaterThan(0.5);
    }
    // A first live span of a few seconds must not lock fit at 10 ms/px. After ~18 s of
    // recording the whole span is wider than that frame zoom (~13 s on this 1440 px window).
    await expect
      .poll(
        async () =>
          parseElapsedSeconds((await window.getByTestId('live-elapsed').textContent()) ?? ''),
        { timeout: 20_000 },
      )
      .toBeGreaterThanOrEqual(18);
    if (!(await videoState()).paused) await window.keyboard.press('Space');
    await expect.poll(async () => (await videoState()).paused).toBe(true);
    const grownBox = await ruler.boundingBox();
    expect(grownBox).not.toBeNull();
    if (grownBox) {
      await ruler.click({ position: { x: grownBox.width * 0.92, y: grownBox.height / 2 } });
      await expect
        .poll(async () => (await videoState()).time, { timeout: 5_000 })
        .toBeGreaterThan(14);
    }
    // Zoom-out while already fitted is a no-op and must not stop whole-span follow.
    await window.getByRole('button', { name: /^(Zoom out|Herauszoomen)$/ }).click();
    await expect
      .poll(
        async () =>
          parseElapsedSeconds((await window.getByTestId('live-elapsed').textContent()) ?? ''),
        { timeout: 20_000 },
      )
      .toBeGreaterThanOrEqual(28);
    if (!(await videoState()).paused) await window.keyboard.press('Space');
    await expect.poll(async () => (await videoState()).paused).toBe(true);
    const afterZoomBox = await ruler.boundingBox();
    expect(afterZoomBox).not.toBeNull();
    if (afterZoomBox) {
      await ruler.click({
        position: { x: afterZoomBox.width * 0.92, y: afterZoomBox.height / 2 },
      });
      await expect
        .poll(async () => (await videoState()).time, { timeout: 5_000 })
        .toBeGreaterThan(20);
    }
    await window.getByTestId('back-to-live').click();
    await expect(window.getByTestId('back-to-live')).not.toHaveAttribute(
      'data-behind-live',
      'true',
      { timeout: 10_000 },
    );
    await expect.poll(async () => (await videoState()).paused).toBe(false);
    if (!(await videoState()).paused) await window.keyboard.press('Space');
    await expect.poll(async () => (await videoState()).paused).toBe(true);

    const beforeRewind = (await videoState()).time;
    expect(beforeRewind).toBeGreaterThan(8);
    await window.getByTestId('seek-back-5').click();
    await expect
      .poll(async () => (await videoState()).time, { timeout: 5_000 })
      .toBeLessThan(beforeRewind - 3);
    await expect.poll(async () => (await videoState()).time, { timeout: 5_000 }).toBeGreaterThan(1);

    await expect(window.getByTestId('back-to-live')).toHaveAttribute('data-behind-live', 'true', {
      timeout: 10_000,
    });
    await expect(window.getByTestId('live-delay')).toHaveText(/−00:\d{2}/);

    const rewound = await videoState();
    const liveElapsed = parseElapsedSeconds(
      (await window.getByTestId('live-elapsed').textContent()) ?? '',
    );
    await window.evaluate(() => {
      globalThis.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'q', code: 'KeyQ', bubbles: true, cancelable: true }),
      );
    });
    const tagCount = (): Promise<number> =>
      window.evaluate(
        async () => (await (window as unknown as { ofa: OfaApi }).ofa.tags.list()).length,
      );
    await expect.poll(() => tagCount()).toBe(1);
    const tagStartMs = await window.evaluate(async () => {
      const tags = await (window as unknown as { ofa: OfaApi }).ofa.tags.list();
      return tags[0]?.startMs ?? -1;
    });
    // Regain is a fixed tag with 3 s lead: start sits 3 s before the displayed playhead.
    const displayedMs = rewound.time * 1000;
    expect(Math.abs(tagStartMs - Math.max(0, displayedMs - 3000))).toBeLessThan(1500);
    expect(tagStartMs).toBeLessThan((liveElapsed - 5) * 1000);
    expect(tagStartMs).toBeGreaterThan(0);

    await window.getByTestId('speed-05').click();
    await expect(window.getByTestId('playback-rate')).toHaveText('0.5×');

    if (!(await videoState()).paused) await window.keyboard.press('Space');
    const beforeFrame = (await videoState()).time;
    await window.getByTestId('frame-forward').click();
    const afterFrame = (await videoState()).time;
    expect(afterFrame).toBeGreaterThan(0.5);
    expect(Math.abs(afterFrame - beforeFrame)).toBeLessThan(0.5);

    await window.getByTestId('transport-bar').click();
    await window.evaluate(() => {
      globalThis.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'End', code: 'End', bubbles: true, cancelable: true }),
      );
    });
    await expect(window.getByTestId('back-to-live')).not.toHaveAttribute(
      'data-behind-live',
      'true',
      {
        timeout: 10_000,
      },
    );
    await expect.poll(async () => (await videoState()).rate).toBe(1);
    await expect.poll(async () => (await videoState()).paused).toBe(false);
    const afterEnd = await videoState();
    expect(afterEnd.time).toBeGreaterThan(rewound.time + 2);
    expect(afterEnd.time).toBeGreaterThan(beforeRewind - 3);

    await window.getByTestId('seek-back-5').click();
    await expect(window.getByTestId('back-to-live')).toHaveAttribute('data-behind-live', 'true', {
      timeout: 10_000,
    });
    await window.getByTestId('back-to-live').click();
    await expect(window.getByTestId('back-to-live')).not.toHaveAttribute(
      'data-behind-live',
      'true',
      {
        timeout: 10_000,
      },
    );
    await expect.poll(async () => (await videoState()).rate).toBe(1);
    await expect.poll(async () => (await videoState()).paused).toBe(false);

    await window.getByTestId('live-stop').click();
    await window.getByTestId('live-stop-confirm').click();
    await expect
      .poll(
        () =>
          window.evaluate(async () => {
            const live = await (window as unknown as { ofa: OfaApi }).ofa.live.status();
            return live.recordings[0]?.state ?? null;
          }),
        { timeout: 30_000 },
      )
      .toBe('finalized');
  } finally {
    await fake.close();
  }
});

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createNetServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      server.close(() => {
        resolve(port);
      });
    });
  });
}

test('LIVE-2: record an RTSP link', async () => {
  test.setTimeout(120_000);
  const mediamtx = join(repoRoot, 'vendor', 'mediamtx', 'mediamtx.exe');
  test.skip(
    !existsSync(mediamtx),
    'vendor/mediamtx missing - run `pnpm mediamtx:fetch` (CI has it)',
  );
  const rtspPort = await freePort();
  const configDir = mkdtempSync(join(tmpdir(), 'ofa-e2e-mtx-'));
  const configPath = join(configDir, 'mediamtx.yml');
  writeFileSync(
    configPath,
    [
      'logLevel: error',
      'api: no',
      'metrics: no',
      'pprof: no',
      // Pinned v1.22.1 (scripts/mediamtx): no TLS/MoQ listeners, so no auto.crt/auto.key and no
      // fixed port (8892) that a second run could collide with.
      'rtspEncryption: "no"',
      'moq: no',
      'rtsp: yes',
      `rtspAddress: 127.0.0.1:${String(rtspPort)}`,
      'rtspTransports: [tcp]',
      'rtmp: no',
      'hls: no',
      'webrtc: no',
      'srt: no',
      'paths:',
      '  all_others:',
      '',
    ].join('\n'),
  );
  // cwd = temp dir so nothing mediamtx writes lands in the repo.
  const server = spawn(mediamtx, [configPath], {
    stdio: 'ignore',
    windowsHide: true,
    cwd: configDir,
  });
  let publisher: ReturnType<typeof spawn> | undefined;
  try {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    publisher = spawn(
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
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-pix_fmt',
        'yuv420p',
        '-g',
        '50',
        '-f',
        'rtsp',
        '-rtsp_transport',
        'tcp',
        `rtsp://127.0.0.1:${String(rtspPort)}/live`,
      ],
      { stdio: 'ignore', windowsHide: true },
    );
    // Wait until the stream is really readable (publisher registered), like the recorder's probe.
    const ffprobe = join(
      dirname(bundledFfmpeg),
      process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe',
    );
    const readable = (): boolean =>
      spawnSync(
        ffprobe,
        [
          '-v',
          'error',
          '-rtsp_transport',
          'tcp',
          '-show_streams',
          `rtsp://127.0.0.1:${String(rtspPort)}/live`,
        ],
        { timeout: 5000, windowsHide: true },
      ).status === 0;
    await expect.poll(readable, { timeout: 30_000, intervals: [500] }).toBe(true);

    const window = await app.firstWindow();
    await createProjectFromUi(window, 'E2E RTSP');
    const url = `rtsp://user:secret@127.0.0.1:${String(rtspPort)}/live`;
    const started = await window.evaluate(
      (value) => (window as unknown as { ofa: OfaApi }).ofa.live.start({ url: value }),
      url,
    );
    expect(started, `live.start answered ${JSON.stringify(started)}`).toMatchObject({ ok: true });

    const liveStatus = (): Promise<{ state: string; durationMs: number; display: string } | null> =>
      window.evaluate(async () => {
        const live = await (window as unknown as { ofa: OfaApi }).ofa.live.status();
        const rec = live.recordings[0];
        return rec ? { state: rec.state, durationMs: rec.durationMs, display: rec.display } : null;
      });
    await expect
      .poll(async () => (await liveStatus())?.durationMs ?? 0, { timeout: 15_000 })
      .toBeGreaterThan(0);
    const snapshot = await liveStatus();
    expect(snapshot?.state).toBe('recording');
    expect(snapshot?.display).toContain('***@');
    expect(snapshot?.display).not.toContain('secret');

    const sourceId = await window.evaluate(async () => {
      const live = await (window as unknown as { ofa: OfaApi }).ofa.live.status();
      return live.recordings[0]?.sourceId ?? '';
    });
    const stopped = await window.evaluate(
      (id) => (window as unknown as { ofa: OfaApi }).ofa.live.stop(id),
      sourceId,
    );
    expect(stopped).toMatchObject({ ok: true });
    await expect
      .poll(async () => (await liveStatus())?.state, { timeout: 30_000 })
      .toBe('finalized');
  } finally {
    if (publisher) killTree(publisher);
    killTree(server);
    rmSync(configDir, { recursive: true, force: true });
  }
});

// ---- M5 LIVE-1: web stream window -----------------------------------------------------------

/** The isolated web window of the web-stream source (served from the fake club site). */
async function findWebWindow(base: string): Promise<Page> {
  let found: Page | undefined;
  await expect
    .poll(
      () => {
        found = app.windows().find((w) => w.url().startsWith(base));
        return found !== undefined;
      },
      { timeout: 20_000 },
    )
    .toBe(true);
  if (!found) throw new Error('web window not found');
  return found;
}

async function openWebstream(window: Page, url: string): Promise<void> {
  await window.getByRole('button', { name: 'Import video…' }).first().click();
  await window.getByTestId('webstream-url-input').fill(url);
  await window.getByTestId('webstream-open').click();
}

async function loginInWebWindow(web: Page): Promise<void> {
  // Fake values: the fake club site accepts anything.
  await web.getByLabel('username').fill('analyst');
  await web.getByLabel('password').fill('not-a-real-password');
  await web.getByRole('button', { name: 'Sign in' }).click();
  await web.waitForURL(/\/match$/);
}

test('LIVE-1: log in on a club stream page, detect streams, record the best', async () => {
  test.setTimeout(180_000);
  const site = await startFakeClubSite();
  try {
    const window = await app.firstWindow();
    const projectPath = await createProjectFromUi(window, 'E2E Web Stream');
    await openWebstream(window, `${site.base}/`);

    const web = await findWebWindow(site.base);
    // The page is untrusted: no preload, so no `window.ofa`.
    expect(await web.evaluate(() => typeof (window as unknown as { ofa?: unknown }).ofa)).toBe(
      'undefined',
    );
    await loginInWebWindow(web);

    const panel = window.getByTestId('webstream-panel');
    await expect(panel).toBeVisible();
    const rows = panel.locator('[data-testid^="webstream-stream-"]');
    await expect(rows).toHaveCount(2, { timeout: 20_000 });
    const checks = panel.locator('input[type="checkbox"]');
    // Exactly one (the higher variant) is preselected.
    await expect
      .poll(() => checks.evaluateAll((els) => els.map((el) => (el as HTMLInputElement).checked)))
      .toHaveLength(2);
    const checked = await checks.evaluateAll((els) =>
      els.map((el) => (el as HTMLInputElement).checked),
    );
    expect(checked.filter(Boolean)).toHaveLength(1);
    const best = checked.indexOf(true);
    await expect(rows.nth(best)).toContainText('360p');

    const statusJson = await window.evaluate(async () =>
      JSON.stringify(await (window as unknown as { ofa: OfaApi }).ofa.webstream.status()),
    );
    expect(statusJson).not.toContain(site.cookieValue);
    expect(statusJson).not.toContain('/hls/');

    await window.getByTestId('webstream-record').click();
    await expect(window.getByTestId('live-badge')).toBeVisible({ timeout: 30_000 });
    await window.waitForFunction(
      () => {
        const video = document.querySelector('[data-testid="video-element"]');
        return video instanceof HTMLVideoElement && video.readyState >= 2;
      },
      undefined,
      { timeout: 30_000 },
    );
    const time = (): Promise<number> =>
      window.evaluate(() => {
        const video = document.querySelector('[data-testid="video-element"]');
        return video instanceof HTMLVideoElement ? video.currentTime : 0;
      });
    const paused = await window.evaluate(() => {
      const video = document.querySelector('[data-testid="video-element"]');
      return video instanceof HTMLVideoElement ? video.paused : true;
    });
    if (paused) await window.keyboard.press('Space');
    const t0 = await time();
    await expect.poll(time, { timeout: 15_000 }).toBeGreaterThan(t0);

    await window.getByTestId('live-stop').click();
    await window.getByTestId('live-stop-confirm').click();
    await expect
      .poll(
        () =>
          window.evaluate(async () => {
            const live = await (window as unknown as { ofa: OfaApi }).ofa.live.status();
            const rec = live.recordings[0];
            return rec ? { state: rec.state, segmentsKept: rec.segmentsKept } : null;
          }),
        { timeout: 40_000 },
      )
      .toEqual({ state: 'finalized', segmentsKept: true });
    const sources = await window.evaluate(() =>
      (window as unknown as { ofa: OfaApi }).ofa.source.list(),
    );
    expect(sources).toHaveLength(1);
    expect(sources[0]).toMatchObject({ copied: true, streaming: false, origin: { kind: 'live' } });

    // The session cookie only lives in the web partition and the recorder's argv.
    for (const file of listFilesRecursive(projectPath)) {
      if (/\.(ts|mp4)$/.test(file)) continue;
      expect(readFileSync(file).toString('latin1'), file).not.toContain(site.cookieValue);
    }
  } finally {
    await site.close();
  }
});

test('LIVE-1: DRM stream is listed but not recordable', async () => {
  test.setTimeout(120_000);
  const site = await startFakeClubSite();
  try {
    const window = await app.firstWindow();
    await createProjectFromUi(window, 'E2E Web DRM');
    await openWebstream(window, `${site.base}/drm`);
    await findWebWindow(site.base);

    const row = window.locator('[data-testid^="webstream-stream-"]');
    await expect(row).toHaveCount(1, { timeout: 20_000 });
    const testId = (await row.getAttribute('data-testid')) ?? '';
    const id = testId.replace('webstream-stream-', '');
    await expect(window.getByTestId(`webstream-drm-${id}`)).toBeVisible({ timeout: 20_000 });
    await expect(window.getByTestId(`webstream-check-${id}`)).toBeDisabled();
    await expect(window.getByTestId('webstream-record')).toBeDisabled();

    const result = await window.evaluate(
      (streamId) => (window as unknown as { ofa: OfaApi }).ofa.webstream.record([streamId]),
      id,
    );
    expect(result).toEqual({ ok: false, error: 'drm' });
    const live = await window.evaluate(() =>
      (window as unknown as { ofa: OfaApi }).ofa.live.status(),
    );
    expect(live.recordings).toHaveLength(0);
  } finally {
    await site.close();
  }
});

test('Settings: clear web logins', async () => {
  test.setTimeout(120_000);
  const site = await startFakeClubSite();
  try {
    const window = await app.firstWindow();
    await createProjectFromUi(window, 'E2E Web Logins');
    await openWebstream(window, `${site.base}/`);
    const web = await findWebWindow(site.base);
    await loginInWebWindow(web);
    await expect(window.locator('[data-testid^="webstream-stream-"]')).toHaveCount(2, {
      timeout: 20_000,
    });

    await window.getByRole('button', { name: /^(Einstellungen|Settings)$/ }).click();
    await window.getByTestId('settings-webstream-clear').click();
    await window.getByTestId('settings-webstream-clear-confirm').click();
    await expect(window.getByTestId('settings-webstream-result')).toBeVisible();
    await window.keyboard.press('Escape');

    // Without the cookie the club answers 403: the page's playlist request fails.
    await openWebstream(window, `${site.base}/match`);
    const web2 = await findWebWindow(site.base);
    await expect(web2.locator('body[data-fetch="403"]')).toBeAttached({ timeout: 20_000 });
    await expect(window.getByTestId('webstream-empty')).toBeVisible();
    const status = await window.evaluate(() =>
      (window as unknown as { ofa: OfaApi }).ofa.webstream.status(),
    );
    expect(status.streams).toHaveLength(0);
  } finally {
    await site.close();
  }
});

/** Opens the colour page in the web-stream window and records it through the picker. */
async function recordColorWindow(window: Page, base: string, audio: boolean): Promise<Page> {
  await openWebstream(window, `${base}/`);
  const web = await findWebWindow(base);
  await expect(window.getByTestId('webstream-panel')).toBeVisible();
  // Worst case for a Chromium window: fully covered by the app (it must keep painting).
  const ownTitle = await app.evaluate(({ BrowserWindow }) => {
    const windows = BrowserWindow.getAllWindows();
    const main = windows.find((w) => !w.webContents.getURL().startsWith('http'));
    const stream = windows.find((w) => w.webContents.getURL().startsWith('http'));
    if (!main || !stream) throw new Error('windows missing');
    stream.setBounds(main.getBounds());
    main.moveTop();
    // Unique per instance, so another running OFA (parallel tests) is not mistaken for this one.
    const title = `OFA own window ${String(process.pid)}`;
    main.setTitle(title);
    return title;
  });
  await window.getByTestId('webstream-capture-window').click();
  const dialog = window.getByTestId('window-capture-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('[data-testid^="window-capture-item-"]').first()).toBeVisible({
    timeout: 15_000,
  });
  // The web-stream window is preselected; the app itself is not offered.
  await expect(dialog.getByText(ownTitle)).toHaveCount(0);
  await window.getByTestId('window-capture-audio').setChecked(audio);
  await window.getByTestId('window-capture-start').click();
  await expect(window.getByTestId('live-badge')).toBeVisible({ timeout: 30_000 });
  return web;
}

const liveRecording = (window: Page) =>
  window.evaluate(
    async () => (await (window as unknown as { ofa: OfaApi }).ofa.live.status()).recordings[0],
  );

/** Dominant colour of the picture centre, sampled once per half second. */
function centreColours(file: string): string[] {
  const raw = execFileSync(
    bundledFfmpeg,
    // prettier-ignore
    ['-v', 'error', '-i', file, '-vf', 'fps=2,crop=200:200,scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'],
  );
  const colours: string[] = [];
  for (let i = 0; i + 2 < raw.length; i += 3) {
    const [r = 0, g = 0, b = 0] = raw.subarray(i, i + 3);
    colours.push(r > 150 && g < 90 && b < 90 ? 'red' : b > 150 && r < 90 && g < 90 ? 'blue' : '?');
  }
  return colours;
}

test('SRC-5: record a covered window, stop → MP4 with moving picture', async () => {
  test.setTimeout(120_000);
  const page = await startFakeColorPage();
  try {
    const window = await app.firstWindow();
    const projectPath = await createProjectFromUi(window, 'E2E Window');
    await recordColorWindow(window, page.base, false);
    await expect
      .poll(async () => (await liveRecording(window))?.durationMs ?? 0, { timeout: 30_000 })
      .toBeGreaterThan(6_000);
    expect(await liveRecording(window)).toMatchObject({
      kind: 'window',
      state: 'recording',
      stalled: false,
      capturesAudio: false,
    });
    // DVR: the growing recording plays in the app.
    await window.waitForFunction(() => {
      const video = document.querySelector('[data-testid="video-element"]');
      return (
        video instanceof HTMLVideoElement && video.readyState >= 2 && video.videoWidth === 1920
      );
    });

    await window.getByTestId('live-stop').click();
    await window.getByTestId('live-stop-confirm').click();
    await expect
      .poll(async () => (await liveRecording(window))?.state, { timeout: 40_000 })
      .toBe('finalized');
    const mp4 = listFilesRecursive(join(projectPath, 'media')).find((f) => f.endsWith('.mp4'));
    if (!mp4) throw new Error('no mp4');
    const colours = centreColours(mp4);
    // Alternates every second: at least three changes in six seconds, not one frozen picture.
    const changes = colours.filter((c, i) => i > 0 && c !== colours[i - 1]).length;
    expect(colours.filter((c) => c !== '?').length, colours.join()).toBeGreaterThan(8);
    expect(changes, colours.join()).toBeGreaterThanOrEqual(3);
  } finally {
    await page.close();
  }
});

test('SRC-5: closing the recorded window keeps the match and explains it; app muted with sound', async () => {
  test.setTimeout(120_000);
  const page = await startFakeColorPage();
  try {
    const window = await app.firstWindow();
    await createProjectFromUi(window, 'E2E Window Closed');
    const web = await recordColorWindow(window, page.base, true);
    await expect
      .poll(async () => (await liveRecording(window))?.durationMs ?? 0, { timeout: 30_000 })
      .toBeGreaterThan(3_000);
    // CI machines may have no sound output: then the recording is silent and nothing is muted.
    const capturesAudio = (await liveRecording(window))?.capturesAudio ?? false;
    const muted = (): Promise<boolean> =>
      app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()
          .filter((w) => w.isVisible() && !w.webContents.getURL().startsWith('http'))
          .some((w) => w.webContents.isAudioMuted()),
      );
    expect(await muted()).toBe(capturesAudio);

    await web.close();
    await expect(window.getByTestId('live-window-closed')).toBeVisible({ timeout: 30_000 });
    await expect
      .poll(async () => (await liveRecording(window))?.state, { timeout: 40_000 })
      .toBe('finalized');
    expect((await liveRecording(window))?.error).toBe('window_closed');
    expect(await muted()).toBe(false);
    // The hidden capture window is gone too.
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
  } finally {
    await page.close();
  }
});

test('SRC-5: closing the app while a window is recorded quits and saves the MP4', async () => {
  test.setTimeout(120_000);
  const page = await startFakeColorPage();
  try {
    const window = await app.firstWindow();
    const projectPath = await createProjectFromUi(window, 'E2E Window Quit');
    await recordColorWindow(window, page.base, false);
    await expect
      .poll(async () => (await liveRecording(window))?.durationMs ?? 0, { timeout: 30_000 })
      .toBeGreaterThan(3_000);
    // The hidden capture window and the web-stream window must not keep the app alive.
    const closed = app.waitForEvent('close', { timeout: 40_000 });
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()
        .find((w) => w.getTitle().startsWith('OFA own window'))
        ?.close();
    });
    await closed;
    const mp4 = listFilesRecursive(join(projectPath, 'media')).find((f) => f.endsWith('.mp4'));
    if (!mp4) throw new Error('no mp4');
    expect(centreColours(mp4).length).toBeGreaterThan(4);
  } finally {
    await page.close();
  }
});

test('a second start with the same profile shows the open window and ends', async () => {
  const window = await app.firstWindow();
  await window.waitForLoadState();
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.minimize();
  });
  const executable = await app.evaluate(() => process.execPath);
  const second = spawnSync(executable, [join(__dirname, '..', 'out', 'main', 'index.js')], {
    env: { ...process.env, OFA_USER_DATA_DIR: userDataDir, OFA_PROJECTS_DIR: projectsDir },
    timeout: 20_000,
  });
  expect(second.status).toBe(0);
  await expect
    .poll(() =>
      app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isMinimized()),
    )
    .toBe(false);
});

test('SYS-5: the diagnostics file has the errors, but no names or paths', async () => {
  const target = join(projectsDir, 'diagnose.txt');
  await app.close();
  app = await launch({ OFA_E2E_SAVE_PATH: target });
  const window = await app.firstWindow();
  await createProjectFromUi(window, 'Geheimes Spiel');
  await app.evaluate(({ app: main }) => {
    console.error('Import failed', new Error(`open '${main.getPath('userData')}\\Muster.mp4'`));
  });
  await window.evaluate(() => {
    console.error('window error for https://club.example/live?token=abc123');
  });
  await window.getByRole('button', { name: settingsButton }).click();
  await window.getByTestId('settings-diagnostics-export').click();
  await expect(window.getByTestId('settings-diagnostics-result')).toHaveText(/Gespeichert|Saved/);

  const text = readFileSync(target, 'utf8');
  expect(text).toContain('ERROR Import failed Error: open');
  expect(text).toContain('[window] window error for <url>');
  expect(text).toMatch(/Version: \d+\.\d+\.\d+/);
  expect(text).not.toMatch(/Geheimes|Muster|club\.example|abc123|[A-Z]:\\/);
  expect(text.toLowerCase()).not.toContain(userInfo().username.toLowerCase());
});

test('SYS-4: a crash is offered at the next start, only with consent', async () => {
  const crash = async (): Promise<void> => {
    const window = await app.firstWindow();
    await expect(window.getByRole('heading', { name: startHeading })).toBeVisible();
    await app.evaluate(async ({ BrowserWindow }) => {
      const contents = BrowserWindow.getAllWindows()[0]?.webContents;
      const gone = new Promise((resolve) => contents?.once('render-process-gone', resolve));
      contents?.forcefullyCrashRenderer();
      await gone;
    });
    await app.close();
    app = await launch();
  };
  await crash();
  let window = await app.firstWindow();
  await expect(window.getByRole('heading', { name: startHeading })).toBeVisible();
  await expect(window.getByTestId('crash-banner')).toHaveCount(0);

  await window.getByRole('button', { name: settingsButton }).click();
  await window.getByTestId('settings-crash-reports').click();
  await expect(window.getByTestId('settings-crash-reports')).toBeChecked();
  await window.keyboard.press('Escape');
  await crash();

  window = await app.firstWindow();
  await expect(window.getByTestId('crash-banner')).toBeVisible();
  const toggleConsent = async (on: boolean): Promise<void> => {
    await window.getByRole('button', { name: settingsButton }).click();
    const box = window.getByTestId('settings-crash-reports');
    await box.click();
    await expect(box).toBeChecked({ checked: on });
    await window.keyboard.press('Escape');
    await expect(box).toHaveCount(0);
  };
  // Withdrawing consent deletes the report for good.
  await toggleConsent(false);
  await expect(window.getByTestId('crash-banner')).toHaveCount(0);
  await toggleConsent(true);
  await expect(window.getByTestId('crash-banner')).toHaveCount(0);
  await crash();

  window = await app.firstWindow();
  await window.getByTestId('crash-banner').getByRole('button').first().click();
  await expect(window.getByTestId('crash-report-text')).toContainText('Crash (window)');
  // Stand-ins: the test must not touch the developer's clipboard or open a browser.
  await app.evaluate(({ clipboard, shell }) => {
    const calls: string[] = [];
    (globalThis as { reportCalls?: string[] }).reportCalls = calls;
    clipboard.writeText = (text) => {
      calls.push(text);
      return Promise.resolve();
    };
    shell.openExternal = (url) => {
      calls.push(url);
      return Promise.resolve();
    };
  });
  await window.getByTestId('crash-report-github').click();
  await expect(window.getByTestId('crash-banner')).toHaveCount(0);
  const calls = await app.evaluate(() => (globalThis as { reportCalls?: string[] }).reportCalls);
  expect(calls).toEqual([
    expect.stringContaining('Crash (window)'),
    'https://github.com/Forsti37/OpenFootballAnalyzer/issues/new',
  ]);
});

test('SYS-3: finds, downloads and prepares an update; a broken one is discarded', async () => {
  const msi = Buffer.from('not a real installer');
  let digest = createHash('sha256').update('something else').digest('hex');
  let feed = '';
  const server = createServer((request, response) => {
    if (request.url === '/latest') {
      const name = 'OpenFootballAnalyzer-99.0.0.msi';
      const browser_download_url = `${feed}/download/v99.0.0/${name}`;
      const asset = { name, size: msi.length, digest: `sha256:${digest}`, browser_download_url };
      response.end(JSON.stringify({ tag_name: 'v99.0.0', body: 'Neu: Test', assets: [asset] }));
    } else {
      response.end(msi);
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  feed = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  try {
    await app.close();
    app = await launch({ OFA_E2E_UPDATE_FEED: feed });
    const window = await app.firstWindow();
    await window.getByRole('button', { name: settingsButton }).click();
    const check = window.getByTestId('settings-update-check');
    const status = window.getByTestId('settings-update-status');
    await check.click();
    await expect(status).toHaveText(/beschädigt|damaged/);

    digest = createHash('sha256').update(msi).digest('hex');
    await check.click();
    await expect(status).toHaveText(/99\.0\.0 (wird beim Beenden installiert|will be installed)/);
    await expect(window.getByText('Neu: Test')).toBeVisible();
    await window.keyboard.press('Escape');
    await expect(window.getByTestId('update-ready-note')).toBeVisible();

    // Switched off, the update is neither announced nor installed.
    await window.getByRole('button', { name: settingsButton }).click();
    await window.getByTestId('settings-auto-update').click();
    await expect(status).toHaveText('');
    await window.keyboard.press('Escape');
    await expect(window.getByTestId('update-ready-note')).toHaveCount(0);
  } finally {
    server.close();
  }
});

test('the help button opens the guide in the language of the app', async () => {
  const window = await app.firstWindow();
  // Stand-in: the test must not open a browser.
  await app.evaluate(({ shell }) => {
    const calls: string[] = [];
    (globalThis as { helpCalls?: string[] }).helpCalls = calls;
    shell.openExternal = (url) => {
      calls.push(url);
      return Promise.resolve();
    };
  });
  const guide = (language: string): string =>
    `https://github.com/Forsti37/OpenFootballAnalyzer/blob/main/docs/guide/${language}/README.md`;
  const calls = () => app.evaluate(() => (globalThis as { helpCalls?: string[] }).helpCalls);
  await window.getByTestId('open-help').click();
  await expect.poll(calls).toEqual([guide('en')]);
  await window.getByRole('button', { name: settingsButton }).click();
  await window.getByRole('combobox').first().selectOption('de');
  await expect(window.locator('html')).toHaveAttribute('lang', 'de');
  await window.keyboard.press('Escape');
  await window.getByTestId('open-help').click();
  await expect.poll(calls).toEqual([guide('en'), guide('de')]);
});
