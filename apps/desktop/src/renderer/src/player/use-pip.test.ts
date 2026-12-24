// SPDX-License-Identifier: GPL-3.0-only
import type { VideoSourceDto } from '@ofa/ipc';
import { describe, expect, it } from 'vitest';
import { choosePip } from './use-pip';

const source = (id: string, kind?: 'youtube' | 'live' | 'drive', streaming = false) =>
  ({ id, streaming, origin: kind ? { kind } : null }) as unknown as VideoSourceDto;

const [a, b, c] = [source('a'), source('b'), source('c')];

describe('choosePip', () => {
  it('shows the angle that was big before, else the first other one', () => {
    expect(choosePip([a, b, c], a, 'c').source?.id).toBe('c');
    expect(choosePip([a, b, c], a, null).source?.id).toBe('b');
    expect(choosePip([a, b, c], a, 'deleted').source?.id).toBe('b');
    expect(choosePip([a, b, c], b, null).source?.id).toBe('a');
  });

  it('needs a second angle', () => {
    expect(choosePip([a], a, null)).toEqual({ source: null, blocked: null });
    expect(choosePip([], null, null)).toEqual({ source: null, blocked: null });
  });

  it('skips YouTube streams and running recordings and says why nothing is left', () => {
    const youtube = source('y', 'youtube', true);
    const live = source('l', 'live', true);
    expect(choosePip([a, youtube, c], a, 'y').source?.id).toBe('c');
    expect(choosePip([a, youtube], a, null)).toEqual({ source: null, blocked: 'downloadFirst' });
    expect(choosePip([a, live], a, null)).toEqual({ source: null, blocked: 'afterRecording' });
    expect(choosePip([a, live], live, 'a')).toEqual({ source: null, blocked: 'afterRecording' });
  });

  it('takes finished recordings, downloads and Drive streams', () => {
    for (const other of [source('l', 'live'), source('y', 'youtube'), source('d', 'drive', true)]) {
      expect(choosePip([a, other], a, null)).toEqual({ source: other, blocked: null });
    }
  });
});
