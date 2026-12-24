// SPDX-License-Identifier: GPL-3.0-only
// IO-4: OFA JSON export of the open project and import as a new standalone project.
// IO-2 Sportscode XML uses the same importDocument path after parsing.
// File-less service: main's IPC handler owns dialogs and file I/O (CONTRIBUTING.md).
import { rmSync } from 'node:fs';
import { validateTemplate } from '@ofa/core';
import type {
  InteropImportError,
  InteropImportSportscodeError,
  ProjectState,
  TeamSnapshot,
} from '@ofa/ipc';
import {
  buildOfaDocument,
  parseOfaDocument,
  serializeOfaDocument,
  sportscodeXmlToOfaDocument,
  type OfaDocument,
  type OfaMatch,
  type OfaSource,
  type OfaTag,
  type OfaTagInput,
  type OfaTagLink,
  type SportscodeImportReport,
} from '@ofa/interop';
import { ulid } from 'ulid';
import { asc } from 'drizzle-orm';
import {
  activeTemplateSnapshot,
  matchSnapshot,
  milestones,
  projectInfo,
  tagLinks as tagLinksTable,
  tags as tagsTable,
  videoSources,
} from '../project/project-schema';
import { milestoneDtoToRow, milestoneRowToDto } from '../project/milestone-service';
import type { ProjectService } from '../project/project-service';
import { mainRecordingGaps } from '../live/recording-gaps';
import { orderAngles } from '../project/source-service';
import type { RecentProjects } from '../project/recent-projects';
import type { TemplateService } from '../tag/template-service';

const MAX_REPORT_WARNINGS = 50;
const MAX_REPORT_CHARS = 500;
const MAX_NAME_SUFFIX = 99;

function clipReportLines(lines: readonly string[] | undefined): string[] | undefined {
  if (lines === undefined) return undefined;
  return lines
    .slice(0, 50)
    .map((line) => (line.length > MAX_REPORT_CHARS ? line.slice(0, MAX_REPORT_CHARS) : line));
}

export type OfaExportResult =
  | { ok: true; text: string; suggestedName: string }
  | { ok: false; error: 'no_project' | 'no_template' | 'failed' };

export type OfaImportResult =
  | {
      ok: true;
      project: ProjectState;
      report: { tags: number; links: number; templateAdded: boolean; warnings: string[] };
    }
  | {
      ok: false;
      error: Exclude<InteropImportError, 'cancelled' | 'read_failed'>;
      issues?: string[];
    };

export type SportscodeAppImportResult =
  | {
      ok: true;
      project: ProjectState;
      report: SportscodeImportReport & { templateAdded: boolean };
    }
  | {
      ok: false;
      error: Exclude<InteropImportSportscodeError, 'cancelled' | 'read_failed'>;
      issues?: string[];
    };

export type OfaDocumentResult =
  | { ok: true; document: OfaDocument; projectName: string }
  | { ok: false; error: 'no_project' | 'no_template' | 'failed' };

export interface OfaJsonService {
  /** Reads the open project into the shared export document (OFA JSON, Sportscode XML, CSV). */
  buildDocument(): OfaDocumentResult;
  buildExport(): OfaExportResult;
  importText(text: string): OfaImportResult;
  importSportscodeXml(xml: string, fileName: string): SportscodeAppImportResult;
}

export interface OfaJsonServiceOptions {
  projects: ProjectService;
  /** App-DB template library. */
  templates: TemplateService;
  recent: RecentProjects;
  appInfo: () => { name: string; version: string };
  now?: () => number;
  newId?: () => string;
  projectsFolder: () => string;
  /** Test hook: runs inside the import transaction after all inserts. */
  afterInsert?: () => void;
}

/** `\\server\share`, `//server/share`, `\\?\…` and `\\.\…` are never read or written. */
export function isUncOrDevicePath(path: string): boolean {
  return /^[\\/]{2}/.test(path);
}

const parseJson = (raw: string): unknown => JSON.parse(raw) as unknown;

function baseName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

/** Windows-safe file name for an export of the project, with the given extension. */
export function exportFileName(projectName: string, extension = 'ofa.json'): string {
  // eslint-disable-next-line no-control-regex -- Windows file names forbid control characters
  const cleaned = projectName.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim();
  return `${cleaned === '' ? 'project' : cleaned}.${extension}`;
}

export function createOfaJsonService(options: OfaJsonServiceOptions): OfaJsonService {
  const now = options.now ?? Date.now;
  const newId = options.newId ?? ulid;
  const { projects } = options;

  const buildDocument = (): OfaDocumentResult => {
    const state = projects.current();
    const db = projects.database();
    if (!state || !db) return { ok: false, error: 'no_project' };
    try {
      const info = db.select().from(projectInfo).get();
      const matchRow = db.select().from(matchSnapshot).get();
      const snapshotRow = db.select().from(activeTemplateSnapshot).get();
      if (!snapshotRow) return { ok: false, error: 'no_template' };
      const checked = validateTemplate(parseJson(snapshotRow.document));
      if (!checked.ok || checked.template === null) return { ok: false, error: 'no_template' };

      // Quick projects (no library match) have no snapshot: the format allows `match: null`.
      const match: OfaMatch | null = matchRow
        ? {
            id: matchRow.matchId,
            date: matchRow.date,
            competition: matchRow.competition,
            venue: matchRow.venue,
            notes: matchRow.notes,
            homeTeam: parseJson(matchRow.homeTeam) as TeamSnapshot,
            awayTeam: parseJson(matchRow.awayTeam) as TeamSnapshot,
            ownPlayers: parseJson(matchRow.ownPlayers) as OfaMatch['ownPlayers'],
          }
        : null;
      const tagInputs: OfaTagInput[] = db
        .select()
        .from(tagsTable)
        .orderBy(asc(tagsTable.startMs), asc(tagsTable.id))
        .all()
        .map((row) => ({
          id: row.id,
          categoryId: row.categoryId,
          startMs: row.startMs,
          endMs: row.endMs,
          playerIds: parseJson(row.playerIds) as string[],
          labelIds: parseJson(row.labelIds) as string[],
          rating: row.rating as OfaTag['rating'],
          pitchPos: row.pitchPos === null ? null : (parseJson(row.pitchPos) as OfaTag['pitchPos']),
          note: row.note,
          open: row.open,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
          authorId: row.authorId,
        }));
      const links: OfaTagLink[] = db
        .select()
        .from(tagLinksTable)
        .orderBy(asc(tagLinksTable.createdAt), asc(tagLinksTable.id))
        .all()
        .map((row) => ({
          id: row.id,
          fromTagId: row.fromTagId,
          toTagId: row.toTagId,
          kind: row.kind as OfaTagLink['kind'],
          createdAt: row.createdAt,
        }));
      // Media info only; the file name is the basename, never the (possibly absolute) path.
      // Same order and main video as `sources.list()`: the first one defines time 0.
      const sources: OfaSource[] = orderAngles(db.select().from(videoSources).all()).map(
        (row, index) => ({
          id: row.id,
          label: row.label,
          fileName: baseName(row.path),
          durationMs: row.durationMs,
          fps: { num: row.fpsNum, den: row.fpsDen },
          width: row.width,
          height: row.height,
          videoCodec: row.videoCodec,
          audioCodec: row.audioCodec,
          offsetMs: index === 0 ? 0 : row.offsetMs,
          isPrimary: index === 0,
          synced: index === 0 || row.synced,
        }),
      );

      const document = buildOfaDocument({
        projectName: state.name,
        app: options.appInfo(),
        now: new Date(now()),
        match,
        template: checked.template,
        tags: tagInputs,
        tagLinks: links,
        sources,
        milestones: db
          .select()
          .from(milestones)
          .orderBy(asc(milestones.tMs), asc(milestones.id))
          .all()
          .map(milestoneRowToDto),
        ...(info ? { periodMinutes: info.periodMinutes } : {}),
        recordingGaps: mainRecordingGaps(db),
      });
      return { ok: true, document, projectName: state.name };
    } catch (error) {
      console.error('Building the export document failed', error);
      return { ok: false, error: 'failed' };
    }
  };

  const buildExport = (): OfaExportResult => {
    const built = buildDocument();
    if (!built.ok) return built;
    try {
      return {
        ok: true,
        text: serializeOfaDocument(built.document),
        suggestedName: exportFileName(built.projectName),
      };
    } catch (error) {
      console.error('OFA JSON export failed', error);
      return { ok: false, error: 'failed' };
    }
  };

  const createUniqueProject = (name: string): ProjectState | null => {
    for (let n = 1; n <= MAX_NAME_SUFFIX; n += 1) {
      const candidate = n === 1 ? name : `${name} (${n})`;
      const created = projects.create(options.projectsFolder(), candidate);
      if (created.ok) return created.project;
      if (created.error !== 'exists') return null;
    }
    return null;
  };

  const insertDocument = (document: OfaDocument): void => {
    const db = projects.database();
    if (!db) throw new Error('no_project');
    const stamp = now();
    const projectId = projects.current()?.id ?? '';
    db.transaction((tx) => {
      const { match, periodMinutes } = document;
      if (periodMinutes !== undefined) tx.update(projectInfo).set({ periodMinutes }).run();
      if (match !== null) {
        tx.insert(matchSnapshot)
          .values({
            matchId: match.id,
            date: match.date,
            competition: match.competition,
            venue: match.venue,
            notes: match.notes,
            homeTeam: JSON.stringify(match.homeTeam),
            awayTeam: JSON.stringify(match.awayTeam),
            ownPlayers: JSON.stringify(match.ownPlayers),
          })
          .run();
      }
      tx.insert(activeTemplateSnapshot)
        .values({
          id: 'active',
          templateId: document.template.id,
          document: JSON.stringify(document.template),
          updatedAt: stamp,
        })
        .run();
      for (const tag of document.tags) {
        tx.insert(tagsTable)
          .values({
            id: tag.id,
            matchId: match?.id ?? projectId,
            categoryId: tag.categoryId,
            startMs: tag.startMs,
            endMs: tag.endMs,
            playerIds: JSON.stringify(tag.playerIds),
            labelIds: JSON.stringify(tag.labelIds),
            rating: tag.rating,
            pitchPos: tag.pitchPos === null ? null : JSON.stringify(tag.pitchPos),
            note: tag.note,
            open: false,
            createdAt: tag.createdAt,
            updatedAt: tag.updatedAt,
            authorId: tag.authorId,
          })
          .run();
      }
      for (const milestone of document.milestones ?? []) {
        tx.insert(milestones).values(milestoneDtoToRow(milestone)).run();
      }
      for (const link of document.tagLinks) {
        tx.insert(tagLinksTable)
          .values({
            id: link.id,
            fromTagId: link.fromTagId,
            toTagId: link.toTagId,
            kind: link.kind,
            createdAt: link.createdAt,
          })
          .run();
      }
      options.afterInsert?.();
    });
  };

  /**
   * Creates a standalone project from a validated export document (IO-4 and IO-2).
   * Failure after project creation removes the half-created folder.
   */
  const importDocument = (
    document: OfaDocument,
  ):
    | { ok: true; project: ProjectState; templateAdded: boolean }
    | { ok: false; error: 'create_failed' } => {
    const project = createUniqueProject(document.project.name);
    if (!project) return { ok: false, error: 'create_failed' };
    try {
      insertDocument(document);
    } catch (error) {
      console.error('Document import failed; removing the half-created project', error);
      projects.close();
      options.recent.forget(project.path);
      try {
        rmSync(project.path, { recursive: true, force: true });
      } catch (cleanupError) {
        console.error('Removing the half-created project failed', cleanupError);
      }
      return { ok: false, error: 'create_failed' };
    }

    let templateAdded = false;
    try {
      if (options.templates.get(document.template.id) === null) {
        templateAdded = options.templates.create(document.template).ok;
      }
    } catch (error) {
      // The project is complete without the library copy; do not fail the import for it.
      console.error('Adding the imported template to the library failed', error);
    }

    return {
      ok: true,
      project: projects.current() ?? project,
      templateAdded,
    };
  };

  const importText = (text: string): OfaImportResult => {
    const parsed = parseOfaDocument(text);
    if (!parsed.ok) return { ok: false, error: parsed.error, issues: parsed.issues };
    const { document } = parsed;
    const imported = importDocument(document);
    if (!imported.ok) return imported;
    return {
      ok: true,
      project: imported.project,
      report: {
        tags: document.tags.length,
        links: document.tagLinks.length,
        templateAdded: imported.templateAdded,
        warnings: parsed.warnings.slice(0, MAX_REPORT_WARNINGS).map((w) => `${w.code}:${w.ref}`),
      },
    };
  };

  const importSportscodeXml = (xml: string, fileName: string): SportscodeAppImportResult => {
    const parsed = sportscodeXmlToOfaDocument(xml, {
      now: new Date(now()),
      fileName,
      newId,
      appInfo: options.appInfo(),
    });
    if (!parsed.ok) {
      const issues = clipReportLines(parsed.issues);
      return issues === undefined
        ? { ok: false, error: parsed.error }
        : { ok: false, error: parsed.error, issues };
    }

    // Same semantic checks as OFA JSON (template hotkeys, unique ids, tag/link references).
    const checked = parseOfaDocument(serializeOfaDocument(parsed.document));
    if (!checked.ok) {
      const issues = clipReportLines(checked.issues);
      return issues === undefined
        ? { ok: false, error: 'invalid' }
        : { ok: false, error: 'invalid', issues };
    }

    const imported = importDocument(checked.document);
    if (!imported.ok) return imported;
    return {
      ok: true,
      project: imported.project,
      report: {
        ...parsed.report,
        templateAdded: imported.templateAdded,
        warnings: (clipReportLines(parsed.report.warnings) ?? []).slice(0, MAX_REPORT_WARNINGS),
      },
    };
  };

  return { buildDocument, buildExport, importText, importSportscodeXml };
}
