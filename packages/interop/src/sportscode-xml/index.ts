// SPDX-License-Identifier: GPL-3.0-only
export {
  DEFAULT_SPORTSCODE_GROUPS,
  SPORTSCODE_LANGUAGES,
  buildSportscodeXml,
  type SportscodeExportOptions,
  type SportscodeGroups,
} from './build';
export type { SportscodeLanguage } from './vocabulary';
export {
  LEADS_TO_WINDOW_MS,
  SPORTSCODE_MAX_INSTANCES,
  SPORTSCODE_MAX_XML_CHARS,
  sportscodeXmlToOfaDocument,
  type SportscodeImportContext,
  type SportscodeImportError,
  type SportscodeImportReport,
  type SportscodeImportResult,
} from './import';
