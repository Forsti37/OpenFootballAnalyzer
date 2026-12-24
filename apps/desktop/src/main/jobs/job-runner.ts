// SPDX-License-Identifier: GPL-3.0-only
// Main-process job runner skeleton (CONTRIBUTING.md): progress events + cancel via AbortSignal.
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { jobProgressEventSchema, type JobProgressEvent, type JobStatus } from '@ofa/ipc';

export interface JobContext {
  readonly jobId: string;
  readonly signal: AbortSignal;
  /** Report progress in 0..1. Ignored after the job has finished. */
  reportProgress(progress: number): void;
}

export type JobHandler = (ctx: JobContext) => Promise<void>;

interface InternalJob {
  id: string;
  type: string;
  status: JobStatus;
  progress: number;
  error?: string;
  controller: AbortController;
}

export interface JobSnapshot {
  id: string;
  type: string;
  status: JobStatus;
  progress: number;
  error?: string;
}

interface JobRunnerEvents {
  progress: [JobProgressEvent];
}

export class JobRunner {
  private readonly jobs = new Map<string, InternalJob>();
  private readonly emitter = new EventEmitter<JobRunnerEvents>();

  onProgress(listener: (event: JobProgressEvent) => void): () => void {
    this.emitter.on('progress', listener);
    return () => {
      this.emitter.off('progress', listener);
    };
  }

  get(jobId: string): JobSnapshot | undefined {
    const job = this.jobs.get(jobId);
    if (!job) return undefined;
    return snapshot(job);
  }

  list(): JobSnapshot[] {
    return [...this.jobs.values()].map(snapshot);
  }

  /**
   * Starts a job immediately (no queue yet — skeleton). Returns the job id.
   * Handlers should honour `ctx.signal` and call `reportProgress`.
   */
  start(type: string, handler: JobHandler): string {
    const id = randomUUID();
    const controller = new AbortController();
    const job: InternalJob = {
      id,
      type,
      status: 'queued',
      progress: 0,
      controller,
    };
    this.jobs.set(id, job);
    this.emit(job);

    void this.run(job, handler);
    return id;
  }

  /** Requests cancellation. Returns false if the job is unknown or already finished. */
  cancel(jobId: string): boolean {
    const job = this.jobs.get(jobId);
    if (!job) return false;
    if (job.status !== 'queued' && job.status !== 'running') return false;
    job.controller.abort();
    return true;
  }

  private async run(job: InternalJob, handler: JobHandler): Promise<void> {
    job.status = 'running';
    this.emit(job);

    const ctx: JobContext = {
      jobId: job.id,
      signal: job.controller.signal,
      reportProgress: (progress: number) => {
        if (job.status !== 'running') return;
        const clamped = Math.min(1, Math.max(0, progress));
        job.progress = clamped;
        this.emit(job);
      },
    };

    try {
      await handler(ctx);
      if (job.controller.signal.aborted) {
        job.status = 'cancelled';
      } else {
        job.status = 'succeeded';
        job.progress = 1;
      }
    } catch (error) {
      if (job.controller.signal.aborted) {
        job.status = 'cancelled';
      } else {
        job.status = 'failed';
        job.error = error instanceof Error ? error.message : String(error);
      }
    }
    this.emit(job);
  }

  private emit(job: InternalJob): void {
    const event = jobProgressEventSchema.parse({
      jobId: job.id,
      type: job.type,
      status: job.status,
      progress: job.progress,
      ...(job.error !== undefined ? { error: job.error } : {}),
    });
    this.emitter.emit('progress', event);
  }
}

function snapshot(job: InternalJob): JobSnapshot {
  return {
    id: job.id,
    type: job.type,
    status: job.status,
    progress: job.progress,
    ...(job.error !== undefined ? { error: job.error } : {}),
  };
}
