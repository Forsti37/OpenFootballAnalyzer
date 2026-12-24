// SPDX-License-Identifier: GPL-3.0-only
// SYS-5: `ofa.log` plus older parts `ofa.1.log` … in one folder. Written synchronously, so the
// last lines before a crash are there. Logging must never break the app: every error is ignored.
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { join } from 'node:path';

export interface LogFile {
  append(line: string): void;
  /** All parts, oldest line first. */
  read(): string;
}

export interface LogFileOptions {
  dir: string;
  maxBytes?: number;
  /** Including the current one. */
  parts?: number;
}

export function createLogFile({ dir, maxBytes = 1_000_000, parts = 5 }: LogFileOptions): LogFile {
  const part = (index: number): string =>
    join(dir, index === 0 ? 'ofa.log' : `ofa.${String(index)}.log`);
  let size: number | null = null;

  const rotate = (): void => {
    rmSync(part(parts - 1), { force: true });
    for (let index = parts - 2; index >= 0; index -= 1) {
      if (existsSync(part(index))) renameSync(part(index), part(index + 1));
    }
    size = 0;
  };

  return {
    append: (line) => {
      try {
        if (size === null) {
          mkdirSync(dir, { recursive: true });
          size = existsSync(part(0)) ? statSync(part(0)).size : 0;
        }
        const text = `${line}\n`;
        const bytes = Buffer.byteLength(text);
        if (size > 0 && size + bytes > maxBytes) rotate();
        appendFileSync(part(0), text, 'utf8');
        size += bytes;
      } catch {
        // For example a full disk while recording: the recording matters, the log does not.
      }
    },
    read: () => {
      let text = '';
      for (let index = parts - 1; index >= 0; index -= 1) {
        try {
          text += readFileSync(part(index), 'utf8');
        } catch {
          // This part does not exist (yet).
        }
      }
      return text;
    },
  };
}
