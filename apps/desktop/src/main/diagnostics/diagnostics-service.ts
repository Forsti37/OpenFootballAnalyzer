// SPDX-License-Identifier: GPL-3.0-only
// SYS-4/5: log lines, the crash report of the last run and the diagnostics text. Nothing here sends
// anything; the user sees the text and decides.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { z } from 'zod';
import { describeValue } from './describe-error';
import type { LogFile } from './log-file';
import type { Redact } from './redact';

/** The same line is written once in this time: one fast-repeating error must not push out the rest. */
const REPEAT_MS = 60_000;
const MAX_REMEMBERED = 200;

export type LogLevel = 'error' | 'warn' | 'info';
export type CrashKind = 'main' | 'window';

const crashSchema = z.object({ at: z.string(), text: z.string() });
export type CrashReport = z.infer<typeof crashSchema>;

export interface DiagnosticsService {
  log(level: LogLevel, ...values: unknown[]): void;
  /** Kept for the next start, only with the user's consent (SYS-4). */
  recordCrash(kind: CrashKind, reason: unknown): void;
  /** The report of an earlier run; null without one or without consent. */
  crashReport(): CrashReport | null;
  /** Drops the report shown now; a newer crash of this run stays for the next start. */
  dismissCrash(): void;
  /** Consent withdrawn: nothing may stay on the disk. */
  forgetCrashes(): void;
  /** Everything a developer needs, as one readable text. */
  exportText(): string;
}

export interface DiagnosticsOptions {
  logFile: LogFile;
  crashFile: string;
  redact: Redact;
  /** Version, Windows, processor and so on; label → value. */
  systemInfo: () => Record<string, string>;
  crashReportsEnabled: () => boolean;
  now?: () => Date;
}

export function createDiagnosticsService({
  logFile,
  crashFile,
  redact,
  systemInfo,
  crashReportsEnabled,
  now = () => new Date(),
}: DiagnosticsOptions): DiagnosticsService {
  const system = (): string =>
    redact(
      Object.entries(systemInfo())
        .map(([label, value]) => `${label}: ${value}`)
        .join('\n'),
    );
  const readCrash = (): CrashReport | null => {
    try {
      return crashSchema.parse(JSON.parse(readFileSync(crashFile, 'utf8')));
    } catch {
      return null;
    }
  };
  // Read once: a crash of this run belongs to the next start.
  let pending = readCrash();
  const forget = (): void => {
    pending = null;
    rmSync(crashFile, { force: true });
  };
  const recent = new Map<string, { at: number; skipped: number }>();
  /** null = written less than a minute ago; otherwise the line, with the number of skipped ones. */
  const withoutRepeats = (line: string): string | null => {
    const at = now().getTime();
    const last = recent.get(line);
    if (last && at - last.at < REPEAT_MS) {
      last.skipped += 1;
      return null;
    }
    if (recent.size >= MAX_REMEMBERED) recent.clear();
    recent.set(line, { at, skipped: 0 });
    return last?.skipped ? `${line} (+${String(last.skipped)} times)` : line;
  };

  const service: DiagnosticsService = {
    log: (level, ...values) => {
      // Called from catch blocks, also while recording: whatever goes wrong here stays here.
      try {
        const text = redact(values.map(describeValue).join(' '));
        const line = withoutRepeats(`${level.toUpperCase()} ${text}`);
        if (line !== null) logFile.append(`${now().toISOString()} ${line}`);
      } catch {
        // An error that cannot even be described.
      }
    },
    recordCrash: (kind, reason) => {
      service.log('error', `Crash (${kind})`, reason);
      try {
        if (!crashReportsEnabled()) return;
        const at = now().toISOString();
        const head = `Crash (${kind}) at ${at}`;
        const text = [head, system(), redact(describeValue(reason))].join('\n\n');
        mkdirSync(dirname(crashFile), { recursive: true });
        writeFileSync(crashFile, JSON.stringify({ at, text } satisfies CrashReport));
      } catch {
        // The log line above has to do.
      }
    },
    crashReport: () => (crashReportsEnabled() ? pending : null),
    dismissCrash: () => {
      if (readCrash()?.at === pending?.at) forget();
      pending = null;
    },
    forgetCrashes: forget,
    exportText: () => {
      const crash = crashReportsEnabled() ? readCrash() : null;
      return [
        'OpenFootballAnalyzer diagnostics',
        `Created: ${now().toISOString()}`,
        system(),
        ...(crash ? ['--- Last crash ---', crash.text] : []),
        '--- Log ---',
        logFile.read(),
      ].join('\n\n');
    },
  };
  return service;
}
