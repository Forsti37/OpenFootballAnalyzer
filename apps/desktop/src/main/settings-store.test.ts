// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { createMemorySettingsStore, mergeSettings } from './settings-store';

describe('mergeSettings', () => {
  it('overwrites only the keys present in the patch', () => {
    expect(
      mergeSettings(
        {
          language: 'de',
          projectsFolder: null,
          layout: null,
          quickAssignMs: 2500,
          sportscodeExport: null,
          tagsCsvExport: null,
          crashReports: false,
          autoUpdate: true,
        },
        { language: 'en', projectsFolder: null },
      ),
    ).toEqual({
      language: 'en',
      projectsFolder: null,
      layout: null,
      quickAssignMs: 2500,
      sportscodeExport: null,
      tagsCsvExport: null,
      crashReports: false,
      autoUpdate: true,
    });
    expect(
      mergeSettings(
        {
          language: 'de',
          projectsFolder: null,
          layout: null,
          quickAssignMs: 2500,
          sportscodeExport: null,
          tagsCsvExport: null,
          crashReports: false,
          autoUpdate: true,
        },
        {},
      ),
    ).toEqual({
      language: 'de',
      projectsFolder: null,
      layout: null,
      quickAssignMs: 2500,
      sportscodeExport: null,
      tagsCsvExport: null,
      crashReports: false,
      autoUpdate: true,
    });
  });

  it('treats undefined as "keep" and null as "follow the OS"', () => {
    expect(
      mergeSettings(
        {
          language: 'de',
          projectsFolder: null,
          layout: null,
          quickAssignMs: 2500,
          sportscodeExport: null,
          tagsCsvExport: null,
          crashReports: false,
          autoUpdate: true,
        },
        { language: undefined, projectsFolder: null },
      ),
    ).toEqual({
      language: 'de',
      projectsFolder: null,
      layout: null,
      quickAssignMs: 2500,
      sportscodeExport: null,
      tagsCsvExport: null,
      crashReports: false,
      autoUpdate: true,
    });
    expect(
      mergeSettings(
        {
          language: 'de',
          projectsFolder: null,
          layout: null,
          quickAssignMs: 2500,
          sportscodeExport: null,
          tagsCsvExport: null,
          crashReports: false,
          autoUpdate: true,
        },
        { language: null, projectsFolder: null },
      ),
    ).toEqual({
      language: null,
      projectsFolder: null,
      layout: null,
      quickAssignMs: 2500,
      sportscodeExport: null,
      tagsCsvExport: null,
      crashReports: false,
      autoUpdate: true,
    });
  });
});

describe('memory settings store', () => {
  it('returns copies so callers cannot mutate the stored state', () => {
    const store = createMemorySettingsStore();
    const snapshot = store.get();
    snapshot.language = 'en';
    expect(store.get().language).toBeNull();
  });
});
