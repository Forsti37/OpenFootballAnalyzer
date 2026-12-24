// SPDX-License-Identifier: GPL-3.0-only
export {
  buildOfaDocument,
  serializeOfaDocument,
  type OfaBuildInput,
  type OfaTagInput,
} from './build';
export { OFA_JSON_SCHEMA_ID, ofaJsonSchema, ofaJsonSchemaText } from './json-schema';
export { MIGRATIONS, migrateOfaDocument, type OfaMigration } from './migrate';
export {
  OFA_MAX_TEXT_CHARS,
  parseOfaDocument,
  type OfaParseError,
  type OfaParseResult,
  type OfaWarning,
} from './parse';
export {
  OFA_FORMAT,
  OFA_MAX_LINKS,
  OFA_MAX_TAGS,
  OFA_SCHEMA_VERSION,
  ofaDocumentSchema,
  ofaMatchSchema,
  ofaSourceSchema,
  ofaTagLinkSchema,
  ofaTagSchema,
  type OfaDocument,
  type OfaMatch,
  type OfaPlayer,
  type OfaSource,
  type OfaTag,
  type OfaTagLink,
  type OfaTeam,
} from './schema';
