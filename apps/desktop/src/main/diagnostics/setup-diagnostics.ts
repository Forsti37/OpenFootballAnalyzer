// SPDX-License-Identifier: GPL-3.0-only
// The Electron side of SYS-4/5: feeds console output and crashes into the diagnostics service.
import { arch, cpus, homedir, hostname, release, totalmem, userInfo, version } from 'node:os';
import { basename, join } from 'node:path';
import { app, type WebContents } from 'electron';
import { createDiagnosticsService, type DiagnosticsService } from './diagnostics-service';
import { createLogFile } from './log-file';
import { createRedactor } from './redact';

export interface Diagnostics extends DiagnosticsService {
  /** Errors of the app window go into the same log; a crashed window becomes a crash report. */
  watchWindow(contents: WebContents): void;
}

function readGraphics(info: unknown): string {
  const devices = (
    info as { gpuDevice?: { active?: boolean; vendorId?: number; deviceId?: number }[] }
  ).gpuDevice;
  return (devices ?? [])
    .map(
      ({ active, vendorId = 0, deviceId = 0 }) =>
        `${vendorId.toString(16)}:${deviceId.toString(16)}${active ? ' (active)' : ''}`,
    )
    .join(', ');
}

/** Call after the userData path is final. The settings arrive later, with the database. */
export function setupDiagnostics(crashReportsEnabled: () => boolean): Diagnostics {
  const userData = app.getPath('userData');
  let graphics = 'unknown';
  void app
    .whenReady()
    .then(() => app.getGPUInfo('basic'))
    .then((info) => {
      graphics = readGraphics(info);
    })
    .catch(() => undefined);

  const service = createDiagnosticsService({
    logFile: createLogFile({ dir: join(userData, 'logs') }),
    crashFile: join(userData, 'last-crash.json'),
    redact: createRedactor({
      privateWords: [userInfo().username, basename(homedir()), hostname()],
      appRoot: app.getAppPath(),
    }),
    crashReportsEnabled,
    systemInfo: () => ({
      Version: app.getVersion(),
      Electron: process.versions.electron,
      Windows: `${version()} (${release()}, ${arch()})`,
      Processor: `${cpus()[0]?.model.trim() ?? 'unknown'} x ${String(cpus().length)}`,
      Memory: `${String(Math.round(totalmem() / 1024 ** 3))} GB`,
      Graphics: graphics,
      Language: app.getLocale(),
    }),
  });

  for (const level of ['error', 'warn'] as const) {
    const original = console[level].bind(console);
    console[level] = (...values: unknown[]) => {
      original(...values);
      service.log(level, ...values);
    };
  }
  // Only watches: Electron still shows its error dialog, as without us.
  process.on('uncaughtExceptionMonitor', (error) => {
    service.recordCrash('main', error);
  });
  process.on('unhandledRejection', (reason) => {
    console.error('Unhandled rejection', reason);
  });
  service.log('info', `Started ${app.getVersion()}`);

  return {
    ...service,
    watchWindow: (contents) => {
      contents.on('console-message', ({ level, message, sourceId, lineNumber }) => {
        if (level === 'error') {
          service.log('error', '[window]', message, `${sourceId}:${String(lineNumber)}`);
        }
      });
      contents.on('render-process-gone', (_event, { reason, exitCode }) => {
        if (reason !== 'clean-exit') {
          service.recordCrash('window', `${reason}, exit code ${String(exitCode)}`);
        }
      });
    },
  };
}
