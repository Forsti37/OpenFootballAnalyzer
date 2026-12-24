// SPDX-License-Identifier: GPL-3.0-only
// M5 LIVE-5: rows for stretches without media. An open gap (`lost_until` null) belongs to a
// running reconnect; a recording never ends with one, because nothing follows it.
import type { LiveGap } from '@ofa/ipc';
import { and, eq, isNull } from 'drizzle-orm';
import { ulid } from 'ulid';
import { liveRecordings, recordingGaps, videoSources } from '../project/project-schema';
import type { ProjectService } from '../project/project-service';
import { orderAngles } from '../project/source-service';

type ProjectDb = NonNullable<ReturnType<ProjectService['database']>>;

const openGap = (recordingId: string) =>
  and(eq(recordingGaps.recordingId, recordingId), isNull(recordingGaps.lostUntil));

/** Keeps an already open gap (crash while reconnecting): the loss began back then. */
export function startGap(
  db: ProjectDb,
  recordingId: string,
  gap: { atMs: number; lostFrom: number },
): void {
  const existing = db.select().from(recordingGaps).where(openGap(recordingId)).get();
  if (existing) return;
  db.insert(recordingGaps)
    .values({ id: ulid(), recordingId, ...gap, lostUntil: null })
    .run();
}

export function closeGap(db: ProjectDb, recordingId: string, lostUntil: number): void {
  db.update(recordingGaps).set({ lostUntil }).where(openGap(recordingId)).run();
}

export function dropOpenGap(db: ProjectDb, recordingId: string): void {
  db.delete(recordingGaps).where(openGap(recordingId)).run();
}

export function gapsByRecording(db: ProjectDb): Map<string, LiveGap[]> {
  const result = new Map<string, LiveGap[]>();
  const rows = db.select().from(recordingGaps).orderBy(recordingGaps.id).all();
  for (const row of rows) {
    const list = result.get(row.recordingId) ?? [];
    list.push({
      atMs: Math.max(0, row.atMs),
      lostMs: row.lostUntil === null ? null : Math.max(0, row.lostUntil - row.lostFrom),
    });
    result.set(row.recordingId, list);
  }
  return result;
}

/** Closed gaps of the main video, whose own time is the master timeline. */
export function mainRecordingGaps(db: ProjectDb): { atMs: number; lostMs: number }[] {
  const main = orderAngles(db.select().from(videoSources).all())[0];
  if (!main) return [];
  const recording = db
    .select()
    .from(liveRecordings)
    .where(eq(liveRecordings.sourceId, main.id))
    .get();
  const gaps = recording ? (gapsByRecording(db).get(recording.id) ?? []) : [];
  return gaps.flatMap(({ atMs, lostMs }) => (lostMs === null ? [] : [{ atMs, lostMs }]));
}
