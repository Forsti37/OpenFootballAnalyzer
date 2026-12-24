// SPDX-License-Identifier: GPL-3.0-only
// IO-3: tag-list CSV for the open project. File-less; the IPC handler owns dialog + write.
import type { TagsCsvExportOptions } from '@ofa/ipc';
import { buildTagsCsv, resolveTimeOffsetMs, type TagsCsvOptions } from '@ofa/interop';
import { exportFileName, type OfaJsonService } from './ofa-json-service';

// Compile-time guard: the IPC zod mirror must stay assignable to the interop options type.
type IpcMirrorMatchesInterop =
  Omit<TagsCsvExportOptions, 'tagIds' | 'timeBase'> extends Omit<
    TagsCsvOptions,
    'tagIds' | 'timeOffsetMs'
  >
    ? NonNullable<TagsCsvExportOptions['tagIds']> extends NonNullable<TagsCsvOptions['tagIds']>
      ? true
      : never
    : never;
export const TAGS_CSV_IPC_MIRROR_OK: IpcMirrorMatchesInterop = true;

export type TagsCsvExportBuild =
  | { ok: true; text: string; suggestedName: string }
  | { ok: false; error: 'no_project' | 'no_template' | 'failed' };

export function buildTagsCsvExport(
  service: Pick<OfaJsonService, 'buildDocument'>,
  options: TagsCsvExportOptions,
): TagsCsvExportBuild {
  const built = service.buildDocument();
  if (!built.ok) return built;
  try {
    return {
      ok: true,
      text: buildTagsCsv(built.document, {
        language: options.language,
        timeOffsetMs: resolveTimeOffsetMs(
          options.timeBase ?? 'video',
          built.document.milestones?.find(({ type }) => type === 'kickoff_1h')?.tMs ?? null,
        ),
        ...(options.tagIds === undefined ? {} : { tagIds: options.tagIds }),
      }),
      suggestedName: exportFileName(built.projectName, 'csv'),
    };
  } catch (error) {
    console.error('Tag CSV export failed', error);
    return { ok: false, error: 'failed' };
  }
}
