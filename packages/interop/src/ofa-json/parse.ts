// SPDX-License-Identifier: GPL-3.0-only
import { isPeriodMilestone, maxMilestonePlayers, validateTemplate } from '@ofa/core';
import { MIGRATIONS, migrateOfaDocument, type OfaMigration } from './migrate';
import { OFA_FORMAT, OFA_SCHEMA_VERSION, ofaDocumentSchema, type OfaDocument } from './schema';

/** Maximum accepted text length (characters). */
export const OFA_MAX_TEXT_CHARS = 50 * 1024 * 1024;

export interface OfaWarning {
  code: 'unknown_category' | 'unknown_label';
  tagId: string;
  /** The offending category or label id. */
  ref: string;
}

export type OfaParseError = 'too_large' | 'invalid_json' | 'not_ofa' | 'newer_version' | 'invalid';

export type OfaParseResult =
  | { ok: true; document: OfaDocument; warnings: OfaWarning[] }
  | { ok: false; error: OfaParseError; issues: string[] };

const MAX_ISSUES = 20;

function fail(error: OfaParseError, issues: string[] = []): OfaParseResult {
  return { ok: false, error, issues: issues.slice(0, MAX_ISSUES) };
}

function semanticIssues(doc: OfaDocument): string[] {
  const issues: string[] = [];
  const tagIds = new Set<string>();
  for (const tag of doc.tags) {
    if (tagIds.has(tag.id)) issues.push(`duplicate tag id ${tag.id}`);
    tagIds.add(tag.id);
    if (tag.endMs < tag.startMs) issues.push(`tag ${tag.id}: endMs < startMs`);
  }
  const linkIds = new Set<string>();
  const milestoneIds = new Set<string>();
  const periods = new Set<string>();
  for (const item of doc.milestones ?? []) {
    if (milestoneIds.has(item.id)) issues.push(`duplicate milestone id ${item.id}`);
    milestoneIds.add(item.id);
    const period = isPeriodMilestone(item.type);
    if (period && periods.has(item.type)) issues.push(`milestone ${item.type} exists twice`);
    if (period) periods.add(item.type);
    if (period !== (item.team === null) || item.playerIds.length > maxMilestonePlayers(item.type)) {
      issues.push(`milestone ${item.id}: team or players do not fit ${item.type}`);
    }
  }
  for (const link of doc.tagLinks) {
    if (linkIds.has(link.id)) issues.push(`duplicate link id ${link.id}`);
    linkIds.add(link.id);
    if (!tagIds.has(link.fromTagId)) issues.push(`link ${link.id}: unknown fromTagId`);
    if (!tagIds.has(link.toTagId)) issues.push(`link ${link.id}: unknown toTagId`);
  }
  return issues;
}

function templateWarnings(doc: OfaDocument): OfaWarning[] {
  const categories = new Set(doc.template.categories.map((c) => c.id));
  const labels = new Set(doc.template.labelGroups.flatMap((g) => g.labels.map((l) => l.id)));
  const warnings: OfaWarning[] = [];
  for (const tag of doc.tags) {
    if (!categories.has(tag.categoryId)) {
      warnings.push({ code: 'unknown_category', tagId: tag.id, ref: tag.categoryId });
    }
    for (const labelId of tag.labelIds) {
      if (!labels.has(labelId))
        warnings.push({ code: 'unknown_label', tagId: tag.id, ref: labelId });
    }
  }
  return warnings;
}

/** Untrusted input: never throws. Order: size → JSON → format → version → migrate → zod → semantics. */
export function parseOfaDocument(
  text: string,
  migrations: Record<number, OfaMigration> = MIGRATIONS,
  currentVersion: number = OFA_SCHEMA_VERSION,
): OfaParseResult {
  try {
    if (text.length > OFA_MAX_TEXT_CHARS) return fail('too_large');
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return fail('invalid_json');
    }
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return fail('not_ofa');
    const header = raw as Record<string, unknown>;
    if (header.format !== OFA_FORMAT) return fail('not_ofa');
    const version = header.schemaVersion;
    if (typeof version !== 'number' || !Number.isInteger(version) || version < 0) {
      return fail('invalid', ['schemaVersion must be a non-negative integer']);
    }
    if (version > currentVersion) return fail('newer_version', [`schemaVersion ${version}`]);

    let migrated: unknown = raw;
    if (version < currentVersion) {
      try {
        migrated = migrateOfaDocument(raw, version, migrations, currentVersion);
      } catch (err) {
        return fail('invalid', [err instanceof Error ? err.message : 'migration failed']);
      }
    }

    const parsed = ofaDocumentSchema.safeParse(migrated);
    if (!parsed.success) {
      return fail(
        'invalid',
        parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
      );
    }
    // Same semantic template rules as the template editor (unique ids, hotkeys, references):
    // an imported template becomes the project's tag panel and keymap.
    const checked = validateTemplate(parsed.data.template);
    if (!checked.ok || checked.template === null) {
      return fail(
        'invalid',
        checked.issues.map((i) => `template.${i.path}: ${i.message}`),
      );
    }
    const document: OfaDocument = { ...parsed.data, template: checked.template };
    const issues = semanticIssues(document);
    if (issues.length > 0) return fail('invalid', issues);
    return { ok: true, document, warnings: templateWarnings(document) };
  } catch (err) {
    return fail('invalid', [err instanceof Error ? err.message : 'unexpected error']);
  }
}
