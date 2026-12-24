// SPDX-License-Identifier: GPL-3.0-only
import { XMLParser } from 'fast-xml-parser';
import { describe, expect, it } from 'vitest';
import allGroupsXml from '../../test/golden/sportscode/all-groups.xml?raw';
import anonymisedXml from '../../test/golden/sportscode/anonymised.xml?raw';
import basicXml from '../../test/golden/sportscode/basic.xml?raw';
import emptyXml from '../../test/golden/sportscode/empty.xml?raw';
import englishXml from '../../test/golden/sportscode/english.xml?raw';
import filteredXml from '../../test/golden/sportscode/filtered.xml?raw';
import specialXml from '../../test/golden/sportscode/special-chars.xml?raw';
import sampleXml from '../../../../docs/samples/sportscode-sample.xml?raw';
import {
  DEFAULT_SPORTSCODE_GROUPS,
  buildSportscodeXml,
  sportscodeColor,
  sportscodeSeconds,
  xmlSafeText,
  type SportscodeExportOptions,
} from './build';
import {
  allGroupsLinks,
  allGroupsTags,
  baseDoc,
  basicTags,
  scenarios,
  specialDoc,
} from './test-scenarios';

const GOLDEN: Record<string, string> = {
  empty: emptyXml,
  basic: basicXml,
  'all-groups': allGroupsXml,
  anonymised: anonymisedXml,
  'special-chars': specialXml,
  filtered: filteredXml,
  english: englishXml,
};

const opts = (over: Partial<SportscodeExportOptions> = {}): SportscodeExportOptions => ({
  language: 'de',
  groups: { ...DEFAULT_SPORTSCODE_GROUPS },
  anonymise: false,
  ...over,
});

// Byte-exact; regenerate with `pnpm --filter @ofa/interop golden:write`.
describe('buildSportscodeXml golden files', () => {
  for (const scenario of scenarios) {
    it(scenario.name, () => {
      const xml = buildSportscodeXml(scenario.doc, scenario.options);
      expect(xml).not.toContain('\r');
      expect(xml.endsWith('\n')).toBe(true);
      expect(xml.endsWith('\n\n')).toBe(false);
      expect(xml).toBe(GOLDEN[scenario.name]);
    });
  }

  it('keeps docs/samples/sportscode-sample.xml in sync with the all-groups scenario', () => {
    expect(sampleXml).toBe(GOLDEN['all-groups']);
  });
});

describe('buildSportscodeXml behaviour', () => {
  const parser = new XMLParser({ parseTagValue: false });

  it('is well-formed and round-trips instance count and times', () => {
    const xml = buildSportscodeXml(baseDoc(basicTags), opts());
    const parsed = parser.parse(xml) as {
      file: { ALL_INSTANCES: { instance: { ID: string; start: string; end: string }[] } };
    };
    const instances = parsed.file.ALL_INSTANCES.instance;
    expect(instances).toHaveLength(3);
    expect(instances.map((i) => i.ID)).toEqual(['1', '2', '3']);
    expect(instances.map((i) => i.start)).toEqual(['1.23', '5.00', '61.00']);
    expect(instances.map((i) => i.end)).toEqual(['4.23', '5.00', '75.50']);
  });

  it('escapes special characters and parses back losslessly', () => {
    const xml = buildSportscodeXml(specialDoc, opts());
    const parsed = parser.parse(xml) as {
      file: {
        ALL_INSTANCES: { instance: { code: string; label: { group: string; text: string }[] }[] };
      };
    };
    const first = parsed.file.ALL_INSTANCES.instance[0];
    if (!first) throw new Error('no instance');
    expect(first.code).toBe('Flanke <A&B>');
    const note = [first.label].flat().find((l) => l.group === 'Notiz');
    expect(note?.text).toBe('Zeile <1> & "zwei" \'drei\'\nÑandú 日本 😀');
  });

  it('formats times with two decimals', () => {
    expect(sportscodeSeconds(1234)).toBe('1.23');
    expect(sportscodeSeconds(0)).toBe('0.00');
    expect(sportscodeSeconds(3_600_000)).toBe('3600.00');
  });

  it('shifts start/end by timeOffsetMs and clamps at zero', () => {
    const xml = buildSportscodeXml(baseDoc(basicTags), opts({ timeOffsetMs: 4000 }));
    const parsed = parser.parse(xml) as {
      file: { ALL_INSTANCES: { instance: { start: string; end: string }[] } };
    };
    const instances = parsed.file.ALL_INSTANCES.instance;
    expect(instances.map((i) => i.start)).toEqual(['0.00', '1.00', '57.00']);
    expect(instances.map((i) => i.end)).toEqual(['0.23', '1.00', '71.50']);
  });

  it('scales 8-bit colours to the 0-65535 range', () => {
    expect(sportscodeColor('#FF0000')).toEqual({ R: 65535, G: 0, B: 0 });
    expect(sportscodeColor('#00ff80')).toEqual({ R: 0, G: 65535, B: 128 * 257 });
  });

  it('ignores unknown tag ids, keeps scope order by start time', () => {
    const xml = buildSportscodeXml(baseDoc(basicTags), opts({ tagIds: ['03', 'nope'] }));
    expect(xml.match(/<instance>/g)).toHaveLength(1);
    expect(xml).toContain('<code>Pressing</code>');
  });

  it('never leaks player names when anonymised', () => {
    const doc = baseDoc(allGroupsTags, { tagLinks: allGroupsLinks });
    const xml = buildSportscodeXml(doc, opts({ anonymise: true }));
    expect(xml).not.toContain('Müller');
    expect(xml).toContain('<text>#10</text>');
  });

  it('uses the category id as code for unknown categories', () => {
    expect(buildSportscodeXml(specialDoc, opts())).toContain('<code>unbekannt</code>');
  });

  it('removes characters XML 1.0 forbids from every text value', () => {
    expect(xmlSafeText('a\u0000b\u000Bc\u001Fd\r\ne\uFFFE\uD800')).toBe('abcd\ne');
    const [tag] = basicTags;
    if (!tag) throw new Error('scenario tag missing');
    const doc = baseDoc([{ ...tag, note: 'Pass\u0000 in die\u000B Tiefe\u001F' }]);
    const xml = buildSportscodeXml(doc, opts());
    const controls: number[] = [];
    for (let i = 0; i < xml.length; i++) {
      const code = xml.charCodeAt(i);
      if (code < 0x20 && code !== 0x9 && code !== 0xa) controls.push(code);
    }
    expect(controls).toEqual([]);
    expect(xml).toContain('Pass in die Tiefe');
    expect(() => {
      new XMLParser().parse(xml);
    }).not.toThrow();
  });
});
