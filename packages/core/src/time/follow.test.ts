// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { followAction } from './follow';

const FRAME_25 = 40;
const FRAME_50 = 20;

describe('followAction', () => {
  it('leaves errors up to half a frame alone', () => {
    expect(followAction([20, 20, 20], FRAME_25, 1)).toEqual({ type: 'none' });
    expect(followAction([-20], FRAME_25, 1)).toEqual({ type: 'none' });
    expect(followAction([12], FRAME_50, 1)).toEqual({ type: 'none' });
    expect(followAction([13], FRAME_50, 1).type).toBe('pulse');
    expect(followAction([], FRAME_25, 1)).toEqual({ type: 'none' });
  });

  it('decides by the median, not by single late frames', () => {
    expect(followAction([0, 400, 5, 0, 60], FRAME_25, 1)).toEqual({ type: 'none' });
  });

  it.each([
    [60, 1],
    [-60, 1],
    [100, 0.5],
    [100, 2],
  ])('a pulse for %i ms at %d× closes exactly that error', (error, rate) => {
    const action = followAction([error], FRAME_25, rate);
    if (action.type !== 'pulse') throw new Error('expected a pulse');
    expect(action.durationMs * rate * (action.factor - 1)).toBeCloseTo(error);
  });

  it('does not chase single frames while shuttling fast', () => {
    expect(followAction([400], FRAME_25, 4)).toEqual({ type: 'none' });
    expect(followAction([1200], FRAME_25, 4)).toEqual({ type: 'seek' });
  });

  it('seeks for large errors', () => {
    expect(followAction([300], FRAME_25, 1)).toEqual({ type: 'seek' });
    expect(followAction([-5000], FRAME_25, 1)).toEqual({ type: 'seek' });
  });
});
