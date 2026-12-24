// SPDX-License-Identifier: GPL-3.0-only
// Migration chain for older OFA JSON documents. Key n migrates a document n → n+1.
import { OFA_SCHEMA_VERSION } from './schema';

export { OFA_SCHEMA_VERSION };

export type OfaMigration = (doc: unknown) => unknown;

/** Empty while v1 is the only version. Never edit an old step; add the next one. */
export const MIGRATIONS: Record<number, OfaMigration> = {};

/** Applies steps `from … target-1`. Throws if a step is missing (caller maps to 'invalid'). */
export function migrateOfaDocument(
  raw: unknown,
  from: number,
  migrations: Record<number, OfaMigration> = MIGRATIONS,
  target: number = OFA_SCHEMA_VERSION,
): unknown {
  let doc = raw;
  for (let version = from; version < target; version += 1) {
    const step = migrations[version];
    if (!step) throw new Error(`No migration from schemaVersion ${version}`);
    doc = step(doc);
    if (doc !== null && typeof doc === 'object') {
      (doc as Record<string, unknown>).schemaVersion = version + 1;
    }
  }
  return doc;
}
