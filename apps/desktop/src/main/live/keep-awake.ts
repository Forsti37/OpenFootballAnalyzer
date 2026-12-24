// SPDX-License-Identifier: GPL-3.0-only
// LIVE-5: Windows must not go to sleep while OFA records or saves a recording.

/** The part of Electron's `powerSaveBlocker` used here. */
export interface PowerBlocker {
  start(type: 'prevent-display-sleep'): number;
  stop(id: number): unknown;
}

/**
 * Returns the switch for "a recording is active". The screen stays on too: with the screen off some
 * laptops go to standby anyway, and a window recording would get no picture.
 */
export function createKeepAwake(blocker: PowerBlocker): (active: boolean) => void {
  let id: number | null = null;
  return (active) => {
    if (active === (id !== null)) return;
    try {
      if (id === null) {
        id = blocker.start('prevent-display-sleep');
      } else {
        const started = id;
        id = null;
        blocker.stop(started);
      }
    } catch (error) {
      // A recording matters more than this: never let it fail here.
      console.error('Keeping the PC awake failed', error);
    }
  };
}
