// SPDX-License-Identifier: GPL-3.0-only
// SYS-3: the MSI as a user gets it — install, use, upgrade, uninstall. Everything here acts on the
// real user profile (%LOCALAPPDATA%, %APPDATA%, Documents), so it runs on throwaway CI machines
// only and refuses to start where OFA is already installed or has data.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test';
import type { OfaApi } from '@ofa/ipc';
import { launchInstallerAfterExit } from '../src/main/update/launch-installer';

const releaseDir = join(__dirname, '..', 'release');
const installDir = join(process.env.LOCALAPPDATA ?? '', 'Programs', 'OpenFootballAnalyzer');
const exe = join(installDir, 'OpenFootballAnalyzer.exe');
const userData = join(process.env.APPDATA ?? '', 'OpenFootballAnalyzer');
const fixture = join(__dirname, '..', 'test', 'fixtures', 'testsrc-5s.mp4');

/** Both installers from `pnpm dist` and `pnpm dist --app-version …`, older one first. */
function installers(): [string, string] {
  const files = readdirSync(releaseDir)
    .filter((file) => file.endsWith('.msi'))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const [older, newer, ...rest] = files;
  if (!older || !newer || rest.length > 0) {
    throw new Error(`Expected exactly two installers in ${releaseDir}, found: ${files.join(', ')}`);
  }
  return [join(releaseDir, older), join(releaseDir, newer)];
}

const versionOf = (msi: string): string => /-(\d+\.\d+\.\d+)\.msi$/.exec(msi)?.[1] ?? '';

/**
 * Rejects on every exit code but 0. Not execFileSync: that also waits for processes left behind that
 * inherited its pipes, and blocks the time limits of the test meanwhile.
 */
function run(file: string, args: string[], timeout: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { stdio: 'ignore', timeout });
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${file} ${args.join(' ')} ended with ${String(code ?? signal)}`));
    });
  });
}

/** Without a UI, as the updater will do it. */
const msiexec = (action: '/i' | '/x', msi: string): Promise<void> =>
  run('msiexec.exe', [action, msi, '/qn', '/norestart'], 120_000);

/** Versions listed for OFA under "Apps & features"; an MSI writes them with four numbers. */
function listedVersions(): string[] {
  const script =
    "Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'," +
    "'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' " +
    "-ErrorAction SilentlyContinue | Where-Object DisplayName -like 'OpenFootballAnalyzer*' | " +
    'ForEach-Object { $_.DisplayVersion }; exit 0';
  return execFileSync('powershell.exe', ['-NoProfile', '-Command', script], { encoding: 'utf8' })
    .split(/\r?\n/)
    .filter((line) => line !== '');
}

/** The entry in the list appears before msiexec has finished. */
function installerRuns(): boolean {
  const script =
    "@(Get-CimInstance Win32_Process -Filter \"Name='msiexec.exe'\" | Where-Object CommandLine -like '*OpenFootballAnalyzer*').Count";
  const count = execFileSync('powershell.exe', ['-NoProfile', '-Command', script], {
    encoding: 'utf8',
  });
  return Number(count) > 0;
}

let app: ElectronApplication | undefined;

/** Like a user closing the window; an app that does not end is an error, not a wait. */
async function closeApp(): Promise<void> {
  const closing = app;
  app = undefined;
  if (!closing) return;
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      closing.process().kill();
      reject(new Error('The app did not end within 30 s'));
    }, 30_000);
  });
  await Promise.race([closing.close(), limit]).finally(() => {
    clearTimeout(timer);
  });
}

test.afterEach(closeApp);

test('install, use, upgrade and uninstall', async () => {
  if (!process.env.CI) throw new Error('Runs on CI only: it installs into the real user profile.');
  if (existsSync(installDir) || existsSync(userData)) throw new Error('OFA is already on this PC.');
  const [older, newer] = installers();

  await test.step('install into the user profile, with all licences and tools', async () => {
    await msiexec('/i', older);
    expect(listedVersions()).toEqual([`${versionOf(older)}.0`]);
    const resources = join(installDir, 'resources');
    for (const file of [
      'LICENSE.txt',
      'THIRD_PARTY.md',
      'npm-licenses.txt',
      'yt-dlp-licenses.txt',
    ]) {
      expect(existsSync(join(resources, 'licenses', file))).toBe(true);
    }
    execFileSync(join(resources, 'ffmpeg', 'ffmpeg.exe'), ['-version']);
    execFileSync(join(resources, 'yt-dlp', 'yt-dlp.exe'), ['--version']);
  });

  await test.step('create a project and import a video', async () => {
    app = await electron.launch({ executablePath: exe, args: ['--lang=en-US'] });
    const page = await app.firstWindow();
    expect(await app.evaluate(({ app: main }) => main.getPath('userData'))).toBe(userData);
    expect(await app.evaluate(({ app: main }) => main.getVersion())).toBe(versionOf(older));

    // The package carries neither our sources and tests nor a developer's Google client.
    const packed = await app.evaluate(({ app: main }) => {
      const fs = process.getBuiltinModule('fs');
      const bundle = fs.readFileSync(`${main.getAppPath()}/out/main/index.js`, 'utf8');
      return {
        root: fs.readdirSync(main.getAppPath()).sort(),
        modules: fs.readdirSync(`${main.getAppPath()}/node_modules`),
        hasGoogleClient: /GOCSPX-[\w-]{10}|\d{6,}-\w+\.apps\.googleusercontent/.test(bundle),
      };
    });
    expect(packed.root).toEqual(['node_modules', 'out', 'package.json']);
    expect(packed.modules).not.toContain('@ofa');
    expect(packed.hasGoogleClient).toBe(false);

    // Through the UI like a user: a call before the page has loaded would go unnoticed by it.
    await page.getByLabel('Name', { exact: true }).fill('Installed');
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Tag panel' })).toBeVisible();

    await page.evaluate(async () => {
      const { ofa } = window as unknown as { ofa: OfaApi };
      await ofa.settings.update({ language: 'de' });
      const input = document.createElement('input');
      input.type = 'file';
      input.id = 'e2e-file';
      document.body.append(input);
    });
    await page.setInputFiles('#e2e-file', fixture);
    await page.evaluate(async () => {
      const input = document.getElementById('e2e-file');
      const file = input instanceof HTMLInputElement ? input.files?.[0] : undefined;
      if (!file) throw new Error('no file selected');
      await (window as unknown as { ofa: OfaApi }).ofa.source.importFile(file, true);
    });
    // The bundled ffprobe read the file, and the app plays it.
    await page.waitForFunction(() => (document.querySelector('video')?.readyState ?? 0) >= 2);
  });

  await test.step('a second start ends at once', async () => {
    await run(exe, [], 30_000);
  });

  await test.step('upgrade keeps settings and projects', async () => {
    // Exactly what OFA does on quit: the helper must wait for the running app.
    const failuresFile = join(userData, 'updates', 'failed-test.txt');
    launchInstallerAfterExit({ msi: newer, exe, failuresFile });
    await new Promise((resolve) => setTimeout(resolve, 5000));
    expect(installerRuns()).toBe(false);
    expect(listedVersions()).toEqual([`${versionOf(older)}.0`]);
    await closeApp();
    await expect
      .poll(listedVersions, { timeout: 120_000, intervals: [2000] })
      .toEqual([`${versionOf(newer)}.0`]);
    await expect.poll(installerRuns, { timeout: 60_000, intervals: [1000] }).toBe(false);

    app = await electron.launch({ executablePath: exe, args: ['--lang=en-US'] });
    const page = await app.firstWindow();
    expect(await app.evaluate(({ app: main }) => main.getVersion())).toBe(versionOf(newer));
    const kept = await page.evaluate(async () => {
      const { ofa } = window as unknown as { ofa: OfaApi };
      const [recent] = await ofa.project.recent();
      const { language } = await ofa.settings.get();
      return { name: recent?.name, available: recent?.available, language };
    });
    expect(kept).toEqual({ name: 'Installed', available: true, language: 'de' });
  });

  await test.step('uninstall removes the app but never a project', async () => {
    await closeApp();
    await msiexec('/x', newer);
    expect(existsSync(exe)).toBe(false);
    expect(listedVersions()).toEqual([]);
    expect(existsSync(join(homedir(), 'Documents', 'OpenFootballAnalyzer', 'Installed.ofa'))).toBe(
      true,
    );
    expect(existsSync(join(userData, 'ofa.sqlite'))).toBe(true);
  });
});
