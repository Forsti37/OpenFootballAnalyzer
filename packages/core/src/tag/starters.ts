// SPDX-License-Identifier: GPL-3.0-only
// Shipped starter templates (stable slug ids). Seeded into the app DB on first use.
import spielanalyse from './starters/spielanalyse.json' with { type: 'json' };
import standards from './starters/standards.json' with { type: 'json' };
import torwart from './starters/torwart.json' with { type: 'json' };
import { validateTemplate } from './validate';
import type { TagTemplate } from './schema';

const STARTER_SOURCES = [spielanalyse, standards, torwart] as const;

function loadStarter(source: unknown): TagTemplate {
  const result = validateTemplate(source);
  if (!result.ok || result.template === null) {
    const detail = result.issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ');
    throw new Error(`Invalid starter template: ${detail}`);
  }
  return result.template;
}

/** The three SPEC starter templates, validated at module load. */
export const STARTER_TEMPLATES: readonly TagTemplate[] = STARTER_SOURCES.map(loadStarter);

export const STARTER_TEMPLATE_IDS: ReadonlySet<string> = new Set(
  STARTER_TEMPLATES.map((template) => template.id),
);

export function isStarterTemplateId(id: string): boolean {
  return STARTER_TEMPLATE_IDS.has(id);
}

export function getStarterTemplate(id: string): TagTemplate | undefined {
  return STARTER_TEMPLATES.find((template) => template.id === id);
}
