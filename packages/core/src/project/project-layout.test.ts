// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { projectFolderName, sanitizeProjectName } from './project-layout';

describe('sanitizeProjectName', () => {
  it('keeps readable names with umlauts, dashes and dates', () => {
    expect(sanitizeProjectName('U14 – SV Österbach 12-04')).toBe('U14 – SV Österbach 12-04');
  });

  it('replaces characters Windows forbids and collapses whitespace', () => {
    expect(sanitizeProjectName('KM: Heim/Auswärts *Derby*?')).toBe('KM Heim Auswärts Derby');
  });

  it('drops a typed .ofa extension and trailing dots/spaces', () => {
    expect(sanitizeProjectName('Testspiel.ofa')).toBe('Testspiel');
    expect(sanitizeProjectName('Spiel 12.04. ')).toBe('Spiel 12.04');
  });

  it('protects reserved device names', () => {
    expect(sanitizeProjectName('con')).toBe('_con');
    expect(sanitizeProjectName('LPT1')).toBe('_LPT1');
  });

  it('returns null when nothing usable remains', () => {
    expect(sanitizeProjectName('  ')).toBeNull();
    expect(sanitizeProjectName('???')).toBeNull();
    expect(sanitizeProjectName('...')).toBeNull();
  });

  it('limits the length', () => {
    expect(sanitizeProjectName('x'.repeat(200))?.length).toBe(80);
  });

  it('builds the folder name', () => {
    expect(projectFolderName('Testspiel')).toBe('Testspiel.ofa');
  });
});
