// SPDX-License-Identifier: GPL-3.0-only
// Runs the real helper, with a stand-in for msiexec and a copy of ping.exe as the running app.
import { spawn } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { launchInstallerAfterExit } from './launch-installer';

let dir: string;
beforeEach(() => {
  dir = join(mkdtempSync(join(tmpdir(), 'ofa-launch-')), "Jürgen's [PC] & $x");
  mkdirSync(dir);
});
afterEach(() => {
  rmSync(join(dir, '..'), { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

it.runIf(process.platform === 'win32')(
  'waits for the running app, passes the path on and notes a failure',
  { timeout: 40_000 },
  async () => {
    const exe = join(dir, 'OfaStandIn.exe');
    copyFileSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'PING.EXE'), exe);
    const log = join(dir, '..', 'arguments.txt');
    // In a plain folder: cmd.exe itself could not cope with the other one.
    const tool = join(dir, '..', 'stand-in.cmd');
    writeFileSync(tool, '@echo %* > "%~dp0arguments.txt"\r\n@exit /b 1603\r\n');
    const failuresFile = join(dir, 'failures.txt');
    const msi = join(dir, 'New Version.msi');

    const running = spawn(exe, ['-n', '60', '127.0.0.1'], { stdio: 'ignore' });
    try {
      launchInstallerAfterExit({ msi, exe, failuresFile, tool });
      await new Promise((resolve) => setTimeout(resolve, 5000));
      expect(existsSync(log)).toBe(false);
    } finally {
      running.kill();
    }
    await vi.waitFor(
      () => {
        expect(readFileSync(failuresFile, 'utf8').trim()).toBe('1603');
      },
      { timeout: 20_000, interval: 200 },
    );
    expect(readFileSync(log, 'latin1')).toMatch(/^\/i ".*New Version\.msi" \/passive \/norestart/);
  },
);
