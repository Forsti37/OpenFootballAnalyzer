// SPDX-License-Identifier: GPL-3.0-only
// Pure helpers for the live-recording UI (badge, polling decision, m3u8 detection).
import type { LiveRecordingStatus, LiveStatus } from '@ofa/ipc';

const ACTIVE_STATES: ReadonlySet<LiveRecordingStatus['state']> = new Set([
  'recording',
  'reconnecting',
  'stopping',
  'finalizing',
]);

export function isActiveRecording(recording: LiveRecordingStatus): boolean {
  return ACTIVE_STATES.has(recording.state);
}

/** Polling runs only while something is being recorded or finalised. */
export function needsPolling(status: LiveStatus | null): boolean {
  return status?.recordings.some(isActiveRecording) ?? false;
}

/**
 * Recording shown in the top bar: the one for the visible source if it is active, else the
 * first still recording, else the first stopping/finalizing one.
 */
export function pickBadgeRecording(
  status: LiveStatus | null,
  activeSourceId: string | null,
): LiveRecordingStatus | null {
  if (!status) return null;
  const active = status.recordings.filter(isActiveRecording);
  return (
    active.find((r) => r.sourceId === activeSourceId) ??
    active.find((r) => r.state === 'recording' || r.state === 'reconnecting') ??
    active[0] ??
    null
  );
}

/** `H:MM:SS` for the elapsed recording time (mono font, no jitter). */
export function formatElapsed(durationMs: number): string {
  const total = Math.max(0, Math.floor(durationMs / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number): string => String(n).padStart(2, '0');
  return h > 0 ? `${String(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/** True when the media URL path (query/hash ignored) is an HLS playlist. */
export function isHlsUrl(mediaUrl: string): boolean {
  try {
    return new URL(mediaUrl).pathname.toLowerCase().endsWith('.m3u8');
  } catch {
    return /\.m3u8(?:[?#].*)?$/i.test(mediaUrl);
  }
}

export function formatGb(bytes: number): string {
  return (bytes / 1024 ** 3).toFixed(1);
}

export function formatMb(bytes: number): string {
  return String(Math.max(1, Math.round(bytes / 1024 ** 2)));
}

/** Recordings the app crashed on, waiting for the user's decision. */
export function recoverableRecordings(status: LiveStatus | null): LiveRecordingStatus[] {
  return status?.recordings.filter((r) => r.state === 'recoverable') ?? [];
}

/** Time since the connection was lost; 0 when unknown or the clock jumped back. */
export function reconnectElapsedMs(reconnectSince: number | null, nowMs: number): number {
  return reconnectSince === null ? 0 : Math.max(0, nowMs - reconnectSince);
}

/**
 * Recordings that moved from active to a finished state between two polls. Saving a
 * recovered recording can be quick enough to go from `recoverable` to finished directly.
 */
export function newlyFinished(
  previous: LiveStatus | null,
  next: LiveStatus,
): LiveRecordingStatus[] {
  if (!previous) return [];
  const wasOpen = new Set(
    previous.recordings
      .filter((r) => isActiveRecording(r) || r.state === 'recoverable')
      .map((r) => r.sourceId),
  );
  return next.recordings.filter(
    (r) => wasOpen.has(r.sourceId) && !isActiveRecording(r) && r.state !== 'recoverable',
  );
}

const CAPTURE_END_ERRORS = [
  'window_closed',
  'capture_failed',
  'ffmpeg_failed',
  'finalise_failed',
] as const;
const STREAM_END_ERRORS = ['connection_lost', 'stream_changed'] as const;
type CaptureError = (typeof CAPTURE_END_ERRORS)[number] | (typeof STREAM_END_ERRORS)[number];

export interface CaptureEndNotice {
  sourceId: string;
  error: CaptureError;
}

/** Per error, so a dismissed "stopped" does not hide a later "could not save". */
export const noticeKey = (notice: CaptureEndNotice): string => `${notice.sourceId}:${notice.error}`;

export function hasStalledCapture(status: LiveStatus | null): boolean {
  return status?.recordings.some((r) => r.state === 'recording' && r.stalled) ?? false;
}

/** Main mutes the whole app window while the PC sound is being recorded. */
export function isAppMutedByCapture(status: LiveStatus | null): boolean {
  return status?.recordings.some((r) => isActiveRecording(r) && r.capturesAudio) ?? false;
}

/** Adds every recording currently running to the already seen ones. */
export function watchCaptures(
  watched: ReadonlySet<string>,
  status: LiveStatus | null,
): ReadonlySet<string> {
  const added =
    status?.recordings.filter(
      (r) => (r.state === 'recording' || r.state === 'reconnecting') && !watched.has(r.sourceId),
    ) ?? [];
  if (added.length === 0) return watched;
  return new Set([...watched, ...added.map((r) => r.sourceId)]);
}

/**
 * Recordings that ended on their own and still need telling. Only recordings of this
 * session count (seen running, or started after `sinceMs`), so an old error stored with a
 * finished recording does not come back after reopening the project. The error stays set
 * through stopping → finalizing → finalized, hence `dismissed`.
 */
export function captureEndNotices(
  status: LiveStatus | null,
  watched: ReadonlySet<string>,
  dismissed: ReadonlySet<string>,
  sinceMs: number,
): CaptureEndNotice[] {
  const notices: CaptureEndNotice[] = [];
  for (const r of status?.recordings ?? []) {
    const announced: readonly CaptureError[] =
      r.kind === 'window' ? CAPTURE_END_ERRORS : STREAM_END_ERRORS;
    const error = announced.find((e) => e === r.error);
    if (!error) continue;
    if (!watched.has(r.sourceId) && r.startedAt < sinceMs) continue;
    const notice = { sourceId: r.sourceId, error };
    if (!dismissed.has(noticeKey(notice))) notices.push(notice);
  }
  return notices;
}
