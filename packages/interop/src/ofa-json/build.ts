// SPDX-License-Identifier: GPL-3.0-only
import type { TagTemplate } from '@ofa/core';
import {
  OFA_FORMAT,
  OFA_SCHEMA_VERSION,
  ofaDocumentSchema,
  type OfaDocument,
  type OfaMatch,
  type OfaMilestone,
  type OfaRecordingGap,
  type OfaSource,
  type OfaTag,
  type OfaTagLink,
} from './schema';

/** A tag as stored in the project DB; `open` is dropped on export (tags are exported closed). */
export type OfaTagInput = OfaTag & { open?: boolean };

export interface OfaBuildInput {
  projectName: string;
  app: { name: string; version: string };
  now: Date;
  match: OfaMatch | null;
  template: TagTemplate;
  tags: readonly OfaTagInput[];
  tagLinks: readonly OfaTagLink[];
  sources: readonly OfaSource[];
  milestones?: readonly OfaMilestone[];
  periodMinutes?: number;
  recordingGaps?: readonly OfaRecordingGap[];
}

function stripOpen(tag: OfaTagInput): OfaTag {
  return {
    id: tag.id,
    categoryId: tag.categoryId,
    startMs: tag.startMs,
    endMs: tag.endMs,
    playerIds: tag.playerIds,
    labelIds: tag.labelIds,
    rating: tag.rating,
    pitchPos: tag.pitchPos,
    note: tag.note,
    createdAt: tag.createdAt,
    updatedAt: tag.updatedAt,
    authorId: tag.authorId,
  };
}

export function buildOfaDocument(input: OfaBuildInput): OfaDocument {
  return {
    format: OFA_FORMAT,
    schemaVersion: OFA_SCHEMA_VERSION,
    exportedAt: input.now.toISOString(),
    app: { name: input.app.name, version: input.app.version },
    project: { name: input.projectName },
    match: input.match,
    template: input.template,
    tags: input.tags.map(stripOpen),
    tagLinks: [...input.tagLinks],
    sources: [...input.sources],
    milestones: [...(input.milestones ?? [])],
    ...(input.periodMinutes === undefined ? {} : { periodMinutes: input.periodMinutes }),
    ...(input.recordingGaps === undefined ? {} : { recordingGaps: [...input.recordingGaps] }),
  };
}

/** 2-space JSON, key order fixed by the schema (not by the caller's object), trailing newline. */
export function serializeOfaDocument(doc: OfaDocument): string {
  return `${JSON.stringify(ofaDocumentSchema.parse(doc), null, 2)}\n`;
}
