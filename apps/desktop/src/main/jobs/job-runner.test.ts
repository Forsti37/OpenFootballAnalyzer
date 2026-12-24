// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import type { JobProgressEvent } from '@ofa/ipc';
import { JobRunner } from './job-runner';

function collectUntil(
  runner: JobRunner,
  predicate: (event: JobProgressEvent) => boolean,
): Promise<JobProgressEvent[]> {
  const events: JobProgressEvent[] = [];
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      off();
      reject(new Error('timeout waiting for job event'));
    }, 2000);
    const off = runner.onProgress((event) => {
      events.push(event);
      if (predicate(event)) {
        clearTimeout(timeout);
        off();
        resolve(events);
      }
    });
  });
}

describe('JobRunner', () => {
  it('runs a job, reports progress, and succeeds', async () => {
    const runner = new JobRunner();
    const done = collectUntil(runner, (e) => e.status === 'succeeded');

    const id = runner.start('copy-media', (ctx) => {
      ctx.reportProgress(0.5);
      expect(ctx.jobId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
      return Promise.resolve();
    });

    const events = await done;
    expect(runner.get(id)?.status).toBe('succeeded');
    expect(events.some((e) => e.jobId === id && e.status === 'queued')).toBe(true);
    expect(events.some((e) => e.status === 'running' && e.progress === 0.5)).toBe(true);
    expect(events.at(-1)?.progress).toBe(1);
  });

  it('cancels a running job via AbortSignal', async () => {
    const runner = new JobRunner();
    const done = collectUntil(runner, (e) => e.status === 'cancelled');

    const id = runner.start('slow', async (ctx) => {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, 5000);
        ctx.signal.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(new Error('aborted'));
        });
      });
    });

    expect(runner.cancel(id)).toBe(true);
    await done;
    expect(runner.get(id)?.status).toBe('cancelled');
    expect(runner.cancel(id)).toBe(false);
  });

  it('records failures', async () => {
    const runner = new JobRunner();
    const done = collectUntil(runner, (e) => e.status === 'failed');

    const id = runner.start('boom', () => Promise.reject(new Error('nope')));
    const events = await done;
    expect(events.at(-1)?.error).toBe('nope');
    expect(runner.get(id)?.error).toBe('nope');
  });
});
