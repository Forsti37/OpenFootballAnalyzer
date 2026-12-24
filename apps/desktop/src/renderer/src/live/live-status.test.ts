// SPDX-License-Identifier: GPL-3.0-only
import type { LiveRecordingStatus, LiveStatus } from '@ofa/ipc';
import { describe, expect, it } from 'vitest';
import {
  captureEndNotices,
  formatElapsed,
  hasStalledCapture,
  isAppMutedByCapture,
  isHlsUrl,
  needsPolling,
  newlyFinished,
  noticeKey,
  pickBadgeRecording,
  reconnectElapsedMs,
  recoverableRecordings,
  watchCaptures,
} from './live-status';

function rec(sourceId: string, state: LiveRecordingStatus['state']): LiveRecordingStatus {
  return {
    sourceId,
    kind: 'hls',
    display: 'https://cdn/x.m3u8?…',
    state,
    durationMs: 1000,
    bytes: 1,
    startedAt: 0,
    error: null,
    gaps: [],
    reconnectSince: null,
    canResume: false,
    stalled: false,
    capturesAudio: false,
    segmentsKept: false,
  };
}
function status(...recordings: LiveRecordingStatus[]): LiveStatus {
  return { recordings, freeBytes: null, lowDisk: false };
}

describe('live status helpers', () => {
  it('polls only while something is active', () => {
    expect(needsPolling(null)).toBe(false);
    expect(needsPolling(status(rec('a', 'finalized'), rec('b', 'failed')))).toBe(false);
    expect(needsPolling(status(rec('a', 'finalized'), rec('b', 'finalizing')))).toBe(true);
  });

  it('prefers the visible source, then a recording one', () => {
    const s = status(rec('a', 'finalizing'), rec('b', 'recording'), rec('c', 'recording'));
    expect(pickBadgeRecording(s, 'c')?.sourceId).toBe('c');
    expect(pickBadgeRecording(s, 'zzz')?.sourceId).toBe('b');
    expect(pickBadgeRecording(status(rec('a', 'finalized')), 'a')).toBeNull();
    expect(pickBadgeRecording(null, null)).toBeNull();
  });

  it('formats elapsed time', () => {
    expect(formatElapsed(0)).toBe('00:00');
    expect(formatElapsed(42_900)).toBe('00:42');
    expect(formatElapsed(3_725_000)).toBe('1:02:05');
    expect(formatElapsed(-5)).toBe('00:00');
  });

  it('detects m3u8 media urls', () => {
    expect(isHlsUrl('ofa-media://root/recordings/x/index.m3u8')).toBe(true);
    expect(isHlsUrl('ofa-media://root/recordings/x/index.M3U8?t=1')).toBe(true);
    expect(isHlsUrl('ofa-media://root/media/match.mp4')).toBe(false);
    expect(isHlsUrl('ofa-media://root/media/m3u8.mp4')).toBe(false);
  });

  it('reports recordings that just finished', () => {
    const before = status(rec('a', 'finalizing'), rec('b', 'recording'));
    const after = status(rec('a', 'finalized'), rec('b', 'recording'));
    expect(newlyFinished(before, after).map((r) => r.sourceId)).toEqual(['a']);
    expect(newlyFinished(null, after)).toEqual([]);
  });
});

describe('reconnect and recovery', () => {
  it('counts reconnecting as active, recoverable as neither active nor finished', () => {
    const s = status(rec('a', 'finalizing'), rec('b', 'reconnecting'));
    expect(needsPolling(status(rec('b', 'reconnecting')))).toBe(true);
    expect(pickBadgeRecording(s, null)?.sourceId).toBe('b');
    const crashed = status(rec('c', 'recoverable'));
    expect(needsPolling(crashed)).toBe(false);
    expect(pickBadgeRecording(crashed, 'c')).toBeNull();
    expect(recoverableRecordings(crashed).map((r) => r.sourceId)).toEqual(['c']);
    expect(newlyFinished(status(rec('c', 'recording')), crashed)).toEqual([]);
    expect(newlyFinished(crashed, status(rec('c', 'finalized')))).toHaveLength(1);
    expect(newlyFinished(s, status(rec('b', 'recording')))).toEqual([]);
  });

  it('counts the time since the connection loss', () => {
    expect(reconnectElapsedMs(1000, 81_000)).toBe(80_000);
    expect(reconnectElapsedMs(null, 81_000)).toBe(0);
    expect(reconnectElapsedMs(2000, 1000)).toBe(0);
  });

  it('announces a lost or changed stream', () => {
    const watched = watchCaptures(new Set(), status(rec('a', 'reconnecting')));
    for (const error of ['connection_lost', 'stream_changed'] as const) {
      const ended = status({ ...rec('a', 'finalizing'), error });
      expect(captureEndNotices(ended, watched, new Set(), 100)).toEqual([{ sourceId: 'a', error }]);
    }
  });
});

describe('window capture notices', () => {
  const win = (
    state: LiveRecordingStatus['state'],
    patch: Partial<LiveRecordingStatus> = {},
  ): LiveRecordingStatus => ({ ...rec('w', state), kind: 'window', display: '', ...patch });
  const none: ReadonlySet<string> = new Set();

  it('warns about a stalled picture only while recording', () => {
    expect(hasStalledCapture(status(win('recording', { stalled: true })))).toBe(true);
    expect(hasStalledCapture(status(win('finalizing', { stalled: true })))).toBe(false);
    expect(hasStalledCapture(status(win('recording')))).toBe(false);
    expect(hasStalledCapture(null)).toBe(false);
  });

  it('knows when the app is muted', () => {
    expect(isAppMutedByCapture(status(win('recording', { capturesAudio: true })))).toBe(true);
    expect(isAppMutedByCapture(status(win('finalized', { capturesAudio: true })))).toBe(false);
    expect(isAppMutedByCapture(status(win('recording')))).toBe(false);
  });

  it('announces a closed window through finalising until dismissed', () => {
    const watched = watchCaptures(none, status(win('recording')));
    expect([...watched]).toEqual(['w']);
    expect(watchCaptures(watched, status(win('recording')))).toBe(watched);
    for (const state of ['stopping', 'finalizing', 'finalized'] as const) {
      const after = status(win(state, { error: 'window_closed' }));
      expect(captureEndNotices(after, watched, none, 100)).toEqual([
        { sourceId: 'w', error: 'window_closed' },
      ]);
      expect(captureEndNotices(after, watched, new Set(['w:window_closed']), 100)).toEqual([]);
    }
  });

  it('announces a recorder crash and, even after dismissing it, a failed MP4', () => {
    const watched = new Set(['w']);
    const crashed = status(win('finalizing', { error: 'ffmpeg_failed' }));
    const [notice] = captureEndNotices(crashed, watched, none, 100);
    expect(notice?.error).toBe('ffmpeg_failed');
    const dismissed = new Set([noticeKey({ sourceId: 'w', error: 'ffmpeg_failed' })]);
    expect(captureEndNotices(crashed, watched, dismissed, 100)).toEqual([]);
    const unsaved = status(win('failed', { error: 'finalise_failed' }));
    expect(captureEndNotices(unsaved, watched, dismissed, 100)).toEqual([
      { sourceId: 'w', error: 'finalise_failed' },
    ]);
  });

  it('ignores old recordings but not one that failed before the first poll', () => {
    const failed = (startedAt: number): LiveStatus =>
      status(win('failed', { error: 'capture_failed', startedAt }));
    expect(captureEndNotices(failed(50), none, none, 100)).toEqual([]);
    expect(captureEndNotices(failed(150), none, none, 100)).toHaveLength(1);
  });

  it('stays silent for other errors and other kinds', () => {
    const watched = new Set(['w']);
    expect(
      captureEndNotices(status(win('failed', { error: 'disk_full' })), watched, none, 0),
    ).toEqual([]);
    expect(
      captureEndNotices(
        status(win('failed', { error: 'window_closed', kind: 'hls' })),
        watched,
        none,
        0,
      ),
    ).toEqual([]);
    expect(captureEndNotices(null, watched, none, 0)).toEqual([]);
  });
});
