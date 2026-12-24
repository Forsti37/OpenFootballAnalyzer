// SPDX-License-Identifier: GPL-3.0-only
// Job progress events (CONTRIBUTING.md). Skeleton for ffmpeg copy/render/record jobs.
import { z } from 'zod';

export const jobStatusSchema = z.enum(['queued', 'running', 'succeeded', 'failed', 'cancelled']);
export type JobStatus = z.infer<typeof jobStatusSchema>;

export const jobProgressEventSchema = z.object({
  jobId: z.string().min(1),
  type: z.string().min(1),
  status: jobStatusSchema,
  /** 0..1 inclusive while running; 1 when succeeded. */
  progress: z.number().min(0).max(1),
  error: z.string().optional(),
});
export type JobProgressEvent = z.infer<typeof jobProgressEventSchema>;
