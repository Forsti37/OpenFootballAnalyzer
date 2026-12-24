// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import checkedIn from '../../schema/ofa-v1.json';
import { ofaJsonSchema, ofaJsonSchemaText } from './json-schema';

describe('OFA JSON Schema', () => {
  it('has id, title and draft 2020-12 marker', () => {
    const schema = ofaJsonSchema();
    expect(schema.$id).toMatch(/ofa-v1\.json$/);
    expect(schema.$schema).toContain('2020-12');
    expect(typeof schema.title).toBe('string');
  });

  it('checked-in schema matches the generated one', () => {
    expect(
      JSON.parse(ofaJsonSchemaText()),
      'schema drift: run `pnpm --filter @ofa/interop schema:write`',
    ).toEqual(checkedIn);
  });
});
