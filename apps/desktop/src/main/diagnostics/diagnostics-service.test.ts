// SPDX-License-Identifier: GPL-3.0-only
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDiagnosticsService, type DiagnosticsService } from './diagnostics-service';
import { createLogFile } from './log-file';
import { createRedactor } from './redact';

let dir: string;
let enabled: boolean;
let time: number;
const crashFile = (): string => join(dir, 'crash.json');
/** A new app start with the same profile. */
const start = (): DiagnosticsService =>
  createDiagnosticsService({
    logFile: createLogFile({ dir: join(dir, 'logs') }),
    crashFile: crashFile(),
    redact: createRedactor({ privateWords: ['mmuster'], appRoot: 'C:\\app' }),
    systemInfo: () => ({ Version: '0.9.0', Profile: 'mmuster' }),
    crashReportsEnabled: () => enabled,
    now: () => new Date(time),
  });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ofa-diag-'));
  enabled = true;
  time = Date.parse('2026-12-24T12:00:00Z');
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('diagnostics', () => {
  it('exports system data and redacted log lines', () => {
    const diagnostics = start();
    diagnostics.log('error', 'Import failed', new Error("open 'D:\\Spiele\\Bergtal.mp4'"));
    const text = diagnostics.exportText();
    expect(text).toContain('Version: 0.9.0');
    expect(text).toContain('2026-12-24T12:00:00.000Z ERROR Import failed Error: open');
    expect(text).not.toMatch(/Bergtal|mmuster/);
  });

  it('offers a crash at the next start until it is dismissed', () => {
    const crashed = start();
    crashed.recordCrash('main', new Error('boom for mmuster'));
    expect(crashed.crashReport()).toBeNull();

    const next = start();
    expect(next.crashReport()?.text).toContain('boom for <private>');
    expect(next.exportText()).toContain('--- Last crash ---');
    next.dismissCrash();
    expect(next.crashReport()).toBeNull();
    expect(start().crashReport()).toBeNull();
  });

  it('keeps no report without consent, only the log line', () => {
    enabled = false;
    const crashed = start();
    crashed.recordCrash('window', 'crashed');
    expect(existsSync(crashFile())).toBe(false);
    expect(crashed.exportText()).toContain('Crash (window) crashed');
    expect(start().crashReport()).toBeNull();
  });

  it('never throws, whatever is logged', () => {
    const broken = Object.assign(new Error(), { message: undefined });
    const diagnostics = start();
    expect(() => {
      diagnostics.log('error', broken);
      diagnostics.recordCrash('main', broken);
    }).not.toThrow();
  });

  it('writes a repeated error once a minute, with the number of repeats', () => {
    const diagnostics = start();
    for (let index = 0; index < 50; index += 1) diagnostics.log('error', 'again');
    diagnostics.log('warn', 'other');
    time += 60_000;
    diagnostics.log('error', 'again');
    const lines = diagnostics
      .exportText()
      .split('\n')
      .filter((line) => line.includes('again'));
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('(+49 times)');
  });

  it('dismissing the old report keeps a crash of this run; withdrawing consent keeps nothing', () => {
    start().recordCrash('main', 'old');
    const running = start();
    time += 1000;
    running.recordCrash('window', 'new');
    running.dismissCrash();
    expect(running.crashReport()).toBeNull();
    expect(start().crashReport()?.text).toContain('new');
    running.forgetCrashes();
    expect(existsSync(crashFile())).toBe(false);
  });

  it('hides an older report when consent was withdrawn, and ignores a broken one', () => {
    start().recordCrash('main', 'x');
    enabled = false;
    expect(start().crashReport()).toBeNull();
    enabled = true;
    writeFileSync(crashFile(), '{broken');
    expect(start().crashReport()).toBeNull();
  });
});
