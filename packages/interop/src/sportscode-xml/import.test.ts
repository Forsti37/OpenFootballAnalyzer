// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import allGroupsXml from '../../test/golden/sportscode/all-groups.xml?raw';
import anonymisedXml from '../../test/golden/sportscode/anonymised.xml?raw';
import basicXml from '../../test/golden/sportscode/basic.xml?raw';
import emptyXml from '../../test/golden/sportscode/empty.xml?raw';
import englishXml from '../../test/golden/sportscode/english.xml?raw';
import filteredXml from '../../test/golden/sportscode/filtered.xml?raw';
import specialXml from '../../test/golden/sportscode/special-chars.xml?raw';
import { parseOfaDocument, serializeOfaDocument } from '../ofa-json';
import {
  sportscodeXmlToOfaDocument,
  type SportscodeImportContext,
  type SportscodeImportResult,
} from './import';

function context(over: Partial<SportscodeImportContext> = {}): SportscodeImportContext {
  let n = 0;
  return {
    now: new Date('2026-12-20T08:00:00.000Z'),
    fileName: 'C:\\Spiele\\Derby.xml',
    newId: () => `id${String((n += 1))}`,
    appInfo: { name: 'OpenFootballAnalyzer', version: '1.2.3' },
    ...over,
  };
}

function ok(result: SportscodeImportResult) {
  if (!result.ok) throw new Error(`import failed: ${result.error} ${result.issues.join(',')}`);
  // Must be accepted by the IO-4 import path unchanged.
  const reparsed = parseOfaDocument(serializeOfaDocument(result.document));
  expect(reparsed.ok, reparsed.ok ? '' : JSON.stringify(reparsed.issues)).toBe(true);
  return result;
}

const wrap = (instances: string, rows = '') =>
  `<?xml version="1.0"?><file><ALL_INSTANCES>${instances}</ALL_INSTANCES>${rows}</file>`;

describe('sportscodeXmlToOfaDocument: own golden files', () => {
  it('restores everything from the all-groups export (de)', () => {
    const { document: doc, report } = ok(sportscodeXmlToOfaDocument(allGroupsXml, context()));
    expect(doc.project.name).toBe('Derby');
    expect(doc.template.name).toEqual({ de: 'Importiert 2026-12-20', en: 'Imported 2026-12-20' });
    expect(doc.template.categories.map((c) => c.name.de)).toEqual([
      'Flanke',
      'Torschuss',
      'Pressing',
    ]);
    expect(doc.template.categories[0]?.color).toBe('#FF0000');
    expect(doc.template.categories[1]?.color).toBe('#3D8BFD');
    const hotkeys = doc.template.categories.map((c) => c.hotkey);
    expect(new Set(hotkeys).size).toBe(hotkeys.length);

    expect(doc.tags).toHaveLength(3);
    expect(doc.tags.every((tag) => tag.authorId.length > 0)).toBe(true);
    const first = doc.tags[0];
    expect(first?.startMs).toBe(1230);
    expect(first?.endMs).toBe(4230);
    expect(first?.rating).toBe('bad');
    expect(first?.note).toBe('Flanke zu hoch');
    // Angriffsdrittel · linker Flügel → centre of that zone cell
    expect(first?.pitchPos).toEqual({ x: 0.833, y: 0.1 });
    expect(first?.playerIds).toHaveLength(2);
    expect(doc.match?.ownPlayers.map((p) => [p.number, p.lastName])).toEqual([
      [7, 'A'],
      [10, 'Müller-Lüdenscheidt'],
      [9, 'B'],
    ]);
    expect(doc.template.labelGroups.map((g) => g.name.de)).toContain('Fuß');
    expect(doc.tagLinks).toHaveLength(1);
    expect(doc.tagLinks[0]).toMatchObject({
      fromTagId: first?.id,
      toTagId: doc.tags[1]?.id,
      kind: 'leads_to',
    });
    expect(report).toMatchObject({ instances: 3, categories: 3, players: 3 });
  });

  it('reads the English export identically', () => {
    const { document: doc } = ok(sportscodeXmlToOfaDocument(englishXml, context()));
    expect(doc.tags.some((t) => t.rating !== null)).toBe(true);
    expect(doc.tags.some((t) => t.pitchPos !== null)).toBe(true);
    expect(doc.tags.some((t) => t.note !== '')).toBe(true);
  });

  it('imports the other goldens', () => {
    for (const xml of [basicXml, anonymisedXml, filteredXml, specialXml]) {
      const { document } = ok(sportscodeXmlToOfaDocument(xml, context()));
      expect(document.tags.length).toBeGreaterThan(0);
    }
    const anon = ok(sportscodeXmlToOfaDocument(anonymisedXml, context())).document;
    expect(anon.match?.ownPlayers.every((p) => p.lastName === '')).toBe(true);
  });

  it('keeps special characters', () => {
    const { document } = ok(sportscodeXmlToOfaDocument(specialXml, context()));
    const names = document.template.categories.map((c) => c.name.de).join('|');
    expect(names).toMatch(/[&<>"']|ß|ü/);
  });

  it('imports an export without instances (categories only, no match)', () => {
    const { document } = ok(sportscodeXmlToOfaDocument(emptyXml, context()));
    expect(document.tags).toEqual([]);
    expect(document.template.categories).toHaveLength(3);
    expect(document.match).toBeNull();
  });
});

describe('sportscodeXmlToOfaDocument: foreign files', () => {
  it('handles no ROWS, ungrouped labels, comma decimals and unknown elements', () => {
    const xml = wrap(`
      <instance><ID>1</ID><code>Corner</code><start>10,5</start><end>14,25</end>
        <label><text>kurz</text></label><extra>x</extra></instance>
      <instance><code>Corner</code><start>20</start>
        <label><group>Seite</group><text>links</text></label>
        <label><group>Seite</group><text>kurz</text></label></instance>
      <instance><code>Foul</code><start>abc</start></instance>
      <instance><code>Foul</code><start>30</start><end>5</end></instance>
      <instance><code>007</code><start>40</start><end>41</end></instance>`);
    const result = ok(sportscodeXmlToOfaDocument(xml, context()));
    const { document: doc, report } = result;
    expect(doc.template.categories.map((c) => c.name.de)).toEqual(['Corner', 'Foul', '007']);
    expect(doc.template.categories.every((c) => c.color === '#3D8BFD')).toBe(true);
    expect(doc.tags.map((t) => [t.startMs, t.endMs])).toEqual([
      [10500, 14250],
      [20000, 20000],
      [30000, 30000],
      [40000, 41000],
    ]);
    expect(doc.template.labelGroups.map((g) => g.name.de)).toEqual(['Labels', 'Seite']);
    expect(doc.tags[1]?.labelIds).toHaveLength(2);
    expect(report.instances).toBe(4);
    expect(report.warnings.some((w) => w.includes('invalid <start>'))).toBe(true);
    expect(report.warnings.some((w) => w.includes('before <start>'))).toBe(true);
  });

  it('keeps unrecognised own-group values as labels with a warning, leads-to out of window', () => {
    const xml = wrap(`
      <instance><code>A</code><start>0</start><end>1</end>
        <label><group>Bewertung</group><text>ok</text></label>
        <label><group>Zone</group><text>irgendwo</text></label>
        <label><group>Notiz</group><text>eins</text></label>
        <label><group>Note</group><text>zwei</text></label>
        <label><group>führt zu</group><text>B</text></label></instance>
      <instance><code>B</code><start>100</start><end>101</end></instance>`);
    const { document: doc, report } = ok(sportscodeXmlToOfaDocument(xml, context()));
    expect(doc.tags[0]?.note).toBe('eins\nzwei');
    expect(doc.tags[0]?.rating).toBeNull();
    expect(doc.tags[0]?.pitchPos).toBeNull();
    expect(doc.tagLinks).toEqual([]);
    expect(doc.tags[0]?.labelIds).toHaveLength(3);
    expect(report.warnings.length).toBeGreaterThanOrEqual(3);
  });

  it('decodes the predefined entities and numeric references only', () => {
    const xml = wrap(
      '<instance><code>A &amp; B &#233;</code><start>1</start><end>2</end></instance>',
    );
    const { document } = ok(sportscodeXmlToOfaDocument(xml, context()));
    expect(document.template.categories[0]?.name.de).toBe('A & B é');
  });

  it('is deterministic with a counter id source; categories beyond the letters get no hotkey', () => {
    const many = Array.from(
      { length: 40 },
      (_, i) => `<instance><code>Cat${String(i)}</code><start>${String(i)}</start></instance>`,
    ).join('');
    const a = ok(sportscodeXmlToOfaDocument(wrap(many), context()));
    const b = ok(sportscodeXmlToOfaDocument(wrap(many), context()));
    expect(a.document).toEqual(b.document);
    expect(a.report.categories).toBe(40);
    expect(a.document.tags).toHaveLength(40);
    const keys = a.document.template.categories.map((c) => c.hotkey);
    expect(keys.filter((k) => k !== null).length).toBeGreaterThan(0);
    expect(keys.filter((k) => k === null).length).toBeGreaterThan(0);
    expect(a.report.warnings.some((w) => w.includes('no hotkey'))).toBe(true);
  });
});

describe('sportscodeXmlToOfaDocument: hostile input', () => {
  const bomb =
    '<?xml version="1.0"?><!DOCTYPE file [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;">]>' +
    '<file><ALL_INSTANCES><instance><code>&b;</code><start>1</start></instance></ALL_INSTANCES></file>';

  it('rejects entity declarations', () => {
    expect(sportscodeXmlToOfaDocument(bomb, context())).toEqual({
      ok: false,
      error: 'invalid_xml',
      issues: ['DTD entities are not supported'],
    });
  });

  it('rejects external entities', () => {
    const xml =
      '<!DOCTYPE file [<!ENTITY x SYSTEM "file:///C:/Windows/win.ini">]><file><ALL_INSTANCES/></file>';
    const result = sportscodeXmlToOfaDocument(xml, context());
    expect(result.ok).toBe(false);
  });

  it('rejects oversized input', () => {
    const result = sportscodeXmlToOfaDocument('x'.repeat(50 * 1024 * 1024 + 1), context());
    expect(result).toMatchObject({ ok: false, error: 'too_large' });
  });

  it('rejects garbage, wrong roots and missing ALL_INSTANCES without throwing', () => {
    for (const input of ['', 'not xml at all', '<file><ALL_INSTANCES></file>', '\u0000\u0001']) {
      const r = sportscodeXmlToOfaDocument(input, context());
      expect(r.ok).toBe(false);
    }
    expect(sportscodeXmlToOfaDocument('<other><ALL_INSTANCES/></other>', context())).toMatchObject({
      ok: false,
      error: 'not_sportscode',
    });
    expect(sportscodeXmlToOfaDocument('<file><ROWS/></file>', context())).toMatchObject({
      ok: false,
      error: 'not_sportscode',
    });
    expect(sportscodeXmlToOfaDocument('<file><ALL_INSTANCES/></file>', context())).toMatchObject({
      ok: false,
      error: 'not_sportscode',
    });
  });

  it('survives hostile field values', () => {
    const xml = wrap(
      `<instance><code>${'x'.repeat(5000)}</code><start>1e999</start></instance>
       <instance><code>${'y'.repeat(5000)}</code><start>1</start><end>2</end>
         <label><group>${'g'.repeat(500)}</group><text>${'t'.repeat(500)}</text></label></instance>`,
    );
    const { document } = ok(sportscodeXmlToOfaDocument(xml, context()));
    expect(document.tags).toHaveLength(1);
    expect(document.template.categories[0]?.name.de).toHaveLength(80);
  });

  it('clips warnings so a long own-group label cannot exceed the IPC report cap', () => {
    const xml = wrap(
      `<instance><code>Flanke</code><start>1</start><end>2</end>
         <label><group>Rating</group><text>${'n'.repeat(2000)}</text></label></instance>`,
    );
    const result = ok(sportscodeXmlToOfaDocument(xml, context()));
    expect(result.report.warnings.length).toBeGreaterThan(0);
    expect(result.report.warnings.every((warning) => warning.length <= 500)).toBe(true);
  });
});
