// SPDX-License-Identifier: GPL-3.0-only
// M5 LIVE-2/3: record a live stream (direct HLS or RTSP URL) to a local HLS playlist inside the
// project, tag against the growing playlist, then remux losslessly to MP4 and keep the segments.
//
// Security: the full URL is a secret (tokens, camera passwords). It is handed only to ffmpeg /
// ffprobe as an argument, kept encrypted in userData (stream-secret-store), and never logged,
// returned over IPC or written into the project folder. Only the masked `display` is stored.
import type { ChildProcess } from 'node:child_process';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import {
  appendFile,
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  statfs,
  writeFile,
} from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import {
  estimateLiveOffsetMs,
  LIVE_STALL_MS,
  localPlaylistDurationMs,
  parseLiveUrl,
  reconnectDelayMs,
  repairLocalPlaylist,
  type ParsedLiveUrl,
} from '@ofa/core';
import {
  LIVE_LOW_DISK_BYTES,
  LIVE_RECONNECT_BUDGET_MS,
  LIVE_STOP_DISK_BYTES,
  MAX_ANGLE_OFFSET_MS,
  type LiveDeleteSegmentsResult,
  type LiveRecordingStatus,
  type LiveRecoverRequest,
  type LiveRecoverResult,
  type LiveStartRequest,
  type LiveStartResult,
  type LiveState,
  type LiveStatus,
  type LiveStopResult,
  type MediaInfo,
  type VideoSourceDto,
} from '@ofa/ipc';
import { eq } from 'drizzle-orm';
import { ulid } from 'ulid';
import type { JobContext, JobRunner } from '../jobs/job-runner';
import { isInsideRoot } from '../media/media-path';
import {
  mediaInfoFromFfprobeJson,
  probeMedia,
  runFfprobe,
  type ProbeMediaFn,
} from '../media/probe-media';
import { liveRecordings, recordingGaps, videoSources } from '../project/project-schema';
import type { ProjectService } from '../project/project-service';
import {
  assertLocalMediaFile,
  orderAngles,
  reserveMediaFile,
  safeDriveFileName,
  type SourceService,
} from '../project/source-service';
import {
  buildFinaliseArgs,
  buildRecordArgs,
  buildWindowRecordArgs,
  liveProbeInputArgs,
  parseFfmpegProgress,
  type LiveKind,
  type LiveRequestHeaders,
} from './ffmpeg-live-args';
import { checkLiveSource, type LiveSourceState } from './live-source-check';
import { closeGap, dropOpenGap, gapsByRecording, startGap } from './recording-gaps';
import type { StreamSecretStore } from './stream-secret-store';
import type { CaptureSession } from './window-capture-host';

const DISK_CHECK_MS = 30_000;
const STOP_GRACE_MS = 5_000;
const PROBE_TIMEOUT_MS = 10_000;
const QUIT_FINALISE_TIMEOUT_MS = 60_000;
/** After cancelling a finalise on quit: how long to wait for its ffmpeg to be killed. */
const QUIT_CANCEL_SETTLE_MS = 2_000;
/** Window capture data waiting for ffmpeg; beyond this ffmpeg hangs and memory would run away. */
/** HLS media arrives in bursts of one segment: this many bursts may be missed before giving up. */
const STALL_BURSTS = 3;
const STALL_MAX_MS = 60_000;
/** A crash can lose the segment being written, not many finished ones. */
const MAX_LOST_TAIL_SEGMENTS = 2;
const REPLACE_ATTEMPTS = 20;
const REPLACE_RETRY_MS = 100;
const RECORDING_ID = /^[0-9A-Z]{26}$/;
const CAPTURE_BACKLOG_BYTES = 64 * 1024 ** 2;

export interface LiveServiceOptions {
  projects: ProjectService;
  jobs: JobRunner;
  sources: Pick<SourceService, 'list'>;
  resolveFfmpegPath: () => string;
  resolveFfprobePath: () => string;
  secretStore: StreamSecretStore;
  /** Free bytes on the drive holding `path`. Default: fs.statfs. */
  freeBytes?: (path: string) => Promise<number>;
  now?: () => number;
  /** Test seam: start ffmpeg with these args instead of the resolved binary. */
  spawnFfmpeg?: (args: readonly string[]) => ChildProcess;
  /** Test seam: replaces the one-shot ffprobe reachability check. */
  probeLive?: (kind: LiveKind, url: string, headers?: LiveRequestHeaders) => Promise<unknown>;
  /** Test seam: replaces reading the source playlist before a reconnect. */
  checkSource?: (url: string, headers?: LiveRequestHeaders) => Promise<LiveSourceState>;
  reconnectDelayMs?: (attempt: number) => number;
  reconnectBudgetMs?: number;
  stallMs?: number;
  probeMedia?: ProbeMediaFn;
  diskCheckMs?: number;
  stopGraceMs?: number;
  /** App-quit budget before running finalise jobs are cancelled. Default 60 s. */
  quitFinaliseTimeoutMs?: number;
  /** A window recording with PC sound started/ended: the app must not play into it. */
  onSoundCapture?: (active: boolean) => void;
  /** The first recording started / the last one is over, saving included: keep the PC awake. */
  onActiveChange?: (active: boolean) => void;
}

/** Internal start of a window recording (M5 SRC-5); the picker logic is in its own service. */
export type WindowStartResult =
  | { ok: true; source: VideoSourceDto; audio: boolean }
  | {
      ok: false;
      error: 'no_project' | 'read_only' | 'disk_full' | 'no_ffmpeg' | 'capture_failed';
    };

/** Internal start of a web-stream recording (M5 LIVE-1); never reachable over IPC. */
export interface WebstreamStartInput {
  /** Stream playlist URL (secret). Must be http(s) HLS. */
  url: string;
  /** Captured request headers incl. Cookie (secret): only for ffmpeg/ffprobe and the secret store. */
  headers: LiveRequestHeaders;
  label: string;
}

export interface LiveService {
  start(request: LiveStartRequest): Promise<LiveStartResult>;
  /** Records a stream detected in the web-stream window, with that session's headers. */
  startFromWebstream(input: WebstreamStartInput): Promise<LiveStartResult>;
  /** Records what `openCapture` delivers; it is only called once recording is possible. */
  startFromWindow(
    label: string,
    openCapture: () => Promise<CaptureSession>,
  ): Promise<WindowStartResult>;
  hasWindowRecording(): boolean;
  stop(sourceId: string): Promise<LiveStopResult>;
  status(): Promise<LiveStatus>;
  /** After a crash: continue recording into the same video, or only make the MP4. */
  recover(request: LiveRecoverRequest): Promise<LiveRecoverResult>;
  deleteSegments(sourceId: string): Promise<LiveDeleteSegmentsResult>;
  /** Project was closed: stop ffmpeg gracefully, do not touch the (closed) database. */
  onProjectClosed(projectId: string): void;
  /** App quit: stop every recording, finalise, wait (bounded). Best effort, never throws. */
  stopAll(): Promise<void>;
  hasActive(): boolean;
}

interface BeginInput {
  input: RecordingInput;
  display: string;
  label: string;
  /** Append date and time (default labels only; the user's own label stays as typed). */
  stampLabel: boolean;
  info: MediaInfo;
}

type ProjectDb = NonNullable<ReturnType<ProjectService['database']>>;
type ProjectState = NonNullable<ReturnType<ProjectService['current']>>;
type LiveError = NonNullable<LiveRecordingStatus['error']>;

/** Where the media comes from: ffmpeg opens a URL itself, or main feeds it a window capture. */
type RecordingInput =
  | { kind: LiveKind; url: string; headers: LiveRequestHeaders | undefined }
  | { kind: 'window'; capture: CaptureSession };

interface Recording {
  id: string;
  sourceId: string;
  info: Pick<MediaInfo, 'width' | 'height' | 'videoCodec' | 'audioCodec'>;
  /** Continues after a crash: starts with a reconnect instead of a fresh playlist. */
  resumed: boolean;
  /** Wall clock of the last new media (start time before any arrived). */
  lastMediaAt: number;
  /** While reconnecting: when it started. */
  reconnectSince: number | null;
  /** Ends the wait between two attempts at once. */
  wake: () => void;
  /** Contains secrets for URL inputs; in memory only (plus the encrypted secret store). */
  input: RecordingInput;
  display: string;
  label: string;
  stalled: boolean;
  captureReleased: boolean;
  project: ProjectState;
  /** Absolute recording dir (`<project>/recordings/<id>`). */
  dir: string;
  phase: LiveState;
  durationMs: number;
  bytes: number;
  startedAt: number;
  error: LiveError | null;
  child: ChildProcess | null;
  exited: Promise<number | null>;
  resolveExit: (code: number | null) => void;
  /** Settles when the recorder job has decided what happens next (finalise started or failed). */
  recorderDone: Promise<void>;
  resolveRecorderDone: () => void;
  stopRequested: boolean;
  abandoned: boolean;
  diskTimer: NodeJS.Timeout | null;
  finaliseJobId: string | null;
  finalised: Promise<void> | null;
}

const LIVE_ERRORS: readonly LiveError[] = [
  'unreachable',
  'disk_full',
  'ffmpeg_failed',
  'finalise_failed',
  'window_closed',
  'capture_failed',
  'connection_lost',
  'stream_changed',
];
const asLiveError = (value: string | null): LiveError | null =>
  LIVE_ERRORS.find((e) => e === value) ?? null;

const defaultFreeBytes = async (path: string): Promise<number> => {
  const info = await statfs(path);
  return info.bavail * info.bsize;
};

/** Shown until the finished MP4 is probed, when the stream does not tell. */
const LIVE_FALLBACK_INFO: MediaInfo = {
  durationMs: 0,
  fps: { num: 25, den: 1 },
  width: 1280,
  height: 720,
  videoCodec: 'h264',
  audioCodec: null,
};

/** Live probes often lack a duration and sometimes `r_frame_rate`; stay tolerant. */
function liveMediaInfo(json: unknown): MediaInfo | null {
  const streams = (json as { streams?: { codec_type?: string }[] }).streams;
  if (!streams?.some((s) => s.codec_type === 'video')) return null;
  try {
    return mediaInfoFromFfprobeJson({ ...(json as object), format: { duration: '0' } });
  } catch {
    return LIVE_FALLBACK_INFO;
  }
}

/**
 * True only when the probe really reports something else than the recording has. Probes of live
 * streams are often incomplete, and an invented value must never end a recording.
 */
function formatChanged(first: Recording['info'], json: unknown): boolean {
  const isFallback =
    first.width === LIVE_FALLBACK_INFO.width &&
    first.height === LIVE_FALLBACK_INFO.height &&
    first.videoCodec === LIVE_FALLBACK_INFO.videoCodec &&
    first.audioCodec === null;
  if (isFallback) return false;
  const { streams = [] } = json as {
    streams?: { codec_type?: string; codec_name?: string; width?: number; height?: number }[];
  };
  const video = streams.find((s) => s.codec_type === 'video');
  const audio = streams.find((s) => s.codec_type === 'audio');
  const differs = (was: string | number | null, is: string | number | undefined): boolean =>
    Boolean(was) && Boolean(is) && was !== is;
  return (
    differs(first.width, video?.width) ||
    differs(first.height, video?.height) ||
    differs(first.videoCodec, video?.codec_name) ||
    differs(first.audioCodec, audio?.codec_name)
  );
}

async function directoryBytes(dir: string): Promise<number> {
  let total = 0;
  for (const name of await readdir(dir).catch(() => [] as string[])) {
    total += await stat(join(dir, name)).then(
      (info) => (info.isFile() ? info.size : 0),
      () => 0,
    );
  }
  return total;
}

/** A killed ffmpeg leaves an event playlist without ENDLIST; the remux would wait for more. */
async function ensureEndList(playlist: string): Promise<void> {
  const text = await readFile(playlist, 'utf8');
  if (!text.includes('#EXT-X-ENDLIST')) await appendFile(playlist, '#EXT-X-ENDLIST\n');
}

/** Windows locks files that someone else (player, virus scanner, sync) has open for a moment. */
async function retryLocked<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? '';
      if (attempt === REPLACE_ATTEMPTS || !['EPERM', 'EACCES', 'EBUSY'].includes(code)) throw error;
      await new Promise((resolve) => setTimeout(resolve, REPLACE_RETRY_MS));
    }
  }
}

export function createLiveService(options: LiveServiceOptions): LiveService {
  const { projects, jobs, secretStore } = options;
  const now = options.now ?? Date.now;
  const freeBytes = options.freeBytes ?? defaultFreeBytes;
  const runProbe = options.probeMedia ?? probeMedia;
  const diskCheckMs = options.diskCheckMs ?? DISK_CHECK_MS;
  const stopGraceMs = options.stopGraceMs ?? STOP_GRACE_MS;
  const checkSource = options.checkSource ?? checkLiveSource;
  const delayFor = options.reconnectDelayMs ?? reconnectDelayMs;
  const reconnectBudgetMs = options.reconnectBudgetMs ?? LIVE_RECONNECT_BUDGET_MS;
  const stallMs = options.stallMs ?? LIVE_STALL_MS;
  const quitFinaliseTimeoutMs = options.quitFinaliseTimeoutMs ?? QUIT_FINALISE_TIMEOUT_MS;
  const active = new Map<string, Recording>();
  /** Every recording leaves `active` here, however it ended. */
  const untrack = (rec: Recording): void => {
    if (active.delete(rec.id) && active.size === 0) options.onActiveChange?.(false);
  };

  const launch = (args: readonly string[]): ChildProcess =>
    options.spawnFfmpeg
      ? options.spawnFfmpeg(args)
      : spawn(options.resolveFfmpegPath(), [...args], {
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
        });

  const probeLive =
    options.probeLive ??
    ((kind: LiveKind, url: string, headers?: LiveRequestHeaders): Promise<unknown> =>
      runFfprobe(options.resolveFfprobePath(), url, {
        inputArgs: liveProbeInputArgs(kind, headers, url),
        timeoutMs: PROBE_TIMEOUT_MS,
      }));

  const gate = ():
    | { ok: true; project: ProjectState; db: ProjectDb }
    | { ok: false; error: 'no_project' | 'read_only' } => {
    const project = projects.current();
    const db = projects.database();
    if (!project || !db) return { ok: false, error: 'no_project' };
    if (project.readOnly) return { ok: false, error: 'read_only' };
    return { ok: true, project, db };
  };

  /** DB writes of a recording; the project may have been closed meanwhile. */
  const withDb = (rec: Recording, write: (db: ProjectDb) => void): void => {
    if (rec.abandoned) return;
    const db = projects.database();
    if (projects.current()?.id !== rec.project.id || !db) return;
    try {
      write(db);
    } catch {
      // Closed or read-only database: nothing sensible left to do for this recording.
    }
  };

  const setRow = (
    rec: Recording,
    state: string,
    extra: { error?: string | null; ended?: boolean },
  ) => {
    withDb(rec, (db) => {
      db.update(liveRecordings)
        .set({
          state,
          ...(extra.error !== undefined ? { error: extra.error } : {}),
          ...(extra.ended === true ? { endedAt: now() } : {}),
        })
        .where(eq(liveRecordings.id, rec.id))
        .run();
    });
  };

  /** Closes the hidden capture window and lets the app play sound again. Safe to call twice. */
  const releaseCapture = (rec: Recording): void => {
    if (rec.input.kind !== 'window' || rec.captureReleased) return;
    rec.captureReleased = true;
    rec.stalled = false;
    rec.input.capture.dispose();
    if (rec.input.capture.info.audio) options.onSoundCapture?.(false);
  };

  // ---- recording -----------------------------------------------------------------------------

  /** Graceful stop: `q` on stdin ends the last segment cleanly; kill if ffmpeg ignores it. */
  const requestStop = (rec: Recording): void => {
    if (rec.stopRequested) return;
    rec.stopRequested = true;
    if (rec.phase === 'recording' || rec.phase === 'reconnecting') rec.phase = 'stopping';
    rec.wake();
    const child = rec.child;
    if (!child) return;
    if (rec.input.kind === 'window') {
      // stdin carries the media: flush the encoder, then EOF is ffmpeg's clean end.
      void rec.input.capture.stop().then(() => {
        child.stdin?.end();
        killAfterGrace(rec, child);
      });
      return;
    }
    quitFfmpeg(rec, child);
  };

  const quitFfmpeg = (rec: Recording, child: ChildProcess): void => {
    try {
      child.stdin?.write('q\n');
      child.stdin?.end();
    } catch {
      // stdin already closed: the kill timer below handles a stuck process.
    }
    killAfterGrace(rec, child);
  };

  const killAfterGrace = (rec: Recording, child: ChildProcess): void => {
    const timer = setTimeout(() => {
      child.kill();
    }, stopGraceMs);
    timer.unref();
    void rec.exited.then(() => {
      clearTimeout(timer);
    });
  };

  const startDiskWatch = (rec: Recording): void => {
    rec.diskTimer = setInterval(() => {
      void (async () => {
        rec.bytes = Math.max(rec.bytes, await directoryBytes(rec.dir));
        const free = await freeBytes(rec.project.path).catch(() => null);
        if (free !== null && free < LIVE_STOP_DISK_BYTES && !rec.stopRequested) {
          // Not a failure: stop gracefully and finalise what we have, flagged as disk_full.
          rec.error = 'disk_full';
          requestStop(rec);
        }
      })();
    }, diskCheckMs);
    rec.diskTimer.unref();
  };

  const feedFromWindow = (rec: Recording, capture: CaptureSession, child: ChildProcess): void => {
    const stdin = child.stdin;
    // ffmpeg died: its exit code decides; a broken pipe must not crash main.
    stdin?.on('error', () => undefined);
    const endWith = (error: LiveError): void => {
      if (rec.stopRequested) return;
      rec.error = error;
      requestStop(rec);
    };
    capture.begin({
      onData: (chunk) => {
        if (!stdin || stdin.destroyed || stdin.writableEnded) return;
        stdin.write(chunk);
        // Dropping chunks would corrupt the stream, so save what exists instead.
        if (stdin.writableLength > CAPTURE_BACKLOG_BYTES) endWith('ffmpeg_failed');
      },
      onEnd: (reason) => {
        endWith(reason === 'closed' ? 'window_closed' : 'capture_failed');
      },
      onStalled: (stalled) => {
        rec.stalled = stalled;
      },
    });
  };

  /** One ffmpeg run. `onMedia` fires whenever the recorded length grew. */
  const runFfmpeg = async (
    rec: Recording,
    args: string[],
    onMedia: () => void,
  ): Promise<number | null> => {
    const baseMs = rec.durationMs;
    const child = launch(args);
    rec.child = child;
    rec.exited = new Promise<number | null>((resolve) => {
      rec.resolveExit = resolve;
    });
    child.once('error', () => {
      rec.resolveExit(-1);
    });
    child.once('close', (exitCode) => {
      rec.resolveExit(exitCode);
    });
    // Monotonic: a corrected PC clock must not look like a stalled stream.
    let lastGrowth = performance.now();
    let longestBurst = 0;
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      const progress = parseFfmpegProgress(chunk);
      if (progress.totalSize !== null) rec.bytes = Math.max(rec.bytes, progress.totalSize);
      if (progress.outTimeMs === null || baseMs + progress.outTimeMs <= rec.durationMs) return;
      const at = performance.now();
      longestBurst = Math.max(longestBurst, at - lastGrowth);
      lastGrowth = at;
      rec.durationMs = baseMs + progress.outTimeMs;
      rec.lastMediaAt = now();
      onMedia();
    });
    // Warnings can echo the URL: drain stderr, keep and log nothing from it.
    child.stderr?.resume();
    // Stopped between two runs: this one must not outlive the stop.
    if (rec.stopRequested) quitFfmpeg(rec, child);
    let stallTimer: NodeJS.Timeout | null = null;
    if (rec.input.kind === 'window') {
      feedFromWindow(rec, rec.input.capture, child);
    } else {
      stallTimer = setInterval(
        () => {
          const limit = Math.max(stallMs, Math.min(longestBurst * STALL_BURSTS, STALL_MAX_MS));
          if (rec.stopRequested || performance.now() - lastGrowth < limit) return;
          // ffmpeg waits forever for a playlist that no longer grows: end this run, reconnect.
          if (stallTimer) clearInterval(stallTimer);
          quitFfmpeg(rec, child);
        },
        Math.min(1000, stallMs / 2),
      );
      stallTimer.unref();
    }
    const code = await rec.exited;
    if (stallTimer) clearInterval(stallTimer);
    rec.child = null;
    return code;
  };

  const waitFor = (rec: Recording, ms: number): Promise<void> =>
    new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      rec.wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });

  /** Resolves with null as soon as the recording is stopped; the work ends on its own timeout. */
  const unlessStopped = <T>(rec: Recording, work: Promise<T>): Promise<T | null> =>
    Promise.race([
      work,
      new Promise<null>((resolve) => {
        rec.wake = () => {
          resolve(null);
        };
      }),
    ]);

  /**
   * LIVE-5: the connection is gone. Tries again until the stream is back (and lost again, …),
   * has ended, changed its format, the budget is used up, or the user stops.
   */
  const keepReconnecting = async (rec: Recording): Promise<void> => {
    const { input } = rec;
    if (input.kind === 'window') return;
    const isStopped = (): boolean => rec.stopRequested;
    while (!isStopped()) {
      const text = await retryLocked(() => readFile(join(rec.dir, 'index.m3u8'), 'utf8')).catch(
        () => null,
      );
      if (text === null) {
        rec.error = 'ffmpeg_failed';
        return;
      }
      // Where the next segment will start; ffmpeg's own counter may be ahead of the files.
      rec.durationMs = localPlaylistDurationMs(text);
      const since = now();
      const began = performance.now();
      rec.reconnectSince = since;
      // Not after a stop that arrived while the playlist was read.
      if (!isStopped()) rec.phase = 'reconnecting';
      withDb(rec, (db) => {
        startGap(db, rec.id, { atMs: rec.durationMs, lostFrom: rec.lastMediaAt });
      });
      // An object: it changes inside the callback below.
      const link = { back: false };
      for (let attempt = 0; !link.back; attempt++) {
        const left = reconnectBudgetMs - (performance.now() - began);
        if (left <= 0) {
          rec.error = 'connection_lost';
          return;
        }
        if (!isStopped()) await waitFor(rec, Math.min(delayFor(attempt), left));
        // Closed, or taken over by another PC: nothing may be written any more.
        const g = gate();
        if (!g.ok || g.project.id !== rec.project.id) requestStop(rec);
        if (isStopped()) return;
        if (input.kind === 'hls') {
          const state = await unlessStopped(rec, checkSource(input.url, input.headers));
          if (isStopped() || state === 'ended') return;
          if (state === 'blocked') {
            rec.error = 'stream_changed';
            return;
          }
          if (state === 'offline') continue;
        }
        const probed = await unlessStopped(
          rec,
          probeLive(input.kind, input.url, input.headers).catch(() => null),
        );
        if (isStopped()) return;
        if (probed === null || liveMediaInfo(probed) === null) continue;
        if (formatChanged(rec.info, probed)) {
          rec.error = 'stream_changed';
          return;
        }
        await runFfmpeg(rec, buildRecordArgs({ ...input, dir: rec.dir }, true), () => {
          if (link.back) return;
          link.back = true;
          rec.reconnectSince = null;
          if (rec.phase === 'reconnecting') rec.phase = 'recording';
          withDb(rec, (db) => {
            closeGap(db, rec.id, now());
          });
        });
        if (isStopped()) return;
      }
    }
  };

  const runRecorder = async (rec: Recording, ctx: JobContext): Promise<void> => {
    const { input } = rec;
    const abort = (): void => {
      requestStop(rec);
    };
    ctx.signal.addEventListener('abort', abort, { once: true });
    startDiskWatch(rec);
    let code: number | null = 0;
    if (!rec.resumed) {
      code = await runFfmpeg(
        rec,
        input.kind === 'window'
          ? buildWindowRecordArgs(rec.dir)
          : buildRecordArgs({ ...input, dir: rec.dir }),
        () => undefined,
      );
    }
    releaseCapture(rec);
    // Without any media the stream never worked: report that instead of trying for minutes.
    if (input.kind !== 'window' && rec.durationMs > 0) {
      await keepReconnecting(rec);
      rec.reconnectSince = null;
      // Nothing follows a gap at the very end, so it is not one.
      withDb(rec, (db) => {
        dropOpenGap(db, rec.id);
      });
      code = 0;
    }
    ctx.signal.removeEventListener('abort', abort);
    if (rec.diskTimer) clearInterval(rec.diskTimer);
    rec.diskTimer = null;

    if (rec.abandoned) {
      // Project closed: the row stays, reopening offers to continue (the address is kept).
      untrack(rec);
      return;
    }
    const hasMedia = await stat(join(rec.dir, 'index.m3u8')).then(
      (info) => info.size > 0 && rec.durationMs > 0,
      () => false,
    );
    if (!hasMedia) {
      rec.phase = 'failed';
      rec.error = input.kind === 'window' ? (rec.error ?? 'capture_failed') : 'unreachable';
      setRow(rec, 'failed', { error: rec.error, ended: true });
      await secretStore.delete(rec.id);
      untrack(rec);
      return;
    }
    if (!rec.stopRequested && code !== 0) rec.error = rec.error ?? 'ffmpeg_failed';
    // Stream ended on its own (EOF or error) with media on disk: keep the match, finalise.
    setRow(rec, 'stopped', { error: rec.error, ended: true });
    beginFinalise(rec);
  };

  // ---- finalise ------------------------------------------------------------------------------

  function beginFinalise(rec: Recording): string | null {
    if (rec.finaliseJobId !== null) return rec.finaliseJobId;
    if (rec.abandoned) {
      // The project was closed a moment ago; the next opening goes on from the row.
      untrack(rec);
      return null;
    }
    rec.phase = 'finalizing';
    let done!: () => void;
    rec.finalised = new Promise<void>((resolve) => {
      done = resolve;
    });
    rec.finaliseJobId = jobs.start('live.finalise', async (ctx) => {
      try {
        await runFinalise(rec, ctx);
      } catch (error) {
        rec.phase = 'failed';
        if (ctx.signal.aborted) {
          // Cancelled on quit: leave the row `stopped` so the next start finishes it.
          rec.error = rec.error ?? 'finalise_failed';
        } else {
          // Keep a disk_full flag only when nothing worse happened: the playlist stays playable.
          rec.error = 'finalise_failed';
          // Reported as failed now, tried again at the next start (the disk may have been full).
          autoSaved.add(rec.id);
          setRow(rec, 'stopped', { error: rec.error });
        }
        // The segments are complete: nothing will connect to the stream again.
        await secretStore.delete(rec.id).catch(() => undefined);
        throw error;
      } finally {
        // Finished rows are reported from the database from here on.
        untrack(rec);
        done();
      }
    });
    return rec.finaliseJobId;
  }

  async function runFinalise(rec: Recording, ctx: JobContext): Promise<void> {
    const project = rec.project;
    const playlist = join(rec.dir, 'index.m3u8');
    await ensureEndList(playlist);
    ctx.reportProgress(0.05);

    const mediaDir = join(project.path, 'media');
    await mkdir(mediaDir, { recursive: true });
    const [realMedia, realProject] = await Promise.all([
      realpath(mediaDir),
      realpath(project.path),
    ]);
    if (!isInsideRoot(realProject, realMedia)) throw new Error('media folder outside project');
    const { fileName, partPath, handle } = await reserveMediaFile(
      realMedia,
      safeDriveFileName(`${rec.label}.mp4`),
    );
    await handle.close();
    const finalPath = join(realMedia, fileName);
    // ffmpeg would follow a link planted in a synced project: nobody can guess this name.
    const tempPath = join(realMedia, `${ulid()}.mp4.remux`);
    let renamed = false;
    try {
      const child = launch(buildFinaliseArgs({ playlist, output: tempPath }));
      child.stdout?.resume();
      child.stderr?.resume();
      const onAbort = (): void => {
        child.kill();
      };
      ctx.signal.addEventListener('abort', onAbort, { once: true });
      if (ctx.signal.aborted) onAbort();
      const code = await new Promise<number | null>((resolve) => {
        child.once('error', () => {
          resolve(-1);
        });
        child.once('close', (exitCode) => {
          resolve(exitCode);
        });
      });
      ctx.signal.removeEventListener('abort', onAbort);
      if (code !== 0) throw new Error('remux failed');
      await assertLocalMediaFile(realMedia, tempPath);

      const current = projects.current();
      const db = projects.database();
      if (current?.id !== project.id || !db) throw new Error('project closed');
      if (current.readOnly) throw new Error('read only');
      const taken = await lstat(finalPath).then(
        () => true,
        (error: unknown) => (error as NodeJS.ErrnoException).code !== 'ENOENT',
      );
      if (taken) throw new Error('media file name taken');
      await rename(tempPath, finalPath);
      renamed = true;
      await rm(partPath, { force: true });
      const info = await runProbe(finalPath, options.resolveFfprobePath());
      db.update(videoSources)
        .set({
          path: `media/${fileName}`,
          copied: true,
          durationMs: info.durationMs,
          fpsNum: info.fps.num,
          fpsDen: info.fps.den,
          width: info.width,
          height: info.height,
          videoCodec: info.videoCodec,
          audioCodec: info.audioCodec,
        })
        .where(eq(videoSources.id, rec.sourceId))
        .run();
      // `error` stays as recorded (e.g. disk_full) so the UI can explain why it stopped early.
      db.update(liveRecordings)
        .set({ state: 'finalized' })
        .where(eq(liveRecordings.id, rec.id))
        .run();
      rec.phase = 'finalized';
      rec.durationMs = info.durationMs;
      await secretStore.delete(rec.id);
    } catch (error) {
      await rm(tempPath, { force: true }).catch(() => undefined);
      await rm(partPath, { force: true }).catch(() => undefined);
      // A failed probe/DB update after the rename would leave a large file with no source row.
      if (renamed) await rm(finalPath, { force: true }).catch(() => undefined);
      throw error;
    }
    ctx.reportProgress(1);
  }

  // ---- public API ----------------------------------------------------------------------------

  /** Project, ffmpeg and disk space: what every recording needs before its input is opened. */
  const preflight = async (): Promise<
    | { ok: true; project: ProjectState }
    | { ok: false; error: 'no_project' | 'read_only' | 'no_ffmpeg' | 'disk_full' }
  > => {
    const g = gate();
    if (!g.ok) return g;
    const ffmpegPath = options.resolveFfmpegPath();
    if (!options.spawnFfmpeg && isAbsolute(ffmpegPath) && !existsSync(ffmpegPath)) {
      return { ok: false, error: 'no_ffmpeg' };
    }
    const free = await freeBytes(g.project.path).catch(() => null);
    if (free !== null && free < LIVE_STOP_DISK_BYTES) return { ok: false, error: 'disk_full' };
    return { ok: true, project: g.project };
  };

  const startRecording = async (
    request: LiveStartRequest,
    captured: LiveRequestHeaders | undefined,
  ): Promise<LiveStartResult> => {
    const g = gate();
    if (!g.ok) return g;
    const parsed: ParsedLiveUrl | null = parseLiveUrl(request.url);
    // Captured headers only make sense for HLS over http(s); never hand them to an RTSP input.
    if (!parsed || (captured !== undefined && parsed.kind !== 'hls')) {
      return { ok: false, error: 'invalid' };
    }
    const ready = await preflight();
    if (!ready.ok) return ready;

    // The caller checked the segment hosts, but not redirects, which Authorization would follow.
    const isAuthorization = (name: string): boolean => name.toLowerCase() === 'authorization';
    let headers = captured;
    if (captured && Object.keys(captured).some(isAuthorization)) {
      if ((await checkSource(parsed.url, captured)) !== 'live') {
        headers = Object.fromEntries(
          Object.entries(captured).filter(([name]) => !isAuthorization(name)),
        );
      }
    }

    let info: MediaInfo | null;
    try {
      info = liveMediaInfo(await probeLive(parsed.kind, parsed.url, headers));
    } catch {
      return { ok: false, error: 'unreachable' };
    }
    if (info === null) return { ok: false, error: 'unreachable' };
    const host = /^[a-z]+:\/\/(?:\*\*\*@)?([^/]+)/i.exec(parsed.display)?.[1] ?? 'stream';
    const begun = await beginRecording(ready.project, {
      input: { kind: parsed.kind, url: parsed.url, headers },
      display: parsed.display,
      label: request.label ?? `Live ${host}`,
      stampLabel: request.label === undefined,
      info,
    });
    return !begun.ok && begun.error === 'failed'
      ? { ok: false, error: 'unreachable' }
      : (begun as LiveStartResult);
  };

  const startFromWindow = async (
    label: string,
    openCapture: () => Promise<CaptureSession>,
  ): Promise<WindowStartResult> => {
    const ready = await preflight();
    if (!ready.ok) return ready;
    let capture: CaptureSession;
    try {
      capture = await openCapture();
    } catch {
      return { ok: false, error: 'capture_failed' };
    }
    const { width, height, fps, audio } = capture.info;
    // Muted before the first chunk, so nothing the app plays gets into the recording.
    if (audio) options.onSoundCapture?.(true);
    const begun = await beginRecording(ready.project, {
      input: { kind: 'window', capture },
      display: '',
      label,
      stampLabel: true,
      info: {
        durationMs: 0,
        fps: { num: fps, den: 1 },
        width,
        height,
        videoCodec: 'h264',
        audioCodec: audio ? 'aac' : null,
      },
    }).catch(() => ({ ok: false, error: 'failed' }) as const);
    if (begun.ok) return { ok: true, source: begun.source, audio };
    capture.dispose();
    if (audio) options.onSoundCapture?.(false);
    return { ok: false, error: begun.error === 'failed' ? 'capture_failed' : begun.error };
  };

  type RecordingInit = Pick<
    Recording,
    | 'id'
    | 'sourceId'
    | 'input'
    | 'display'
    | 'label'
    | 'project'
    | 'dir'
    | 'startedAt'
    | 'info'
    | 'resumed'
    | 'durationMs'
    | 'lastMediaAt'
  >;

  const track = (init: RecordingInit): Recording => {
    let resolveRecorderDone!: () => void;
    const recorderDone = new Promise<void>((resolve) => {
      resolveRecorderDone = resolve;
    });
    const rec: Recording = {
      ...init,
      stalled: false,
      captureReleased: false,
      phase: init.resumed ? 'reconnecting' : 'recording',
      reconnectSince: init.resumed ? now() : null,
      wake: () => undefined,
      bytes: 0,
      error: null,
      child: null,
      exited: Promise.resolve(null),
      resolveExit: () => undefined,
      recorderDone,
      resolveRecorderDone,
      stopRequested: false,
      abandoned: false,
      diskTimer: null,
      finaliseJobId: null,
      finalised: null,
    };
    active.set(rec.id, rec);
    if (active.size === 1) options.onActiveChange?.(true);
    return rec;
  };

  const trackRecording = (init: RecordingInit): void => {
    const rec = track(init);
    jobs.start('live.record', async (ctx) => {
      try {
        await runRecorder(rec, ctx);
      } catch (error) {
        rec.phase = 'failed';
        rec.error = rec.error ?? 'ffmpeg_failed';
        setRow(rec, 'failed', { error: rec.error, ended: true });
        rec.resolveExit(-1);
        releaseCapture(rec);
        await secretStore.delete(rec.id).catch(() => undefined);
        untrack(rec);
        throw error;
      } finally {
        rec.resolveRecorderDone();
      }
    });
  };

  // ---- crash recovery (LIVE-5) ---------------------------------------------------------------

  type RecordingRow = typeof liveRecordings.$inferSelect;

  /**
   * Absolute dir of a row; null unless it is exactly `recordings/<own id>` inside the project.
   * Throws when it cannot be accessed, e.g. because it is not synced yet.
   */
  const ownRecordingDir = async (
    project: ProjectState,
    row: RecordingRow,
  ): Promise<string | null> => {
    // The row comes from a possibly synced project and must not point anywhere else.
    if (!RECORDING_ID.test(row.id) || row.dir !== `recordings/${row.id}`) return null;
    const [realProject, realDir] = await Promise.all([
      realpath(project.path),
      realpath(join(project.path, 'recordings', row.id)),
    ]);
    return isInsideRoot(realProject, realDir) ? realDir : null;
  };

  /**
   * Cuts the playlist back to the segments that really exist; null when nothing is left. Throws
   * when the files cannot be accessed right now: that must never count as "nothing left".
   */
  const repairRecording = async (
    dir: string,
    forResume = false,
  ): Promise<{ durationMs: number; lastMediaAt: number } | null> => {
    const playlist = join(dir, 'index.m3u8');
    const info = await lstat(playlist).catch((error: unknown) => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    });
    const entries = await readdir(dir, { withFileTypes: true });
    // ffmpeg would write the next segments through a link planted in a synced project.
    if (forResume && entries.some((entry) => entry.isSymbolicLink())) {
      throw new Error('link in recording folder');
    }
    const names = entries.filter((f) => f.isFile()).map((f) => f.name);
    if (!info?.isFile()) {
      if (names.some((name) => name.startsWith('seg_'))) throw new Error('playlist missing');
      return null;
    }
    const text = await retryLocked(() => readFile(playlist, 'utf8'));
    const repaired = repairLocalPlaylist(text, new Set(names));
    const listed = text.split('\n').filter((line) => line.startsWith('seg_')).length;
    const missing = listed - repaired.segments;
    if (repaired.segments === 0) {
      // Segments are listed but not here (yet): a sync may still bring them.
      if (listed > 0) throw new Error('segments missing');
      return null;
    }
    // New segments would overwrite later ones that are merely unlisted or not here right now.
    // Decided before anything changes, and from the files too: an earlier "save only" attempt may
    // already have shortened the list.
    const last = repaired.text.trimEnd().split('\n').at(-1) ?? '';
    const later = names.filter((name) => /^seg_\d+\.ts$/.test(name) && name > last).length;
    if (forResume && Math.max(missing, later) > MAX_LOST_TAIL_SEGMENTS) {
      throw new Error('segments missing');
    }
    if (missing > 0) {
      // Everything after the first missing segment leaves the playlist: keep the original list.
      await writeFile(`${playlist}.${ulid()}.bak`, text, { flag: 'wx' });
    }
    // `wx` and a fresh name: never writes through a link planted in a synced project.
    const temp = `${playlist}.${ulid()}.tmp`;
    try {
      await writeFile(temp, repaired.text, { flag: 'wx' });
      await retryLocked(() => rename(temp, playlist));
    } catch (error) {
      await rm(temp, { force: true }).catch(() => undefined);
      throw error;
    }
    return { durationMs: repaired.durationMs, lastMediaAt: Math.round(info.mtimeMs) };
  };

  /** Row ids being recovered: two clicks must not start two writers. */
  const recovering = new Set<string>();
  const autoSaved = new Set<string>();
  let quitting = false;

  /** Makes the MP4 of an interrupted recording from what is on disk. */
  const saveInterrupted = async (project: ProjectState, row: RecordingRow): Promise<boolean> => {
    const dir = await ownRecordingDir(project, row);
    const media = dir === null ? null : await repairRecording(dir);
    const g = gate();
    if (!g.ok || g.project.id !== project.id) return false;
    // The row was read before several awaits: another run may have finished it meanwhile.
    const fresh = g.db.select().from(liveRecordings).where(eq(liveRecordings.id, row.id)).get();
    if (fresh?.state !== row.state || active.has(row.id)) return false;
    if (dir === null || media === null) {
      g.db
        .update(liveRecordings)
        .set({ state: 'failed', error: row.error ?? 'unreachable' })
        .where(eq(liveRecordings.id, row.id))
        .run();
      await secretStore.delete(row.id).catch(() => undefined);
      return false;
    }
    dropOpenGap(g.db, row.id);
    const source = options.sources.list().find((s) => s.id === row.sourceId);
    const rec = track({
      id: row.id,
      sourceId: row.sourceId,
      // Only read while recording; nothing connects to the stream any more.
      input: { kind: 'hls', url: '', headers: undefined },
      display: row.displayUrl,
      label: source?.label ?? 'Live',
      project,
      dir,
      startedAt: row.startedAt,
      info: { width: 0, height: 0, videoCodec: '', audioCodec: null },
      resumed: false,
      durationMs: media.durationMs,
      lastMediaAt: media.lastMediaAt,
    });
    // An earlier failed attempt is what this one repairs.
    rec.error = row.error === 'finalise_failed' ? null : asLiveError(row.error);
    rec.stopRequested = true;
    rec.resolveRecorderDone();
    setRow(rec, 'stopped', { error: rec.error, ended: row.endedAt === null });
    await secretStore.delete(row.id).catch(() => undefined);
    beginFinalise(rec);
    return true;
  };

  const recover = async ({ sourceId, action }: LiveRecoverRequest): Promise<LiveRecoverResult> => {
    const ready = await preflight();
    if (!ready.ok) return ready;
    const { project } = ready;
    const g = gate();
    if (!g.ok) return g;
    const row = g.db
      .select()
      .from(liveRecordings)
      .where(eq(liveRecordings.sourceId, sourceId))
      .get();
    if (row?.state !== 'recording' || active.has(row.id) || recovering.has(row.id)) {
      return { ok: false, error: 'not_recoverable' };
    }
    recovering.add(row.id);
    try {
      if (action === 'save') {
        return (await saveInterrupted(project, row))
          ? { ok: true }
          : { ok: false, error: 'not_recoverable' };
      }
      const url = row.kind === 'window' ? null : await secretStore.get(row.id);
      const parsed = url === null ? null : parseLiveUrl(url);
      if (!parsed) return { ok: false, error: 'no_address' };
      const headers = (await secretStore.getHeaders(row.id)) ?? undefined;
      const source = options.sources.list().find((s) => s.id === sourceId);
      const dir = await ownRecordingDir(project, row);
      const media = dir === null ? null : await repairRecording(dir, true);
      const again = gate();
      if (!again.ok) return again;
      if (!source || dir === null || media === null || again.project.id !== project.id) {
        return { ok: false, error: 'not_recoverable' };
      }
      trackRecording({
        id: row.id,
        sourceId,
        input: { kind: parsed.kind, url: parsed.url, headers },
        display: row.displayUrl,
        label: source.label,
        project,
        dir,
        startedAt: row.startedAt,
        info: source,
        resumed: true,
        durationMs: media.durationMs,
        lastMediaAt: media.lastMediaAt,
      });
      return { ok: true };
    } catch {
      // Files not accessible right now: the row is untouched, so the user can try again.
      return { ok: false, error: 'busy' };
    } finally {
      recovering.delete(row.id);
    }
  };

  /**
   * M6 SYNC-2: a guess from the start times, only while the main video is being recorded here.
   * Anything else keeps 0; `synced` stays false either way.
   */
  const suggestedOffsetMs = (db: ProjectDb, projectId: string, startedAt: number): number => {
    const main = orderAngles(db.select().from(videoSources).all())[0];
    const rec = [...active.values()].find(
      (r) =>
        r.sourceId === main?.id &&
        r.project.id === projectId &&
        (r.phase === 'recording' || r.phase === 'reconnecting'),
    );
    if (!rec) return 0;
    return estimateLiveOffsetMs({
      startedAt,
      mainStartedAt: rec.startedAt,
      mainGaps: db.select().from(recordingGaps).where(eq(recordingGaps.recordingId, rec.id)).all(),
      maxOffsetMs: MAX_ANGLE_OFFSET_MS,
    });
  };

  /** Creates folder, source and recording rows and starts the recorder job. */
  const beginRecording = async (
    project: ProjectState,
    { input, display, label: baseLabel, stampLabel, info }: BeginInput,
  ): Promise<
    | { ok: true; source: VideoSourceDto }
    | { ok: false; error: 'no_project' | 'read_only' | 'failed' }
  > => {
    // The project may have been closed or locked away while the input was opened (up to 10 s).
    const g = gate();
    if (!g.ok || g.project.id !== project.id) return { ok: false, error: 'no_project' };
    const { db } = g;

    const id = ulid();
    const sourceId = ulid();
    const relDir = `recordings/${id}`;
    const dir = join(project.path, 'recordings', id);
    try {
      await mkdir(dir, { recursive: true });
      const [realRecordings, realProject] = await Promise.all([
        realpath(join(project.path, 'recordings')),
        realpath(project.path),
      ]);
      if (!isInsideRoot(realProject, realRecordings)) throw new Error('recordings outside project');
    } catch {
      return { ok: false, error: 'failed' };
    }

    if (input.kind !== 'window') await secretStore.set(id, input.url, input.headers);
    const startedAt = now();
    const stamp = new Date(startedAt)
      .toISOString()
      .slice(0, 16)
      .replace('T', ' ')
      .replace(':', '-');
    const label = (stampLabel ? `${baseLabel} ${stamp}` : baseLabel).slice(0, 120);
    try {
      const offsetMs = suggestedOffsetMs(db, project.id, startedAt);
      db.transaction((tx) => {
        tx.insert(videoSources)
          .values({
            id: sourceId,
            label,
            path: `${relDir}/index.m3u8`,
            copied: false,
            durationMs: 0,
            fpsNum: info.fps.num,
            fpsDen: info.fps.den,
            width: info.width,
            height: info.height,
            videoCodec: info.videoCodec,
            audioCodec: info.audioCodec,
            createdAt: startedAt,
            driveFileId: null,
            youtubeVideoId: null,
            offsetMs,
          })
          .run();
        tx.insert(liveRecordings)
          .values({
            id,
            sourceId,
            kind: input.kind,
            displayUrl: display,
            state: 'recording',
            startedAt,
            endedAt: null,
            dir: relDir,
            error: null,
          })
          .run();
      });
    } catch {
      await secretStore.delete(id);
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
      return { ok: false, error: 'read_only' };
    }

    trackRecording({
      id,
      sourceId,
      input,
      display,
      label,
      project,
      dir,
      startedAt,
      info,
      resumed: false,
      durationMs: 0,
      lastMediaAt: startedAt,
    });

    const source = options.sources.list().find((s) => s.id === sourceId);
    if (!source) return { ok: false, error: 'failed' };
    return { ok: true, source };
  };

  const start = (request: LiveStartRequest): Promise<LiveStartResult> =>
    startRecording(request, undefined);

  const startFromWebstream = (input: WebstreamStartInput): Promise<LiveStartResult> =>
    startRecording({ url: input.url, label: input.label }, input.headers);

  const stop = async (sourceId: string): Promise<LiveStopResult> => {
    const g = gate();
    if (!g.ok) return g;
    const rec = [...active.values()].find((r) => r.sourceId === sourceId);
    if (!rec) {
      const row = g.db
        .select({ id: liveRecordings.id })
        .from(liveRecordings)
        .where(eq(liveRecordings.sourceId, sourceId))
        .get();
      return { ok: false, error: row ? 'not_recording' : 'not_found' };
    }
    if (rec.project.id !== g.project.id) return { ok: false, error: 'not_found' };
    if (rec.phase !== 'recording' && rec.phase !== 'reconnecting' && rec.phase !== 'stopping') {
      return { ok: false, error: 'not_recording' };
    }
    requestStop(rec);
    // The recorder job decides after ffmpeg exits: finalise if media exists, else mark failed.
    await rec.recorderDone;
    if (rec.finaliseJobId === null) return { ok: false, error: 'not_recording' };
    return { ok: true, finaliseJobId: rec.finaliseJobId };
  };

  const recordedMs = async (project: ProjectState, row: RecordingRow): Promise<number> => {
    const dir = await ownRecordingDir(project, row).catch(() => null);
    if (dir === null) return 0;
    return readFile(join(dir, 'index.m3u8'), 'utf8').then(localPlaylistDurationMs, () => 0);
  };

  const status = async (): Promise<LiveStatus> => {
    const project = projects.current();
    const db = projects.database();
    if (!project || !db) return { recordings: [], freeBytes: null, lowDisk: false };
    const free = await freeBytes(project.path).catch(() => null);
    const durations = new Map(
      db
        .select({ id: videoSources.id, durationMs: videoSources.durationMs })
        .from(videoSources)
        .all()
        .map((r) => [r.id, r.durationMs] as const),
    );
    const rows = db.select().from(liveRecordings).all();
    const gaps = gapsByRecording(db);
    const recordings: LiveRecordingStatus[] = [];
    for (const row of rows) {
      const rec = active.get(row.id);
      const kind = row.kind === 'rtsp' || row.kind === 'window' ? row.kind : 'hls';
      if (rec?.project.id === project.id) {
        recordings.push({
          sourceId: row.sourceId,
          kind,
          display: row.displayUrl,
          state: rec.phase,
          durationMs: rec.durationMs,
          bytes: rec.bytes,
          startedAt: row.startedAt,
          error: rec.error,
          segmentsKept: false,
          gaps: gaps.get(row.id) ?? [],
          reconnectSince: rec.phase === 'reconnecting' ? rec.reconnectSince : null,
          canResume: false,
          stalled: rec.phase === 'recording' && rec.stalled,
          capturesAudio:
            rec.input.kind === 'window' && !rec.captureReleased && rec.input.capture.info.audio,
        });
        continue;
      }
      if (row.state === 'stopped' && !project.readOnly && !quitting && !autoSaved.has(row.id)) {
        // The app closed while the MP4 was being made: there is nothing to ask, finish it (once).
        autoSaved.add(row.id);
        recovering.add(row.id);
        void saveInterrupted(project, row)
          .catch(() => undefined)
          .finally(() => recovering.delete(row.id));
      }
      // `recording` without a live process: the app died. A read-only project (another PC may be
      // recording right now) offers nothing; its playlist stays playable.
      const recoverable = row.state === 'recording' && !project.readOnly;
      const state: LiveState =
        row.state === 'finalized'
          ? 'finalized'
          : recoverable
            ? 'recoverable'
            : recovering.has(row.id)
              ? 'finalizing'
              : 'failed';
      const segmentsKept =
        state === 'finalized' &&
        (await stat(join(project.path, row.dir)).then(
          () => true,
          () => false,
        ));
      recordings.push({
        sourceId: row.sourceId,
        kind,
        display: row.displayUrl,
        state,
        durationMs: recoverable
          ? await recordedMs(project, row)
          : (durations.get(row.sourceId) ?? 0),
        bytes: 0,
        startedAt: row.startedAt,
        error:
          state === 'failed' ? (asLiveError(row.error) ?? 'ffmpeg_failed') : asLiveError(row.error),
        segmentsKept,
        gaps: gaps.get(row.id) ?? [],
        reconnectSince: null,
        canResume: recoverable && kind !== 'window' && (await secretStore.get(row.id)) !== null,
        stalled: false,
        capturesAudio: false,
      });
    }
    return { recordings, freeBytes: free, lowDisk: free !== null && free < LIVE_LOW_DISK_BYTES };
  };

  const deleteSegments = async (sourceId: string): Promise<LiveDeleteSegmentsResult> => {
    const g = gate();
    if (!g.ok) return g;
    const { project, db } = g;
    const row = db.select().from(liveRecordings).where(eq(liveRecordings.sourceId, sourceId)).get();
    if (!row) return { ok: false, error: 'not_found' };
    if (row.state !== 'finalized' || active.has(row.id))
      return { ok: false, error: 'not_finalized' };
    // The row's `dir` comes from a possibly synced project: only `recordings/<own id>` is valid.
    if (row.dir !== `recordings/${row.id}`) return { ok: false, error: 'not_found' };

    const dir = join(project.path, 'recordings', row.id);
    let realDir: string;
    try {
      realDir = await realpath(dir);
    } catch {
      await secretStore.delete(row.id);
      return { ok: true, freedBytes: 0 }; // already gone
    }
    const [realRecordings, realProject] = await Promise.all([
      realpath(join(project.path, 'recordings')),
      realpath(project.path),
    ]);
    if (!isInsideRoot(realProject, realRecordings) || !isInsideRoot(realRecordings, realDir)) {
      return { ok: false, error: 'not_found' };
    }
    const freedBytes = await directoryBytes(realDir);
    await rm(realDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    await secretStore.delete(row.id);
    return { ok: true, freedBytes };
  };

  return {
    start,
    startFromWebstream,
    startFromWindow,
    hasWindowRecording: () =>
      [...active.values()].some((r) => r.input.kind === 'window' && !r.captureReleased),
    stop,
    status,
    recover,
    deleteSegments,
    hasActive: () =>
      [...active.values()].some(
        (r) =>
          r.phase === 'recording' ||
          r.phase === 'reconnecting' ||
          r.phase === 'stopping' ||
          r.phase === 'finalizing',
      ),
    onProjectClosed: (projectId) => {
      for (const rec of active.values()) {
        if (rec.project.id !== projectId) continue;
        rec.abandoned = true;
        requestStop(rec);
      }
    },
    stopAll: async () => {
      quitting = true;
      const pending: Promise<unknown>[] = [];
      for (const rec of [...active.values()]) {
        if (rec.phase === 'recording' || rec.phase === 'reconnecting' || rec.phase === 'stopping') {
          requestStop(rec);
          pending.push(rec.recorderDone.then(() => rec.finalised));
        } else if (rec.finalised) {
          pending.push(rec.finalised);
        }
      }
      const timeout = new Promise<'timeout'>((resolve) => {
        const timer = setTimeout(() => {
          resolve('timeout');
        }, quitFinaliseTimeoutMs);
        timer.unref();
      });
      const outcome = await Promise.race([Promise.allSettled(pending), timeout]);
      if (outcome !== 'timeout') return;
      // Do not leave a remux ffmpeg running into a closed project; the row is left for recovery.
      const settling: Promise<unknown>[] = [];
      for (const rec of active.values()) {
        if (rec.finaliseJobId !== null) jobs.cancel(rec.finaliseJobId);
        if (rec.finalised) settling.push(rec.finalised);
      }
      await Promise.race([
        Promise.allSettled(settling),
        new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, QUIT_CANCEL_SETTLE_MS);
          timer.unref();
        }),
      ]);
    },
  };
}
