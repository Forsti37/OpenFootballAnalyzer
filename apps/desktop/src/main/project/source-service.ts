// SPDX-License-Identifier: GPL-3.0-only
// SRC-1: import local MP4 (copy job or link), probe with ffprobe, persist video_sources.
import {
  copyFile,
  lstat,
  mkdir,
  open,
  readdir,
  realpath,
  rename,
  rm,
  stat,
} from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { basename, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { isYouTubeVideoId, needsCodecWarning } from '@ofa/core';
import type {
  SourceImportError,
  SourceImportRequest,
  SourceImportResult,
  VideoSourceDto,
  YoutubeAddResult,
  YoutubeRemoteMeta,
  YoutubeRemoteMetaResult,
} from '@ofa/ipc';
import { eq } from 'drizzle-orm';
import { ulid } from 'ulid';
import type { JobContext, JobRunner } from '../jobs/job-runner';
import { driveErrorCode, type DriveClient } from '../media/drive-types';
import { driveMediaUrl, externalMediaUrl, isInsideRoot, mediaUrl } from '../media/media-path';
import {
  registerDriveMediaSource,
  registerExternalMediaFile,
  unregisterDriveMediaSource,
} from '../media/media-protocol';
import { probeMedia, type ProbeMediaFn } from '../media/probe-media';
import { probeRemoteMedia, type ProbeRemoteMediaFn } from '../media/probe-remote-media';
import { liveRecordings, projectInfo, videoSources } from './project-schema';
import type { ProjectService } from './project-service';
import { youtubeEmbedUrl, type YoutubeEmbedOptions } from '../youtube/embed-url';
import { buildYtdlpArgs } from '../youtube/ytdlp-args';
import { runYtdlp, YtdlpError } from '../youtube/run-ytdlp';

/** `\\server\share`, `//server/share`, `\\?\…` and `\\.\…` paths are never imported. */
export function isRemoteOrDevicePath(path: string): boolean {
  return /^[\\/]{2}/.test(path);
}

export interface SourceServiceOptions {
  projects: ProjectService;
  jobs: JobRunner;
  resolveFfprobePath: () => string;
  /** Override for unit tests (Linux CI check job has no ffprobe on PATH). */
  probeMedia?: ProbeMediaFn;
  /** Override for unit tests: ffprobe over HTTPS with an Authorization header. */
  probeRemoteMedia?: ProbeRemoteMediaFn;
  now?: () => number;
  youtubeEmbed?: YoutubeEmbedOptions;
  resolveYtdlpPath?: () => string;
  resolveFfmpegDir?: () => string;
}

export interface SourceService {
  list(): VideoSourceDto[];
  importFile(request: SourceImportRequest): Promise<SourceImportResult>;
  /** SRC-3: each Drive file id becomes its own streamed source. */
  importDriveFiles(args: DriveImportArgs): Promise<DriveImportResult>;
  /** SRC-3: turn a streamed Drive source into a local one (job into media/). */
  startDriveDownload(args: DriveDownloadArgs): DriveDownloadResult;
  /** SRC-2/3: download a streamed Drive or YouTube source. */
  startDownload(args: {
    sourceId: string;
    drive: Pick<DriveClient, 'getFile' | 'fetchMedia'>;
  }): DriveDownloadResult;
  addYoutube(videoId: string): YoutubeAddResult;
  setRemoteMeta(input: YoutubeRemoteMeta): YoutubeRemoteMetaResult;
  youtubeRightsSkip(): boolean;
  setYoutubeRightsSkip(skip: boolean): boolean;
  /** Re-register linked external files after a project is opened. */
  syncExternalMedia(): void;
}

/** DTO as the renderer sees it after SRC-3 (`origin`, `streaming`; see packages/ipc sources). */
export type SourceDto = VideoSourceDto;

export interface DriveImportArgs {
  fileIds: readonly string[];
  drive: Pick<DriveClient, 'getFile' | 'mediaRequest'>;
}
export interface DriveImportFailure {
  name: string;
  error: string;
}
export type DriveImportResult =
  | { ok: true; sources: SourceDto[]; failed: DriveImportFailure[] }
  | { ok: false; error: 'no_project' | 'read_only' };

export interface DriveDownloadArgs {
  sourceId: string;
  drive: Pick<DriveClient, 'getFile' | 'fetchMedia'>;
}
export type DriveDownloadResult =
  | { ok: true; jobId: string }
  | {
      ok: false;
      error:
        | 'no_project'
        | 'read_only'
        | 'not_found'
        | 'not_drive'
        | 'not_remote'
        | 'already_local'
        | 'busy';
    };

const MAX_LABEL = 200;

/**
 * Drive names are untrusted: strip separators/reserved chars and dots/spaces Windows drops,
 * keep the extension, cap the length. Pure; uniqueness is handled by the caller.
 */
export function safeDriveFileName(name: string): string {
  const cleaned = basename(name.replaceAll('\\', '/'))
    .replace(UNSAFE_FILE_CHARS, '_')
    .replace(/[. ]+$/, '')
    .trim();
  const ext = extname(cleaned).slice(0, 12);
  const stem = (ext === '' ? cleaned : cleaned.slice(0, -ext.length)).slice(0, 100).trim();
  const reserved = /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(stem);
  const safeStem = stem === '' ? 'video' : reserved ? `_${stem}` : stem;
  return `${safeStem}${ext === '' ? '.mp4' : ext}`;
}

const fail = (error: SourceImportError): SourceImportResult => ({ ok: false, error });

function safeFileLabel(filePath: string): string {
  const name = basename(filePath);
  return name === '' ? 'video' : name;
}

// Characters Windows does not allow in file names, plus ASCII control characters.
// eslint-disable-next-line no-control-regex -- control characters are exactly what we strip
const UNSAFE_FILE_CHARS = /[<>:"/\\|?*\u0000-\u001f]/g;

function mediaRelativeName(sourceId: string, filePath: string): string {
  const ext = extname(filePath).toLowerCase() || '.mp4';
  const base = basename(filePath, extname(filePath))
    .replace(UNSAFE_FILE_CHARS, '_')
    .slice(0, 80)
    .trim();
  const safe = base === '' ? 'video' : base;
  return `media/${sourceId}_${safe}${ext}`;
}

/** lstat: a dangling symlink counts as taken (stat would follow it and report "free"). */
const pathTaken = (path: string): Promise<boolean> =>
  lstat(path).then(
    () => true,
    (error: unknown) => (error as NodeJS.ErrnoException).code !== 'ENOENT',
  );

async function removeYoutubeDownloadTemps(mediaDir: string, tempId: string): Promise<void> {
  const prefix = `${tempId}.ytdl`;
  const names = await readdir(mediaDir).catch(() => [] as string[]);
  await Promise.all(
    names
      .filter((name) => name.startsWith(prefix))
      // Best effort: on Windows the merge child may still hold a temp for a moment after cancel.
      // A cleanup error must never replace the real failure (e.g. 'cancelled').
      .map((name) =>
        rm(join(mediaDir, name), { force: true, maxRetries: 5, retryDelay: 200 }).catch(
          () => undefined,
        ),
      ),
  );
}

/** yt-dlp writes outside our handle; reject a swapped symlink or a path that left media/. */
export async function assertLocalMediaFile(realMedia: string, filePath: string): Promise<void> {
  const info = await lstat(filePath);
  if (!info.isFile() || info.isSymbolicLink()) throw new Error('download is not a regular file');
  const realFile = await realpath(filePath);
  if (!isInsideRoot(realMedia, realFile)) throw new Error('download outside media folder');
}

/**
 * Reserves `<name>.part` in `mediaDir` with an exclusive create and returns the open handle. The
 * project folder may be synced from another PC, so its contents are not trusted: an existing entry
 * is never overwritten or followed. `wx` alone is not enough, because Windows follows a dangling
 * symlink and creates its target.
 */
export async function reserveMediaFile(
  mediaDir: string,
  name: string,
): Promise<{ fileName: string; partPath: string; handle: FileHandle }> {
  const ext = extname(name);
  const stem = name.slice(0, name.length - ext.length);
  for (let n = 0; n < 1000; n += 1) {
    const candidate = n === 0 ? name : `${stem} (${String(n)})${ext}`;
    const finalPath = join(mediaDir, candidate);
    const partPath = `${finalPath}.part`;
    if ((await pathTaken(finalPath)) || (await pathTaken(partPath))) continue;
    try {
      const handle = await open(partPath, 'wx');
      return { fileName: candidate, partPath, handle };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue;
      throw error;
    }
  }
  throw new Error('no free media file name');
}

/** Source rows of a live recording point at `recordings/<id>/index.m3u8` until the MP4 exists. */
const isLiveRecordingPath = (path: string): boolean =>
  /^recordings\/[^/]+\/index\.m3u8$/.test(path);

type SourceRow = typeof videoSources.$inferSelect;
/** The angle columns have database defaults, so freshly inserted rows may lack them here. */
type SourceRowInput = Omit<SourceRow, 'offsetMs' | 'isPrimary' | 'synced'> &
  Partial<Pick<SourceRow, 'offsetMs' | 'isPrimary' | 'synced'>>;

/** Main video first, then by age: this order also defines F1–F4. */
export function orderAngles<T extends Pick<SourceRow, 'id' | 'createdAt' | 'isPrimary'>>(
  rows: readonly T[],
): T[] {
  return [...rows].sort(
    (a, b) =>
      Number(b.isPrimary) - Number(a.isPrimary) ||
      a.createdAt - b.createdAt ||
      (a.id < b.id ? -1 : 1),
  );
}

function toDto(
  row: SourceRowInput,
  projectId: string,
  projectPath: string,
  embed: YoutubeEmbedOptions,
  /** Masked URL of the live recording this source belongs to (M5), if any. */
  liveDisplay: string | null = null,
): SourceDto {
  const fps = { num: row.fpsNum, den: row.fpsDen };
  const driveStreaming = row.driveFileId !== null && row.path === '';
  const youtubeStreaming =
    row.youtubeVideoId !== null && isYouTubeVideoId(row.youtubeVideoId) && row.path === '';
  // Local HLS playlist that is still growing (or at least not remuxed to MP4 yet).
  const liveStreaming = liveDisplay !== null && isLiveRecordingPath(row.path);
  const streaming = driveStreaming || youtubeStreaming || liveStreaming;
  const media = liveStreaming
    ? mediaUrl(projectId, row.path)
    : youtubeStreaming
      ? youtubeEmbedUrl(row.youtubeVideoId ?? '', embed)
      : driveStreaming
        ? driveMediaUrl(projectId, row.id)
        : row.copied && !isAbsolute(row.path)
          ? mediaUrl(projectId, row.path.replaceAll('\\', '/'))
          : externalMediaUrl(projectId, row.id);
  if (driveStreaming && row.driveFileId !== null) {
    registerDriveMediaSource(projectId, row.id, row.driveFileId);
  } else if (!streaming && (!row.copied || isAbsolute(row.path))) {
    // Linked files must stay registered for ofa-media://external/<id>.
    const absolute = isAbsolute(row.path) ? row.path : join(projectPath, row.path);
    registerExternalMediaFile(projectId, row.id, absolute);
  }
  const origin =
    liveDisplay !== null
      ? ({ kind: 'live', display: liveDisplay } as const)
      : row.youtubeVideoId !== null && isYouTubeVideoId(row.youtubeVideoId)
        ? ({ kind: 'youtube', videoId: row.youtubeVideoId } as const)
        : row.driveFileId === null
          ? null
          : ({ kind: 'drive', fileId: row.driveFileId } as const);
  return {
    id: row.id,
    label: row.label,
    mediaUrl: media,
    copied: row.copied,
    durationMs: row.durationMs,
    fps,
    width: row.width,
    height: row.height,
    videoCodec: row.videoCodec,
    audioCodec: row.audioCodec,
    codecWarning:
      youtubeStreaming || liveStreaming ? false : needsCodecWarning(row.videoCodec, row.audioCodec),
    createdAt: row.createdAt,
    origin,
    streaming,
    offsetMs: row.offsetMs ?? 0,
    isPrimary: row.isPrimary ?? false,
    synced: row.synced ?? false,
  };
}

export function createSourceService(options: SourceServiceOptions): SourceService {
  const now = options.now ?? Date.now;
  const { projects, jobs } = options;
  const runProbe = options.probeMedia ?? probeMedia;
  const runRemoteProbe = options.probeRemoteMedia ?? probeRemoteMedia;
  const embed: YoutubeEmbedOptions = options.youtubeEmbed ?? { isPackaged: true };

  const requireWritableProject = ():
    | {
        ok: true;
        project: NonNullable<ReturnType<ProjectService['current']>>;
        db: NonNullable<ReturnType<ProjectService['database']>>;
      }
    | { ok: false; error: SourceImportError } => {
    const project = projects.current();
    const db = projects.database();
    if (!project || !db) return { ok: false, error: 'no_project' };
    if (project.readOnly) return { ok: false, error: 'read_only' };
    return { ok: true, project, db };
  };

  const insertSource = async (args: {
    absolutePath: string;
    storedPath: string;
    copied: boolean;
    projectId: string;
    projectPath: string;
    db: NonNullable<ReturnType<ProjectService['database']>>;
  }): Promise<VideoSourceDto> => {
    const info = await runProbe(args.absolutePath, options.resolveFfprobePath());
    const id = ulid();
    const row = {
      id,
      label: safeFileLabel(args.absolutePath),
      path: args.storedPath,
      copied: args.copied,
      durationMs: info.durationMs,
      fpsNum: info.fps.num,
      fpsDen: info.fps.den,
      width: info.width,
      height: info.height,
      videoCodec: info.videoCodec,
      audioCodec: info.audioCodec,
      createdAt: now(),
    };
    args.db
      .insert(videoSources)
      .values({ ...row, driveFileId: null, youtubeVideoId: null })
      .run();
    return toDto(
      { ...row, driveFileId: null, youtubeVideoId: null },
      args.projectId,
      args.projectPath,
      embed,
    );
  };

  /** Source ids with a Drive download job running (one job per source). */
  const activeDownloads = new Set<string>();

  const list = (): SourceDto[] => {
    const project = projects.current();
    const db = projects.database();
    if (!project || !db) return [];
    const rows = db.select().from(videoSources).all();
    const live = new Map(
      db
        .select({ sourceId: liveRecordings.sourceId, displayUrl: liveRecordings.displayUrl })
        .from(liveRecordings)
        .all()
        .map((r) => [r.sourceId, r.displayUrl] as const),
    );
    return orderAngles(rows).map((row, index) => ({
      ...toDto(row, project.id, project.path, embed, live.get(row.id) ?? null),
      // The first one is the main video, marked or not. It defines time 0.
      ...(index === 0 ? { isPrimary: true, synced: true, offsetMs: 0 } : { isPrimary: false }),
    }));
  };

  return {
    list,
    syncExternalMedia: () => {
      void list();
    },
    importDriveFiles: async ({ fileIds, drive }) => {
      const gate = requireWritableProject();
      if (!gate.ok)
        return { ok: false, error: gate.error === 'read_only' ? 'read_only' : 'no_project' };
      const { project, db } = gate;
      const sources: SourceDto[] = [];
      const failed: DriveImportFailure[] = [];
      for (const fileId of fileIds) {
        let name = fileId;
        try {
          const meta = await drive.getFile(fileId);
          name = meta.name;
          if (!meta.mimeType.startsWith('video/')) {
            failed.push({ name, error: 'not_video' });
            continue;
          }
          const request = await drive.mediaRequest(fileId);
          const info = await runRemoteProbe(
            request.url,
            request.authorization,
            options.resolveFfprobePath(),
          );
          const row = {
            id: ulid(),
            label: name.trim().slice(0, MAX_LABEL) || 'video',
            path: '',
            copied: false,
            durationMs: info.durationMs,
            fpsNum: info.fps.num,
            fpsDen: info.fps.den,
            width: info.width,
            height: info.height,
            videoCodec: info.videoCodec,
            audioCodec: info.audioCodec,
            createdAt: now(),
            driveFileId: fileId,
            youtubeVideoId: null,
          };
          db.insert(videoSources).values(row).run();
          sources.push(toDto(row, project.id, project.path, embed));
        } catch (error) {
          const code = driveErrorCode(error);
          failed.push({ name, error: code ?? 'probe_failed' });
        }
      }
      return { ok: true, sources, failed };
    },
    startDownload: ({ sourceId, drive }) => {
      const gate = requireWritableProject();
      if (!gate.ok)
        return { ok: false, error: gate.error === 'read_only' ? 'read_only' : 'no_project' };
      const row = gate.db.select().from(videoSources).where(eq(videoSources.id, sourceId)).get();
      if (!row) return { ok: false, error: 'not_found' };
      if (row.youtubeVideoId !== null) return startYoutubeDownload(sourceId);
      if (row.driveFileId !== null) return startDrive({ sourceId, drive });
      return { ok: false, error: 'not_remote' };
    },
    addYoutube: (videoId) => {
      const gate = requireWritableProject();
      if (!gate.ok)
        return { ok: false, error: gate.error === 'read_only' ? 'read_only' : 'no_project' };
      if (!isYouTubeVideoId(videoId)) return { ok: false, error: 'invalid' };
      const { project, db } = gate;
      const row = {
        id: ulid(),
        label: `YouTube ${videoId}`,
        path: '',
        copied: false,
        durationMs: 0,
        fpsNum: 25,
        fpsDen: 1,
        width: 1280,
        height: 720,
        videoCodec: 'h264',
        audioCodec: 'aac',
        createdAt: now(),
        driveFileId: null,
        youtubeVideoId: videoId,
      };
      db.insert(videoSources).values(row).run();
      return { ok: true, source: toDto(row, project.id, project.path, embed) };
    },
    setRemoteMeta: (input) => {
      const gate = requireWritableProject();
      if (!gate.ok)
        return { ok: false, error: gate.error === 'read_only' ? 'read_only' : 'no_project' };
      const row = gate.db
        .select()
        .from(videoSources)
        .where(eq(videoSources.id, input.sourceId))
        .get();
      if (!row) return { ok: false, error: 'not_found' };
      if (row.youtubeVideoId === null) return { ok: false, error: 'not_youtube' };
      if (row.durationMs > 0) return { ok: false, error: 'already_set' };
      gate.db
        .update(videoSources)
        .set({
          durationMs: input.durationMs,
          ...(input.width !== undefined ? { width: input.width } : {}),
          ...(input.height !== undefined ? { height: input.height } : {}),
        })
        .where(eq(videoSources.id, input.sourceId))
        .run();
      return { ok: true };
    },
    youtubeRightsSkip: () => {
      const db = projects.database();
      if (!db) return false;
      return db.select().from(projectInfo).get()?.youtubeSkipDownloadConfirm === true;
    },
    setYoutubeRightsSkip: (skip) => {
      const gate = requireWritableProject();
      if (!gate.ok) return false;
      gate.db.update(projectInfo).set({ youtubeSkipDownloadConfirm: skip }).run();
      return true;
    },
    startDriveDownload: (args) => startDrive(args),
    importFile: (request) => importLocalFile(request),
  };

  function startDrive({ sourceId, drive }: DriveDownloadArgs): DriveDownloadResult {
    return startDriveDownloadImpl({ sourceId, drive });
  }

  function startYoutubeDownload(sourceId: string): DriveDownloadResult {
    const gate = requireWritableProject();
    if (!gate.ok)
      return { ok: false, error: gate.error === 'read_only' ? 'read_only' : 'no_project' };
    const { project, db } = gate;
    const row = db.select().from(videoSources).where(eq(videoSources.id, sourceId)).get();
    if (!row) return { ok: false, error: 'not_found' };
    if (row.youtubeVideoId === null || !isYouTubeVideoId(row.youtubeVideoId)) {
      return { ok: false, error: 'not_remote' };
    }
    if (row.copied || row.path !== '') return { ok: false, error: 'already_local' };
    if (activeDownloads.has(sourceId)) return { ok: false, error: 'busy' };
    const videoId = row.youtubeVideoId;
    const label = row.label;
    const resolveYtdlp = options.resolveYtdlpPath;
    const resolveFfmpeg = options.resolveFfmpegDir;
    if (resolveYtdlp === undefined || resolveFfmpeg === undefined) {
      return { ok: false, error: 'not_remote' };
    }
    const ytdlpCommand = resolveYtdlp;
    const ffmpegDir = resolveFfmpeg;

    activeDownloads.add(sourceId);
    const jobId = jobs.start('source.youtube-download', async (ctx) => {
      try {
        await runYoutubeDownload(ctx);
      } finally {
        activeDownloads.delete(sourceId);
      }
    });
    return { ok: true, jobId };

    async function runYoutubeDownload(ctx: JobContext): Promise<void> {
      const mediaDir = join(project.path, 'media');
      await mkdir(mediaDir, { recursive: true });
      const [realMedia, realProject] = await Promise.all([
        realpath(mediaDir),
        realpath(project.path),
      ]);
      if (!isInsideRoot(realProject, realMedia)) throw new Error('media folder outside project');
      const { fileName, partPath, handle } = await reserveMediaFile(
        realMedia,
        safeDriveFileName(`${label}.mp4`),
      );
      await handle.close();
      const finalPath = join(realMedia, fileName);
      // yt-dlp merge `correct_ext()` rewrites a `.part` suffix to `.part.mp4`, and an existing
      // empty placeholder makes a progressive download skip. Keep `.part` only as the name lock.
      // yt-dlp would follow a link planted in a synced project: nobody can guess this name.
      const tempId = ulid();
      const downloadPath = join(realMedia, `${tempId}.ytdl.mp4`);
      let renamed = false;
      try {
        await runYtdlp({
          command: ytdlpCommand(),
          args: buildYtdlpArgs({
            videoId,
            ffmpegDir: ffmpegDir(),
            outputPath: downloadPath,
          }),
          signal: ctx.signal,
          onProgress: (progress) => {
            ctx.reportProgress(progress);
          },
        });
        const current = projects.current();
        const currentDb = projects.database();
        if (current?.id !== project.id || !currentDb) throw new Error('project closed');
        if (current.readOnly) throw new Error('read only');
        if (await pathTaken(finalPath)) throw new Error('media file name taken');
        await assertLocalMediaFile(realMedia, downloadPath);
        await rename(downloadPath, finalPath);
        renamed = true;
        await rm(partPath, { force: true });
        // Placeholder width/duration from addYoutube must be replaced with the real file.
        const info = await runProbe(finalPath, options.resolveFfprobePath());
        currentDb
          .update(videoSources)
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
          .where(eq(videoSources.id, sourceId))
          .run();
        void list();
      } catch (error) {
        await rm(partPath, { force: true });
        // A failed probe/DB update after the rename would leave a large file with no source row.
        if (renamed) await rm(finalPath, { force: true }).catch(() => undefined);
        await removeYoutubeDownloadTemps(realMedia, tempId);
        if (error instanceof YtdlpError) throw new Error(error.code, { cause: error });
        throw error;
      }
      ctx.reportProgress(1);
    }
  }

  function startDriveDownloadImpl({ sourceId, drive }: DriveDownloadArgs): DriveDownloadResult {
    const gate = requireWritableProject();
    if (!gate.ok)
      return { ok: false, error: gate.error === 'read_only' ? 'read_only' : 'no_project' };
    const { project, db } = gate;
    const row = db.select().from(videoSources).where(eq(videoSources.id, sourceId)).get();
    if (!row) return { ok: false, error: 'not_found' };
    if (row.driveFileId === null) return { ok: false, error: 'not_drive' };
    if (row.copied || row.path !== '') return { ok: false, error: 'already_local' };
    // The UI disables the button, but IPC must not start a second multi-GB copy either.
    if (activeDownloads.has(sourceId)) return { ok: false, error: 'busy' };
    const fileId = row.driveFileId;
    const label = row.label;

    activeDownloads.add(sourceId);
    const jobId = jobs.start('source.drive-download', async (ctx) => {
      try {
        await runDownload(ctx);
      } finally {
        activeDownloads.delete(sourceId);
      }
    });
    return { ok: true, jobId };

    async function runDownload(ctx: JobContext): Promise<void> {
      const mediaDir = join(project.path, 'media');
      await mkdir(mediaDir, { recursive: true });
      // `media/` itself could be a junction/symlink planted in a synced project folder.
      const [realMedia, realProject] = await Promise.all([
        realpath(mediaDir),
        realpath(project.path),
      ]);
      if (!isInsideRoot(realProject, realMedia)) throw new Error('media folder outside project');
      const { fileName, partPath, handle } = await reserveMediaFile(
        realMedia,
        safeDriveFileName(label),
      );
      const finalPath = join(realMedia, fileName);
      try {
        const meta = await drive.getFile(fileId);
        const response = await drive.fetchMedia(fileId, null, ctx.signal);
        if (!response.ok || response.body === null) throw new Error('download failed');
        const header = Number(response.headers.get('Content-Length'));
        const total = meta.size ?? (Number.isFinite(header) && header > 0 ? header : null);
        let received = 0;
        await pipeline(
          Readable.fromWeb(response.body),
          async function* (source: AsyncIterable<Uint8Array>) {
            for await (const chunk of source) {
              received += chunk.byteLength;
              if (total !== null) ctx.reportProgress(Math.min(0.99, received / total));
              yield chunk;
            }
          },
          handle.createWriteStream(),
          { signal: ctx.signal },
        );
        if (total !== null && received !== total) throw new Error('incomplete download');
        const current = projects.current();
        const currentDb = projects.database();
        if (current?.id !== project.id || !currentDb) throw new Error('project closed');
        if (current.readOnly) throw new Error('read only');
        // Never replace something that appeared under the final name meanwhile.
        if (await pathTaken(finalPath)) throw new Error('media file name taken');
        await rename(partPath, finalPath);
        // The row only changes after the rename: a crash before leaves just a stray .part.
        currentDb
          .update(videoSources)
          .set({ path: `media/${fileName}`, copied: true })
          .where(eq(videoSources.id, sourceId))
          .run();
        unregisterDriveMediaSource(project.id, sourceId);
        void list();
      } catch (error) {
        await handle.close().catch(() => undefined);
        await rm(partPath, { force: true }); // our own exclusive file, never a foreign entry
        throw error;
      }
      ctx.reportProgress(1);
    }
  }

  async function importLocalFile(request: SourceImportRequest): Promise<SourceImportResult> {
    const gate = requireWritableProject();
    if (!gate.ok) return fail(gate.error);
    const { project, db } = gate;
    // UNC and device paths would make Windows contact other hosts (SMB, NTLM) just by stat().
    if (isRemoteOrDevicePath(request.absolutePath)) return fail('not_a_file');
    const absolutePath = resolve(request.absolutePath);

    let fileStat;
    try {
      fileStat = await stat(absolutePath);
    } catch {
      return fail('not_found');
    }
    if (!fileStat.isFile()) return fail('not_a_file');

    const insideProject = (() => {
      const rel = relative(project.path, absolutePath);
      return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
    })();

    if (!request.copyIntoProject) {
      try {
        const storedPath = insideProject
          ? relative(project.path, absolutePath).replaceAll('\\', '/')
          : absolutePath;
        const copied = insideProject;
        const source = await insertSource({
          absolutePath,
          storedPath,
          copied,
          projectId: project.id,
          projectPath: project.path,
          db,
        });
        return { ok: true, result: { kind: 'source', source } };
      } catch (error) {
        console.error('source import (link) failed', error);
        return fail('probe_failed');
      }
    }

    // Copy into media/ as a cancellable job with progress.
    const sourceId = ulid();
    const relativePath = mediaRelativeName(sourceId, absolutePath);
    const destPath = join(project.path, ...relativePath.split('/'));

    const jobId = jobs.start('source.copy', async (ctx) => {
      const throwIfAborted = (): void => {
        if (ctx.signal.aborted) throw new Error('cancelled');
      };
      ctx.reportProgress(0.02);
      // Probe first: a file ffprobe cannot read is never copied into the project.
      const info = await runProbe(absolutePath, options.resolveFfprobePath());
      throwIfAborted();
      ctx.reportProgress(0.1);
      await mkdir(join(project.path, 'media'), { recursive: true });
      try {
        await copyFile(absolutePath, destPath);
        throwIfAborted();
        ctx.reportProgress(0.9);
        // Project may have been closed during the copy.
        const current = projects.current();
        const currentDb = projects.database();
        if (current?.id !== project.id || !currentDb) {
          throw new Error('project closed');
        }
        if (current.readOnly) throw new Error('read only');
        currentDb
          .insert(videoSources)
          .values({
            id: sourceId,
            label: safeFileLabel(absolutePath),
            path: relativePath,
            copied: true,
            durationMs: info.durationMs,
            fpsNum: info.fps.num,
            fpsDen: info.fps.den,
            width: info.width,
            height: info.height,
            videoCodec: info.videoCodec,
            audioCodec: info.audioCodec,
            createdAt: now(),
            driveFileId: null,
            youtubeVideoId: null,
          })
          .run();
      } catch (error) {
        // Never leave a partial or unreferenced copy in media/: cancel, disk full, or the
        // project closed / went read-only (lock lost) while a multi-GB copy was running.
        await rm(destPath, { force: true });
        throw error;
      }
      ctx.reportProgress(1);
    });

    return { ok: true, result: { kind: 'job', jobId } };
  }
}
