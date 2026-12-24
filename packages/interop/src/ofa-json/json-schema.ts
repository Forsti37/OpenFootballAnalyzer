// SPDX-License-Identifier: GPL-3.0-only
import { z } from 'zod';
import { ofaDocumentSchema } from './schema';

export const OFA_JSON_SCHEMA_ID =
  'https://github.com/Forsti37/OpenFootballAnalyzer/schema/ofa-v1.json';

/** JSON Schema (draft 2020-12) generated from the zod document schema (single source). */
export function ofaJsonSchema(): Record<string, unknown> {
  const generated = z.toJSONSchema(ofaDocumentSchema, { target: 'draft-2020-12' });
  const { $schema, ...rest } = generated as Record<string, unknown>;
  return { $schema, $id: OFA_JSON_SCHEMA_ID, ...rest };
}

export function ofaJsonSchemaText(): string {
  return `${JSON.stringify(ofaJsonSchema(), null, 2)}\n`;
}
