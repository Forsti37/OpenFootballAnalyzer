// SPDX-License-Identifier: GPL-3.0-only
// Helpers: library id → project snapshot (PRJ-6/7 HistoryService) and back to TagTemplate.
import { validateTemplate, type TagTemplate } from '@ofa/core';
import type { ActiveTemplateResult, TemplateDocument, TemplateError } from '@ofa/ipc';

export async function readActiveTemplate(): Promise<TagTemplate | null> {
  const snapshot = await window.ofa.template.getActive();
  if (!snapshot) return null;
  const parsed = validateTemplate(snapshot.document);
  return parsed.ok ? parsed.template : null;
}

export async function activateLibraryTemplate(
  id: string,
  options?: { history?: boolean },
): Promise<{ ok: true; template: TagTemplate } | { ok: false; error: TemplateError }> {
  const template = await window.ofa.template.get(id);
  if (!template) return { ok: false, error: 'not_found' };
  const document = JSON.parse(JSON.stringify(template)) as TemplateDocument;
  const result: ActiveTemplateResult = await window.ofa.template.setActive({
    templateId: template.id,
    document,
    ...(options?.history === false ? { history: false } : {}),
  });
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true, template };
}
