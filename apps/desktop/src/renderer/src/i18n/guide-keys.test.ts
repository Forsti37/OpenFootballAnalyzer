// SPDX-License-Identifier: GPL-3.0-only
// docs/guide/*/keys.md is made from the keymap registry. After a change:
// `pnpm vitest run guide-keys -u`
import { formatBindingLabel, KEYMAP_ACTIONS, type KeymapScope } from '@ofa/core';
import { describe, expect, it } from 'vitest';
import de from './locales/de/common.json';
import en from './locales/en/common.json';

const TEXT = {
  de: {
    title: 'Tasten',
    intro:
      'Alle Tasten lassen sich ändern: **Einstellungen → Tastatur**. Dort kannst du deine Belegung auch\nexportieren und auf einem anderen PC importieren. Die Buchstaben der Tag-Buttons gehören zum Template\nund stehen auf den Buttons.',
    head: '| Aktion | Taste |',
    align: 'Diese Tasten gelten nur in der Ansicht „Abgleichen“.',
    back: '[Zurück zur Übersicht](README.md)',
  },
  en: {
    title: 'Keys',
    intro:
      'Every key can be changed: **Settings → Keyboard**. You can also export your keys there and import\nthem on another PC. The letters of the tag buttons belong to the template and are shown on the\nbuttons.',
    head: '| Action | Key |',
    align: 'These keys only work in the "Align" view.',
    back: '[Back to the overview](README.md)',
  },
} as const;
const SCOPES: readonly KeymapScope[] = ['global', 'player', 'tagging', 'align'];
/** In the registry, but the feature does not exist yet. */
const NOT_BUILT = new Set<string>(['view.presentationMode']);

function keysPage(language: 'de' | 'en'): string {
  const { keymap } = { de, en }[language];
  const text = TEXT[language];
  const label = (id: string): string => {
    const [group = '', name = ''] = id.split('.');
    return (keymap.actions as Record<string, Record<string, string>>)[group]?.[name] ?? id;
  };
  const code = (binding: string): string => `\`${formatBindingLabel(binding, keymap.binding)}\``;
  const sections = SCOPES.map((scope) => {
    const rows = KEYMAP_ACTIONS.filter((a) => a.scope === scope && !NOT_BUILT.has(a.id)).map(
      (a) => `| ${label(a.id)} | ${a.defaults.map(code).join(', ')} |`,
    );
    const note = scope === 'align' ? `${text.align}\n\n` : '';
    return `## ${keymap.scopes[scope]}\n\n${note}${text.head}\n| --- | --- |\n${rows.join('\n')}\n`;
  });
  return `# ${text.title}\n\n${text.intro}\n\n${sections.join('\n')}\n${text.back}\n`;
}

describe('keys in the guide', () => {
  it.each(['de', 'en'] as const)('match the registry (%s)', async (language) => {
    const file = `../../../../../../docs/guide/${language}/keys.md`;
    await expect(keysPage(language)).toMatchFileSnapshot(file);
  });
});
