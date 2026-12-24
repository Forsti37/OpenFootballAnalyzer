// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { buildOfaDocument, serializeOfaDocument, type OfaBuildInput } from './build';
import { migrateOfaDocument } from './migrate';
import { OFA_MAX_TEXT_CHARS, parseOfaDocument } from './parse';
import type { OfaDocument } from './schema';
import fixtureJson from '../../test/fixtures/ofa-v1-minimal.json';

const fixture = fixtureJson as unknown as OfaDocument;
const fixtureText = JSON.stringify(fixture);

function tagAt(d: OfaDocument, i: number) {
  const tag = d.tags[i];
  if (!tag) throw new Error('fixture tag missing');
  return tag;
}
function linkAt(d: OfaDocument) {
  const link = d.tagLinks[0];
  if (!link) throw new Error('fixture link missing');
  return link;
}

function parseOk(text: string) {
  const result = parseOfaDocument(text);
  if (!result.ok) throw new Error(`expected ok, got ${result.error}: ${result.issues.join('; ')}`);
  return result;
}

function mutate(fn: (doc: OfaDocument) => void): string {
  const copy = JSON.parse(fixtureText) as OfaDocument;
  fn(copy);
  return JSON.stringify(copy);
}

function input(): OfaBuildInput {
  return {
    projectName: fixture.project.name,
    app: fixture.app,
    now: new Date(fixture.exportedAt),
    match: fixture.match,
    template: fixture.template,
    tags: fixture.tags.map((t, i) => ({ ...t, open: i === 1 })),
    tagLinks: fixture.tagLinks,
    sources: fixture.sources,
  };
}

describe('ofa-json', () => {
  it('parses the hand-written v1 fixture', () => {
    const result = parseOk(fixtureText);
    expect(result.warnings).toEqual([]);
    expect(result.document.tags).toHaveLength(2);
  });

  it('reads sources written with and without the angle fields', () => {
    const source = {
      id: 's1',
      label: 'Haupt',
      fileName: 'match.mp4',
      durationMs: 1000,
      fps: { num: 25, den: 1 },
      width: 1280,
      height: 720,
      videoCodec: 'h264',
      audioCodec: null,
    };
    const angle = { ...source, id: 's2', offsetMs: -1500, isPrimary: false, synced: false };
    const result = parseOk(
      mutate((d) => {
        d.sources = [source, angle];
      }),
    );
    expect(result.document.sources).toEqual([source, angle]);
  });

  const goal = {
    id: 'm2',
    type: 'goal' as const,
    tMs: 65_000,
    team: 'home' as const,
    playerIds: ['p1'],
    createdAt: 1,
    updatedAt: 1,
  };
  const kickoff = { ...goal, id: 'm1', type: 'kickoff_1h' as const, team: null, playerIds: [] };

  it('round-trips milestones; older files have none', () => {
    expect(parseOk(fixtureText).document.milestones).toBeUndefined();
    const extra = {
      milestones: [kickoff, goal],
      periodMinutes: 35,
      recordingGaps: [{ atMs: 1000, lostMs: 2000 }],
    };
    const doc = buildOfaDocument({ ...input(), ...extra });
    expect(parseOk(serializeOfaDocument(doc)).document).toMatchObject(extra);
  });

  it.each([
    ['duplicate ids', [kickoff, { ...goal, id: 'm1' }]],
    ['a period mark twice', [kickoff, { ...kickoff, id: 'm3' }]],
    ['a goal without a team', [{ ...goal, team: null }]],
    ['a kick-off with a team', [{ ...kickoff, team: 'home' as const }]],
    ['too many players', [{ ...goal, playerIds: ['p1', 'p2'] }]],
  ])('rejects milestones with %s', (_name, milestones) => {
    const result = parseOfaDocument(
      mutate((d) => {
        d.milestones = milestones;
      }),
    );
    expect(result).toMatchObject({ ok: false, error: 'invalid' });
  });

  it('round-trips build → serialize → parse', () => {
    const doc = buildOfaDocument(input());
    const text = serializeOfaDocument(doc);
    expect(text.endsWith('}\n')).toBe(true);
    expect(text).toContain('\n  "format"');
    expect(parseOk(text).document).toEqual(doc);
    expect(serializeOfaDocument(parseOk(text).document)).toBe(text);
  });

  it('round-trips a project without a match (match: null)', () => {
    const doc = buildOfaDocument({ ...input(), match: null });
    const text = serializeOfaDocument(doc);
    expect(parseOk(text).document.match).toBeNull();
    expect(parseOk(text).document).toEqual(doc);
  });

  it('exports open tags closed (drops the open flag)', () => {
    const doc = buildOfaDocument(input());
    expect(doc.tags.every((t) => !('open' in t))).toBe(true);
    expect(serializeOfaDocument(doc)).not.toContain('"open"');
  });

  it('keeps key order stable regardless of input key order', () => {
    const a = buildOfaDocument(input());
    const reordered = {
      ...a,
      tags: a.tags.map((t) => Object.fromEntries(Object.entries(t).reverse())),
    };
    expect(serializeOfaDocument(reordered as OfaDocument)).toBe(serializeOfaDocument(a));
  });

  it('rejects non-OFA json', () => {
    expect(parseOfaDocument('{"hello":1}')).toMatchObject({ ok: false, error: 'not_ofa' });
    expect(parseOfaDocument('[]')).toMatchObject({ ok: false, error: 'not_ofa' });
    expect(parseOfaDocument('null')).toMatchObject({ ok: false, error: 'not_ofa' });
  });

  it('rejects a template that breaks template rules (duplicate category / hotkey)', () => {
    const [first] = fixture.template.categories;
    if (!first) throw new Error('fixture category missing');
    const broken = {
      ...fixture,
      template: { ...fixture.template, categories: [first, { ...first }] },
    };
    const result = parseOfaDocument(JSON.stringify(broken));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('invalid');
      expect(result.issues.some((i) => i.startsWith('template.'))).toBe(true);
    }
  });

  it('rejects invalid json', () => {
    expect(parseOfaDocument('{nope')).toMatchObject({ ok: false, error: 'invalid_json' });
  });

  it('rejects newer versions', () => {
    const text = JSON.stringify({ ...fixture, schemaVersion: 2 });
    expect(parseOfaDocument(text)).toMatchObject({ ok: false, error: 'newer_version' });
  });

  it('rejects oversized input', () => {
    expect(parseOfaDocument('x'.repeat(OFA_MAX_TEXT_CHARS + 1))).toMatchObject({
      ok: false,
      error: 'too_large',
    });
  });

  it('rejects wrong types as invalid', () => {
    const text = mutate((d) => {
      (d.tags[0] as unknown as { startMs: unknown }).startMs = 'soon';
    });
    expect(parseOfaDocument(text)).toMatchObject({ ok: false, error: 'invalid' });
  });

  it('rejects dangling links', () => {
    const text = mutate((d) => {
      linkAt(d).toTagId = 'missing';
    });
    const result = parseOfaDocument(text);
    expect(result).toMatchObject({ ok: false, error: 'invalid' });
    if (!result.ok) expect(result.issues.join()).toContain('unknown toTagId');
  });

  it('rejects duplicate ids', () => {
    const dupTag = mutate((d) => {
      tagAt(d, 1).id = tagAt(d, 0).id;
    });
    expect(parseOfaDocument(dupTag)).toMatchObject({ ok: false, error: 'invalid' });
    const dupLink = mutate((d) => {
      d.tagLinks.push({ ...linkAt(d) });
    });
    expect(parseOfaDocument(dupLink)).toMatchObject({ ok: false, error: 'invalid' });
  });

  it('rejects endMs < startMs', () => {
    const text = mutate((d) => {
      tagAt(d, 0).endMs = 10;
    });
    expect(parseOfaDocument(text)).toMatchObject({ ok: false, error: 'invalid' });
  });

  it('warns (and keeps) unknown categories and labels', () => {
    const text = mutate((d) => {
      tagAt(d, 0).categoryId = 'gone';
      tagAt(d, 1).labelIds = ['ghost'];
    });
    const result = parseOk(text);
    expect(result.warnings).toEqual([
      { code: 'unknown_category', tagId: '01TAGA', ref: 'gone' },
      { code: 'unknown_label', tagId: '01TAGB', ref: 'ghost' },
    ]);
    expect(result.document.tags).toHaveLength(2);
  });

  it('ignores unknown extra keys (forward tolerance)', () => {
    const text = JSON.stringify({ ...fixture, future: { a: 1 } });
    expect('future' in parseOk(text).document).toBe(false);
  });

  it('migrates older versions through the injected chain', () => {
    const legacy = { ...fixture, schemaVersion: 0 } as Record<string, unknown>;
    delete legacy.project;
    legacy.name = 'Altes Projekt';
    const migrations = {
      0: (doc: unknown) => {
        const { name, ...rest } = doc as Record<string, unknown>;
        return { ...rest, project: { name } };
      },
    };
    const result = parseOfaDocument(JSON.stringify(legacy), migrations);
    expect(result).toMatchObject({ ok: true });
    if (result.ok) {
      expect(result.document.project.name).toBe('Altes Projekt');
      expect(result.document.schemaVersion).toBe(1);
    }
    expect(parseOfaDocument(JSON.stringify(legacy), {})).toMatchObject({
      ok: false,
      error: 'invalid',
    });
    expect(migrateOfaDocument({ a: 1 }, 1, {})).toEqual({ a: 1 });
  });
});
