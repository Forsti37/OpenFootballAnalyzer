// SPDX-License-Identifier: GPL-3.0-only
// IO-1: Sportscode XML text for the open project. File-less; the IPC handler owns dialog + write.
import type { SportscodeExportOptions } from '@ofa/ipc';
import {
  buildSportscodeXml,
  resolveTimeOffsetMs,
  type SportscodeExportOptions as InteropOptions,
} from '@ofa/interop';
import { exportFileName, type OfaJsonService } from './ofa-json-service';

// Compile-time guard: the IPC zod mirror must stay assignable to the interop options type.
type IpcMirrorMatchesInterop =
  Omit<SportscodeExportOptions, 'tagIds' | 'timeBase'> extends Omit<InteropOptions, 'tagIds'>
    ? NonNullable<SportscodeExportOptions['tagIds']> extends NonNullable<InteropOptions['tagIds']>
      ? true
      : never
    : never;
export const IPC_MIRROR_OK: IpcMirrorMatchesInterop = true;

export type SportscodeExportBuild =
  | { ok: true; text: string; suggestedName: string }
  | { ok: false; error: 'no_project' | 'no_template' | 'failed' };

export function buildSportscodeExport(
  service: Pick<OfaJsonService, 'buildDocument'>,
  options: SportscodeExportOptions,
): SportscodeExportBuild {
  const built = service.buildDocument();
  if (!built.ok) return built;
  try {
    return {
      ok: true,
      text: buildSportscodeXml(built.document, {
        language: options.language,
        groups: options.groups,
        anonymise: options.anonymise,
        timeOffsetMs: resolveTimeOffsetMs(
          options.timeBase ?? 'video',
          built.document.milestones?.find(({ type }) => type === 'kickoff_1h')?.tMs ?? null,
        ),
        ...(options.tagIds === undefined ? {} : { tagIds: options.tagIds }),
      }),
      suggestedName: exportFileName(built.projectName, 'xml'),
    };
  } catch (error) {
    console.error('Sportscode XML export failed', error);
    return { ok: false, error: 'failed' };
  }
}
