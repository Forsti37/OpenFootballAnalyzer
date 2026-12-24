// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import {
  appSettingsPatchSchema,
  channels,
  interopImportSportscodeResultSchema,
  keymapImportResultSchema,
  keymapOverridesSchema,
  projectResultSchema,
} from './channels';
import { interopExportTagsCsvSchema } from './interop';
import { matchCreateSchema, teamCreateSchema } from './library';
import { tagCreateSchema } from './tags';

describe('channels', () => {
  it('have unique names', () => {
    const names = Object.values(channels).map((channel) => channel.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('accept only known settings keys and languages', () => {
    expect(appSettingsPatchSchema.safeParse({ language: 'de' }).success).toBe(true);
    expect(appSettingsPatchSchema.safeParse({ language: null }).success).toBe(true);
    expect(appSettingsPatchSchema.safeParse({ language: 'fr' }).success).toBe(false);
    expect(appSettingsPatchSchema.safeParse({ theme: 'light' }).success).toBe(false);
    expect(
      appSettingsPatchSchema.safeParse({
        layout: { focusMode: true, main: { library: 20, video: 55, side: 25 } },
      }).success,
    ).toBe(true);
    expect(appSettingsPatchSchema.safeParse({ layout: { unknown: true } }).success).toBe(false);
  });

  it('never lets the renderer set filesystem paths directly', () => {
    expect(appSettingsPatchSchema.safeParse({ projectsFolder: 'C:\\Windows' }).success).toBe(false);
  });

  it('accepts remembered tag CSV export choices and rejects unknown keys', () => {
    expect(
      appSettingsPatchSchema.safeParse({
        tagsCsvExport: { language: 'de', scope: 'all' },
      }).success,
    ).toBe(true);
    expect(
      appSettingsPatchSchema.safeParse({
        tagsCsvExport: { language: 'de', scope: 'all', path: 'C:\\x.csv' },
      }).success,
    ).toBe(false);
  });

  it('validates Sportscode import results and tag CSV export options', () => {
    expect(
      interopImportSportscodeResultSchema.safeParse({
        ok: false,
        error: 'not_sportscode',
        issues: ['missing <ALL_INSTANCES>'],
      }).success,
    ).toBe(true);
    expect(
      interopImportSportscodeResultSchema.safeParse({
        ok: false,
        error: 'not_sportscode',
        issues: ['x'.repeat(501)],
      }).success,
    ).toBe(false);
    expect(interopExportTagsCsvSchema.safeParse({ options: { language: 'en' } }).success).toBe(
      true,
    );
    expect(
      interopExportTagsCsvSchema.safeParse({
        options: { language: 'en', path: 'C:\\tags.csv' },
      }).success,
    ).toBe(false);
  });

  it('project results are either a project or a known error', () => {
    expect(projectResultSchema.safeParse({ ok: false, error: 'exists' }).success).toBe(true);
    expect(projectResultSchema.safeParse({ ok: false, error: 'boom' }).success).toBe(false);
    expect(projectResultSchema.safeParse({ ok: true }).success).toBe(false);
  });

  it('accepts keymap overrides and import results', () => {
    expect(keymapOverridesSchema.safeParse({ 'player.playPause': ['P'] }).success).toBe(true);
    expect(keymapOverridesSchema.safeParse({ 'player.playPause': 'P' }).success).toBe(false);
    expect(
      keymapImportResultSchema.safeParse({
        ok: true,
        overrides: {},
        dropped: 0,
      }).success,
    ).toBe(true);
    expect(keymapImportResultSchema.safeParse({ ok: false, reason: 'invalid-json' }).success).toBe(
      true,
    );
  });

  it('accepts tag creates with optional id for kill-test fixtures', () => {
    expect(
      tagCreateSchema.safeParse({
        id: 'kill-tag-a',
        categoryId: 'regain',
        startMs: 0,
        endMs: 1000,
      }).success,
    ).toBe(true);
    expect(tagCreateSchema.safeParse({ categoryId: 'x', startMs: 1, endMs: 0 }).success).toBe(true);
    expect(tagCreateSchema.safeParse({ startMs: 0, endMs: 1 }).success).toBe(false);
  });

  it('rejects invalid team colours and overlong short names', () => {
    expect(
      teamCreateSchema.safeParse({
        name: 'U14',
        shortName: 'U14',
        color: '#3D8BFD',
        kind: 'own',
      }).success,
    ).toBe(true);
    expect(
      teamCreateSchema.safeParse({
        name: 'U14',
        shortName: 'U14XX',
        color: '#3D8BFD',
        kind: 'own',
      }).success,
    ).toBe(false);
    expect(
      teamCreateSchema.safeParse({
        name: 'U14',
        shortName: 'U14',
        color: 'blue',
        kind: 'own',
      }).success,
    ).toBe(false);
  });

  it('accepts a match create payload with defaults for empty fields', () => {
    expect(
      matchCreateSchema.safeParse({
        seasonId: '01JF',
        date: '2026-09-12',
        ownIsHome: true,
        opponentTeamId: '01JG',
      }).success,
    ).toBe(true);
    expect(
      matchCreateSchema.safeParse({
        seasonId: '01JF',
        date: '12.09.2026',
        ownIsHome: true,
        opponentTeamId: '01JG',
      }).success,
    ).toBe(false);
  });
});

describe('drive channels', () => {
  it('registers the SRC-3 channel names', () => {
    expect(channels.driveStatus.name).toBe('drive:status');
    expect(channels.drivePick.name).toBe('drive:pick');
    expect(channels.driveCancelPick.name).toBe('drive:cancel-pick');
    expect(channels.driveSignOut.name).toBe('drive:sign-out');
    expect(channels.driveSetClient.name).toBe('drive:set-client');
    expect(channels.sourceDownload.name).toBe('source:download');
  });

  it('accepts only a Google client id with a secret, or null', () => {
    const schema = channels.driveSetClient.request;
    const ok = { clientId: '123-abc.apps.googleusercontent.com', clientSecret: 's' };
    expect(schema.safeParse(ok).success).toBe(true);
    expect(schema.safeParse(null).success).toBe(true);
    expect(schema.safeParse({ ...ok, clientId: 'evil.example.com' }).success).toBe(false);
    expect(schema.safeParse({ ...ok, clientSecret: '' }).success).toBe(false);
    expect(schema.safeParse({ ...ok, extra: 1 }).success).toBe(false);
  });

  it('pick results are sources + failures or a known error', () => {
    const schema = channels.drivePick.response;
    expect(
      schema.safeParse({ ok: true, sources: [], failed: [{ name: 'a.mp4', error: 'offline' }] })
        .success,
    ).toBe(true);
    expect(schema.safeParse({ ok: false, error: 'cancelled' }).success).toBe(true);
    expect(schema.safeParse({ ok: false, error: 'nope' }).success).toBe(false);
    expect(
      schema.safeParse({
        ok: true,
        sources: [],
        failed: [{ name: 'x'.repeat(201), error: 'failed' }],
      }).success,
    ).toBe(false);
  });

  it('source:download takes a source id and answers with a job or a known error', () => {
    expect(channels.sourceDownload.request.safeParse({ sourceId: '01J' }).success).toBe(true);
    expect(
      channels.sourceDownload.request.safeParse({ sourceId: '01J', path: 'C:\\x' }).success,
    ).toBe(false);
    expect(channels.sourceDownload.response.safeParse({ ok: true, jobId: 'j' }).success).toBe(true);
    expect(
      channels.sourceDownload.response.safeParse({ ok: false, error: 'already_local' }).success,
    ).toBe(true);
    expect(channels.sourceDownload.response.safeParse({ ok: false, error: 'x' }).success).toBe(
      false,
    );
  });
});
