// SPDX-License-Identifier: GPL-3.0-only
import type { VideoSourceDto } from '@ofa/ipc';

/**
 * Why a source cannot be positioned to the frame (needed for aligning and picture-in-picture):
 * YouTube embeds and growing recordings. Null = it can.
 */
export function inexactReason(source: VideoSourceDto): 'afterRecording' | 'downloadFirst' | null {
  if (!source.streaming) return null;
  if (source.origin?.kind === 'live') return 'afterRecording';
  return source.origin?.kind === 'youtube' ? 'downloadFirst' : null;
}
