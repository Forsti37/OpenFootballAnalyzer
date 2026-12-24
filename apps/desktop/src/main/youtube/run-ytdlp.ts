// SPDX-License-Identifier: GPL-3.0-only
// Spawns yt-dlp with an argument array (never a shell). Cancel kills the process tree
// so a merge ffmpeg child cannot keep writing after abort.
import { spawn, type ChildProcess } from 'node:child_process';
import { classifyYtdlpFailure, parseYtdlpProgress, type YtdlpFailure } from './ytdlp-args';

export class YtdlpError extends Error {
  constructor(readonly code: YtdlpFailure) {
    super(code);
    this.name = 'YtdlpError';
  }
}

export interface RunYtdlpOptions {
  command: string;
  argsPrefix?: readonly string[];
  args: readonly string[];
  signal: AbortSignal;
  onProgress: (progress: number) => void;
}

function spawnCommand(command: string): {
  command: string;
  prefix: string[];
  extraEnv: NodeJS.ProcessEnv;
} {
  if (command.endsWith('.js') || command.endsWith('.mjs') || command.endsWith('.cjs')) {
    return {
      command: process.execPath,
      prefix: [command],
      extraEnv: { ELECTRON_RUN_AS_NODE: '1' },
    };
  }
  return { command, prefix: [], extraEnv: {} };
}

/** Kill yt-dlp and the ffmpeg merge child. Argument array, never a shell. */
export function killYtdlpTree(child: ChildProcess): void {
  const pid = child.pid;
  if (pid === undefined) {
    child.kill();
    return;
  }
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(pid), '/T', '/F'], {
      shell: false,
      windowsHide: true,
      stdio: 'ignore',
    });
    return;
  }
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    child.kill('SIGKILL');
  }
}

export function runYtdlp(options: RunYtdlpOptions): Promise<void> {
  const resolved = spawnCommand(options.command);
  const argv = [...resolved.prefix, ...(options.argsPrefix ?? []), ...options.args];
  return new Promise((resolve, reject) => {
    const child = spawn(resolved.command, argv, {
      shell: false,
      windowsHide: true,
      // New process group on Unix so abort can kill ffmpeg children too.
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, ...resolved.extraEnv },
    });
    let output = '';
    const onChunk = (chunk: Buffer): void => {
      const text = chunk.toString('utf8');
      output += text;
      for (const line of text.split(/\r?\n/)) {
        const progress = parseYtdlpProgress(line);
        if (progress !== null) options.onProgress(Math.min(0.99, progress));
      }
    };
    child.stdout.on('data', onChunk);
    child.stderr.on('data', onChunk);

    const onAbort = (): void => {
      killYtdlpTree(child);
    };
    if (options.signal.aborted) onAbort();
    else options.signal.addEventListener('abort', onAbort, { once: true });

    child.on('error', (error) => {
      options.signal.removeEventListener('abort', onAbort);
      reject(error);
    });
    child.on('close', (code) => {
      options.signal.removeEventListener('abort', onAbort);
      if (options.signal.aborted) {
        reject(new Error('cancelled'));
        return;
      }
      if (code === 0) {
        resolve();
        return;
      }
      reject(new YtdlpError(classifyYtdlpFailure(output)));
    });
  });
}
