// SPDX-License-Identifier: GPL-3.0-only
// An MSI cannot replace the files of a running app, and only an ended OFA has closed everything. So
// a small helper outlives OFA, waits until all its processes are gone and then starts the MSI.
import { spawn } from 'node:child_process';
import { join } from 'node:path';

const windows = process.env.SystemRoot ?? 'C:\\Windows';

/**
 * Values come in through the environment: no path is ever part of the script. It must not contain
 * double quotes or percent signs, because it is passed on by cmd.exe.
 */
const SCRIPT = [
  // Two quits in a row must not start two installers.
  "$mutex = New-Object Threading.Mutex($false, 'Local\\OpenFootballAnalyzerUpdate')",
  'if (-not $mutex.WaitOne(0)) { exit }',
  '$name = [IO.Path]::GetFileNameWithoutExtension($env:OFA_UPDATE_EXE)',
  '$end = (Get-Date).AddSeconds(60)',
  'while (Get-Process -Name $name -ErrorAction SilentlyContinue | Where-Object Path -eq $env:OFA_UPDATE_EXE) { if ((Get-Date) -gt $end) { exit }; Start-Sleep -Milliseconds 300 }',
  '$msi = [char]34 + $env:OFA_UPDATE_MSI + [char]34',
  "$run = Start-Process -FilePath $env:OFA_UPDATE_TOOL -ArgumentList '/i', $msi, '/passive', '/norestart' -Wait -PassThru",
  // 1641 and 3010: installed, Windows wants a restart.
  'if ($run.ExitCode -notin 0, 1641, 3010) { Add-Content -LiteralPath $env:OFA_UPDATE_FAILURES -Value $run.ExitCode }',
].join('; ');

export interface InstallerLaunch {
  msi: string;
  /** Gets one line per failed installation. */
  failuresFile: string;
  /** The app to wait for. */
  exe: string;
  /** Tests use a stand-in for msiexec. */
  tool?: string;
}

/** If OFA is started again meanwhile, the helper gives up after a minute and installs nothing. */
export function launchInstallerAfterExit({ msi, failuresFile, exe, tool }: InstallerLaunch): void {
  const powershell = join(windows, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  // `start` gives PowerShell a console of its own (hidden). Started directly it would either end
  // with OFA or, detached without a console, exit at once without running anything.
  const command = `start "" /min "${powershell}" -NoProfile -NonInteractive -WindowStyle Hidden -Command "${SCRIPT}"`;
  const child = spawn(join(windows, 'System32', 'cmd.exe'), ['/d', '/s', '/c', `"${command}"`], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    windowsVerbatimArguments: true,
    // Not the install folder: a folder in use cannot be replaced.
    cwd: windows,
    env: {
      ...process.env,
      OFA_UPDATE_MSI: msi,
      OFA_UPDATE_EXE: exe,
      OFA_UPDATE_FAILURES: failuresFile,
      OFA_UPDATE_TOOL: tool ?? join(windows, 'System32', 'msiexec.exe'),
    },
  });
  child.on('error', () => undefined);
  child.unref();
}
